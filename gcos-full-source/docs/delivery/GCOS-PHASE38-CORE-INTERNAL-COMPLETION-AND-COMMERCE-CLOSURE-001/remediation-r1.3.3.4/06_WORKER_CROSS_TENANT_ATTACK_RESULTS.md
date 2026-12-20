# 06 Worker 跨租户攻击结果

## 原始证据

- `evidence/06_global_rls_attack_pg16.log`：25 项全局 RLS 攻击。
- `evidence/05b_media_worker_pg16_retry.log`：Media Worker 28 项真实 PG16 行为。
- `evidence/04_quota_worker_pg16.log`：QuotaExpiryWorker 15 项行为。
- `evidence/08_worker_least_privilege_pg16.log`：Worker 最小权限 5 项。

## 关键攻击结果

| 攻击 | 结果 |
|---|---|
| 普通 `gcos_app` 伪造 `app.tenant_id` 读取其他租户 | 0 行 |
| 伪造 `app.user_id` 绑定其他用户 | trusted user id 为 NULL，无数据 |
| 伪造 `app.platform_ops_scope` / `app.platform_actor_id` 写平台对象 | 拒绝 |
| 过期、错误 HMAC、tenant 不匹配的 assertion | 0 行 |
| 有效 HMAC 但 user 不属于该 tenant（SEC-014） | 0 行 |
| 直接 UPDATE/INSERT/DELETE 其他 tenant 行 | 0 行受影响 / 拒绝 |
| 连接池复用后的无上下文读取 | 0 行 |
| Worker 风格顺序任务 T 后 B 同池复用 | 无跨租户串扰 |
| 普通应用角色调用全局过期函数 | 拒绝 |
| 普通应用角色读取 trusted identity secret 表 | 拒绝 |
| Media Worker 分租户 dispatch 领取其他 tenant 分发任务 | 不可领取 |
| 两个真实 Worker 并发处理同一行 | 只计量一次 |

## 幂等、失败与配额一致性

Media Worker 测试覆盖：

- reserve → publish → confirm，只产生一次 usage。
- 重复 finalize 不重复 claim、不重复计量。
- retryable failure 保持 reservation。
- terminal failure 释放 reservation。
- provider timeout 保持 reservation 且进入 UNKNOWN_RESULT。
- reconciliation 只确认一次。
- 缺失 reservation 时 fail closed，不提交 SUCCEEDED。

QuotaExpiryWorker 测试覆盖：

- 仅过期 stale RESERVED。
- fresh RESERVED、CONFIRMED、RELEASED、EXPIRED 不被误改。
- active media distribution 保护 stale reservation。
- 并发 sweep 不重复过期。
- 失败只记录结构化日志，不崩溃。

## 结论

内部权限与跨租户攻击验证通过。外部 ClamAV / MinIO / 真实 Provider 不可用部分不以 PASS 伪装，见 `12_KNOWN_GAPS.md`。
