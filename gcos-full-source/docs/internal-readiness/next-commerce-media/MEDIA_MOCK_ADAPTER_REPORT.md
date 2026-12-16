# GCOS Media 原生后端模块 — Mock 渠道适配器报告

- 实现：`apps/api/src/media/channel-adapter/mock-channel.adapter.ts`
- 端口：`apps/api/src/media/channel-adapter/channel-adapter.port.ts`
- 注册表：`apps/api/src/media/channel-adapter/channel-adapter.registry.ts`
- 单测：`apps/api/src/media/mock-channel.adapter.test.ts`（25 个用例）
- 结论：本阶段**没有**任何真实社交平台 OAuth、网络请求或真实发布；所有渠道连接与发布都经确定性 Mock 适配器，且模拟结果在数据中明确标记 `mock/simulated`。

---

## 1. 适配器端口（`ChannelAdapter`）

| 方法 | 输入 | 输出 | Mock 行为 |
| --- | --- | --- | --- |
| `code` | — | `'mock'` | 固定 |
| `capabilities()` | — | `ChannelCapabilities`（image/video/text/max_caption/schedulable） | 返回 `DEFAULT_CAPABILITIES`（text=true，max_caption=500，schedulable=false）；实际发布前的能力校验使用 `media_channel_provider.capabilities` 目录值 |
| `connect(input)` | `{ accountId, providerCode, externalAccountRef, displayName, grantedScopes }` | `{ status, externalAccountRef, grantedScopes, tokenExpiresAt, error }` | 由 `external_account_ref` 前缀决定初始状态（见 §2）；不回传任何 token |
| `healthCheck(account)` | `ChannelAccountRef` | `{ status, detail, checkedAt }` | 原样返回账户状态 + 固定说明文本；`checkedAt = new Date(0).toISOString()`（确定性） |
| `publish(request)` | `PublishRequest` | `PublishResult { status, retryable, errorCode, errorMessage, platformPostRef, result }` | 见 §3，纯函数式 |
| `queryPublish(input)` | `{ platformPostRef }` | `{ found, state: 'PUBLISHED' \| 'UNKNOWN', platformPostRef }` | 仅当 `platformPostRef` 以 `mockpost_` 开头才 `found=true, PUBLISHED` |
| `retry(request)` | `PublishRequest` | `PublishResult` | 等价于用新 `attemptNo` 重新 `publish` |
| `disconnect(account)` | `ChannelAccountRef` | `{ status: 'DISCONNECTED', detail }` | 无远程调用，固定返回 `DISCONNECTED` |
| `normalizeError(err)` | `unknown` | `{ code, message, retryable }` | 见 §5 |

`PublishRequest` 字段：`distributionId, tenantId, attemptNo, caption, asset{id,versionNo,fileName,contentType}, channelAccountRef{id,providerCode,externalAccountRef,displayName,status,grantedScopes,authMode}, now`。

## 2. 连接（`connect`）— 用 `external_account_ref` 前缀模拟状态

`resolveMockConnectStatus(externalAccountRef)`（大小写不敏感前缀匹配）：

| `external_account_ref` 前缀 | 初始 `status` | `error` |
| --- | --- | --- |
| `mock-expired` | `AUTH_EXPIRED` | "Channel authorization has expired" |
| `mock-noscope` | `INSUFFICIENT_SCOPE` | "Channel authorization lacks the publish scope" |
| `mock-paused` | `PAUSED` | "Channel account is paused" |
| `mock-disconnected` | `DISCONNECTED` | "Channel account is not connected" |
| `mock-error` | `ERROR` | "Channel account is in an error state" |
| 其他 / `null` / 空 | `CONNECTED` | `null` |

- `grantedScopes` 原样回显（最多由 DTO 限制数量/长度）；`tokenExpiresAt` 恒为 `null`（不签发、不保存真实令牌）。
- `POST /channels` 绑定后账户的初始状态即来自该映射；绑定 `auth_mode` 强制为 `MOCK`（DB CHECK `auth_mode = 'MOCK'`）。

## 3. 发布（`publish`）— 确定性判定与优先级

判定顺序（先命中先返回）：

### 1) 账户状态门（非重试，`retryable: false`，`status: 'FAILED'`）

`channelAccountRef.status !== 'CONNECTED'` 时立即失败，不受 caption/ref 标记影响：

| 账户状态 | `errorCode` | `errorMessage` |
| --- | --- | --- |
| `DISCONNECTED` | `NOT_CONNECTED` | Channel account is not connected |
| `AUTH_EXPIRED` | `AUTH_EXPIRED` | Channel authorization has expired |
| `INSUFFICIENT_SCOPE` | `INSUFFICIENT_SCOPE` | Channel authorization lacks the publish scope |
| `PAUSED` | `CHANNEL_PAUSED` | Channel account is paused |
| `ERROR` | `CHANNEL_ERROR` | Channel account is in an error state |
| 未知值（兜底按 `ERROR`） | `CHANNEL_ERROR` | Channel account is in an error state |

设计理由：账户状态无法靠 worker 重试修复，必须由商家健康检查/恢复/重新绑定；因此直接进入终态 `FAILED`，不浪费重试预算。

### 2) 可重试的模拟标记（`retryable: true`）

按 `TIMEOUT > RATE_LIMITED > PUBLISH_FAILED` 优先级检查 caption 与 `external_account_ref`（ref 前缀匹配忽略大小写）：

| 优先级 | 触发条件（caption 包含 或 ref 前缀） | `status` | `errorCode` | `errorMessage` |
| --- | --- | --- | --- | --- |
| 1 | caption 含 `[mock:timeout]` 或 ref 以 `mock-timeout-` 开头 | `TIMEOUT` | `TIMEOUT` | Mock publish timed out |
| 2 | caption 含 `[mock:ratelimit]` 或 ref 以 `mock-rate-` 开头 | `FAILED` | `RATE_LIMITED` | Mock publish rate limited |
| 3 | caption 含 `[mock:fail]` 或 ref 以 `mock-fail-` 开头 | `FAILED` | `PUBLISH_FAILED` | Mock publish failed |

- 标记本身只决定“这次尝试失败且可重试”；最终是 `RETRY_WAIT` 还是 `DEAD_LETTER` 由 worker 的纯状态机 `decideDistributionOutcome` 根据 `attemptCount` 与 `maxAttempts` 决定（见 `MEDIA_DISTRIBUTION_WORKER_REPORT.md`）。
- 同一 caption 含多个标记时按上表优先级命中（例如同时含 `[mock:fail]` 与 `[mock:timeout]` → `TIMEOUT`）。
- 注意：若 `external_account_ref` 以 `mock-paused` 等开头，账户绑定时的初始状态就是 `PAUSED`，状态门优先于标记；商家 resume 后（`CONNECTED`）同一 ref 才可能进入标记判定。健康检查/暂停/恢复同样由 Mock 固定文本响应。

### 3) 成功

- `status: 'SUCCEEDED'`，`retryable: false`，`errorCode/errorMessage = null`。
- `platformPostRef = 'mockpost_' + distributionId + '_' + attemptNo`（确定性、可追溯到具体分发与尝试）。
- `result`（写入 `media_distribution.result`）：

```json
{
  "mock": true, "simulated": true, "adapter": "mock",
  "provider_code": "<channelAccountRef.providerCode>",
  "distribution_id": "<distributionId>", "attempt_no": 1,
  "channel_account_id": "<account id>", "asset_id": "<asset id>", "asset_version": 1,
  "platform_post_ref": "mockpost_<distributionId>_<attemptNo>",
  "published_at": "<request.now>"
}
```

## 4. 确定性保证

- `publish` 除读取入参外不访问时间、随机数、网络、数据库或进程环境；相同 `PublishRequest` 必得相同 `PublishResult`。
- `healthCheck.checkedAt` 固定为 epoch；`connect.tokenExpiresAt` 恒为 `null`；`platformPostRef` 仅由 `distributionId` 与 `attemptNo` 组成。
- 因此单测可完全确定地断言每一个分支；worker 单测中用真实 `MockChannelAdapter` 即可驱动成功/超时/限流/失败/死信全路径。

## 5. `normalizeError(err)`

| 输入形态 | 输出 |
| --- | --- |
| 对象且含非空字符串 `code` | `{ code: code.slice(0,64), message: message 或 'Mock channel error'（截断 300）, retryable: 若提供 boolean 则用之，否则 code ∈ {PUBLISH_FAILED, RATE_LIMITED, TIMEOUT, ADAPTER_ERROR} 时为 true，其余 false }` |
| `Error` 实例（无 code 字段） | `{ code: 'ADAPTER_ERROR', message: err.message（截断 300）或 'Unexpected mock adapter error', retryable: true }` |
| 其他（null/undefined/原始值） | `{ code: 'ADAPTER_ERROR', message: 'Unexpected mock adapter error', retryable: true }` |

Worker 在 `try { adapter.publish(...) } catch (error)` 中使用 `normalizeError(error)` 将任意异常转为标准失败结果（`errorCode = normalized.code`，`retryable = normalized.retryable`），不再向外抛出。

## 6. 适配器注册表（`ChannelAdapterRegistry`）

- `get(providerCode)`：仅当 `providerCode` 以 `mock_` 开头时返回 `MockChannelAdapter` 单例；否则返回 `null`。
- `registerFor(providerCode)`：同 `get`（显式别名）。
- `describe()`：`{ adapters: [{ code: 'mock', providers: ['mock_*'] }] }`（用于诊断/文档）。
- 未知/真实 provider（如 `real_social_network`）→ `get` 返回 `null` → worker 预检 `PROVIDER_UNSUPPORTED`（非重试）→ 分发终态 `FAILED`，**绝不伪造成功**。

## 7. 已种子 Mock provider 与能力（0060）

| provider_code | display_name | image | video | text | max_caption | schedulable |
| --- | --- | --- | --- | --- | --- | --- |
| `mock_social_feed` | Mock Social Feed | ✓ | ✓ | ✓ | 2200 | ✓ |
| `mock_video_channel` | Mock Video Channel | ✗ | ✓ | ✓ | 1500 | ✓ |
| `mock_shop_broadcast` | Mock Shop Broadcast | ✓ | ✗ | ✓ | 500 | ✗ |

能力用于入队校验（`MEDIA_CHANNEL_UNAVAILABLE`）：资产当前版本 `content_type` 决定 image/video 需求；caption 长度不得超过 provider `max_caption`；provider 不可定时（`schedulable=false`）时提供 `schedule_at` 会被拒绝。

## 8. 如何手工模拟各状态（联调/演示）

| 目标 | 操作 |
| --- | --- |
| 正常发布成功 | 绑定 `external_account_ref` 任意普通值（如 `demo-account-1`），创建分发并 dispatch；`result.platform_post_ref` 形如 `mockpost_<id>_1`，同时产生 3 条 `MOCK_ADAPTER` 流量事件 |
| 可重试失败 → 退避 → 重试 | caption 含 `[mock:fail]`（10s、20s、… 退避；达到 `max_attempts` 后 `DEAD_LETTER`） |
| 超时 | caption 含 `[mock:timeout]`，`error_code='TIMEOUT'`，attempt 状态 `TIMEOUT` |
| 限流 | caption 含 `[mock:ratelimit]`，`error_code='RATE_LIMITED'` |
| 授权过期（不可重试） | 绑定 `external_account_ref='mock-expired-01'`，初始 `AUTH_EXPIRED`，发布直接 `FAILED / AUTH_EXPIRED` |
| 权限不足 | `external_account_ref='mock-noscope-01'` → `INSUFFICIENT_SCOPE` |
| 暂停 / 恢复 | 绑定 `mock-paused-01` → `PAUSED`；`POST channels/:id/resume` 后变 `CONNECTED`，可继续发布 |
| 错误状态 | `external_account_ref='mock-error-01'` → `ERROR` |
| 未知 provider | 直接向 `ChannelAdapterRegistry` 传非 `mock_` 前缀 → `null` → `PROVIDER_UNSUPPORTED` |

## 9. 明确“不做什么”

- 不发起任何出站网络请求，不调用真实平台 API，不实现 OAuth 授权码/回调/令牌刷新。
- 不生成或保存真实 access token / refresh token（`token_expires_at` 仅在断开时清空；`connect` 不回传 token）。
- 不提供真实发布状态查询（`queryPublish` 只识别 `mockpost_` 前缀）。
- 不把模拟结果伪装成真实数据：成功结果、mock 流量事件均带 `mock: true` / `simulated: true` / `source_type='MOCK_ADAPTER'`。
- 接入真实渠道时需新增 `ChannelAdapter` 实现并在 `ChannelAdapterRegistry` 中按 provider code 注册，同时重新评审密钥存储、Webhook、限流与失败语义；本阶段不包含。

## 10. 测试覆盖（`mock-channel.adapter.test.ts`，25 用例）

- `connect`：默认 `CONNECTED`；全部 5 个前缀映射与对应 error；未知/`null` 回退 `CONNECTED`；`grantedScopes` 回显、`tokenExpiresAt=null`、确定性。
- `publish`：成功 `mockpost_<id>_<attempt>` 与 `result` 元数据；attempt 变化改变 ref；caption 与 ref 前缀三类标记；标记优先级（`TIMEOUT > RATE_LIMITED > PUBLISH_FAILED`）；5 个非 `CONNECTED` 状态逐一映射到对应非重试错误码（`it.each`）；账户状态门优先于 caption 标记；`mockFailure` 工厂。
- `healthCheck` / `queryPublish` / `retry` / `disconnect` / `normalizeError` / `ChannelAdapterRegistry`（`mock_*` 返回 Mock，其他返回 `null`，`describe()`）。
