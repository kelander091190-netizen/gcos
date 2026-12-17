# MEDIA_FAULT_INJECTION_AND_RETRY_REPORT

## 1. retry 分类回归（Fake Pool 单测，非 E2E）
- 代码：backend-lead 已修 `distribution.worker.ts failureFromError()` 为 `retryable: !isDefinite`。
- 新测试：`apps/api/src/media/distribution.worker.test.ts` 追加 14 项（55 项总计），覆盖：NOT_CONNECTED / AUTH_EXPIRED / INSUFFICIENT_SCOPE / CHANNEL_PAUSED / CHANNEL_ERROR 五类确定性失败不重试；ADAPTER_ERROR / PUBLISH_FAILED / TIMEOUT / RATE_LIMITED 四类临时错误 retryable=true（输入刻意 retryable=false，证明旧 bug 已修）；TIMEOUT / RESPONSE_LOST / RESULT_UNKNOWN 三类不确定结果 → UNKNOWN_RESULT + reconciliation_required；最大尝试 → DEAD_LETTER；重试全程稳定 provider 幂等键 `media-pub:<id>:publish`。既有断言未删改。

## 2. 真实 PG16 故障注入（REAL DB，不是 Mock 等价）
- 环境：容器 `gcos-phaseE-remediation-pg16`，scratch DB `gcos_media_fi_001`，应用 0001..0066（68 个 up 迁移，0 失败）；worker 通过 `PLATFORM_DATABASE_URL` 平台角色 `gcos_platform_app` 连接，断言通过独立 admin 角色 `fi_admin` 直接查真实表。
- 脚本：`scripts/next_media_fault_injection_verify.sh`；测试：`apps/api/src/media/media.pg16.e2e.test.ts`（无 env 时 3 项自动 skip）。
- 最终计数：**3 passed / 0 failed**（Test Files 1 passed）。原始日志：`evidence/db/media_fault_injection_20261217T111918Z.log`。
- 场景 A（外部成功、本地 finalize 失败）：注入 FINALIZE_SQL 抛错 → 下一轮重领 → 收敛到 SUCCEEDED、published_at 非空、provider key 只注册一次（重复请求返回 duplicate，无二次发布）。注意：本场景沿幂等键重复路径收敛，`reconciled_at` 为空；脚本断言如实反映，不写成「查询外部后对账」。
- 场景 B（超时→UNKNOWN_RESULT，迟到结果 FENCED）：`[mock:timeout]` → status=UNKNOWN_RESULT、reconciliation_required=true、published_at NULL、traffic 0 行；用陈旧 generation 的读取代理模拟旧 Worker 迟到 → reconcileOne 返回 FENCED，DB 仍 UNKNOWN_RESULT，无伪造 SUCCEEDED。
- 场景 C（对账收敛）：`[mock:lost-response]` → UNKNOWN_RESULT → reconcileOne → status=SUCCEEDED、reconciled_at/published_at 非空、reconciliation_required=false、external_request_id 非空。

## 3. DRAFT HTTP 证据（部分，未完全跑通）
- 脚本：`scripts/next_media_draft_http_verify.sh`（真实 API + 商户 cookie 会话，PORT 3119）。
- 实际：API 成功启动并映射 `/api/v1/media/*`（日志 `evidence/db/media_http_server.log`）；首次 POST create 返回 HTTP 500 `DB_USER_CONTEXT_INVALID`——根因是种子 user id 含非法 ULID 字符 `U`（Crockford base32 排除），已把种子 user id 改为合法 `...T01`。
- 修正后重跑脚本被工具层取消，未拿到完整 HTTP 请求/响应序列。**结论：HTTP 级断言标记为 NOT_RUN（未完成）**，不声称 DRAFT/queue 409/reconcile 400 的 HTTP 证据已取得。服务层 + 真 DB 的证据仍以上述 PG16 场景为准。
- 如需继续：直接运行 `bash scripts/next_media_draft_http_verify.sh`（scratch DB 与角色已就绪）。

## 4. 实测计数
- `tsc --noEmit -p tsconfig.json` → exit 0，0 error。
- `vitest run src/media`（无 PG16 env）→ 13 passed | 1 skipped files，364 passed | 3 skipped tests。
- 真 PG16：`vitest run src/media/media.pg16.e2e.test.ts`（带 env）→ 3 passed / 0 failed。

## 5. 边界声明
- 场景 A/B/C 的 adapter 是 MockChannelAdapter（无真实社交平台调用）；真 PG16 实证的是 DB 落盘状态、CAS/fencing 与重领/对账协议，**不等于真实社交平台发布成功**。
- DRAFT HTTP 未取得完整证据，按 NOT_RUN 记录。
