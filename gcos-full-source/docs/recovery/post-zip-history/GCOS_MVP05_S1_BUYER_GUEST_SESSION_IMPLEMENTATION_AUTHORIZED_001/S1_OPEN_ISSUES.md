# S1 Open Issues

**任务编号：** `GCOS-MVP05-S1-BUYER-GUEST-SESSION-IMPLEMENTATION-AUTHORIZED-001`

本文件只记录 S1 完成后仍未关闭的问题、依赖与需要的额外授权。不得将设计或离线测试结果解释为运行态验收。

## O-01：Migration 未执行

- **状态：** `BLOCKED`
- 已创建 `0016` / `0017` Up 与 Down 文件，但未执行。
- 未修改 Migration 账本，未登记 checksum。
- 需要：创始人单独书面授权、执行环境身份确认、执行前备份、按序 Up、执行后只读结构验收。
- 当前不得：连接 PostgreSQL、执行 SQL、修改账本、修改冻结 Migration。

## O-02：数据库运行态未验收

- **状态：** `NOT RUN`
- 未验证：
  - 表、索引、约束、GRANT 的实际创建结果；
  - `gcos_app` 的最小权限是否按设计生效；
  - `expires_at` 是否确实不可由应用角色 UPDATE；
  - 精确键信任域是否与现有 RLS 架构相容；
  - Down 脚本的实际可回滚性。
- 需要：在授权后的隔离数据库中执行结构只读验收。

## O-03：`gcos_app` 真实认证未恢复

- **状态：** `BLOCKED`
- 历史状态未改变：Cart 集成验收因 `gcos_app` 认证握手失败而 `STOP — PRECHECK FAILED`。
- 本轮未读取真实凭证、未执行 T-08、未调用 Credgen。
- 需要：单独授权与完整认证恢复流程。

## O-04：真实并发未测试

- **状态：** `NOT RUN`
- 已通过离线静态断言确认：
  - 认领确认使用 `FOR UPDATE`；
  - 限流使用原子 upsert；
  - 轮换使用事务、失败 ROLLBACK。
- 但未在真实 PostgreSQL 上验证多会话并发轮换、并发认领、限流计数竞争。
- 需要：Migration 执行授权后的数据库并发测试用例。

## O-05：验证码投递未配置

- **状态：** `BLOCKED`
- `NoopBuyerClaimNotifier` 默认 fail closed，任何真实请求返回 `BUYER_CLAIM_DELIVERY_UNAVAILABLE`。
- 未接入邮件、短信或任何 Provider。
- 需要：通知渠道选型、密钥管理、限速与审计要求、单独实施授权。

## O-06：`RATE_LIMIT_KEY_SECRET` 配置未纳入本轮

- **状态：** `BLOCKED / DEPENDENCY`
- Buyer claim 的摘要 HMAC 与共享限流 key 依赖该配置。
- 本轮未读取、生成、轮换或发布任何真实秘密值。
- 需要：由运营/安全流程在部署环境安全注入；长度与 fail-closed 行为遵循既有共享限流约定。

## O-07：真实 Redis 未验证

- **状态：** `NOT RUN`
- `/buyer/claim/*` 已配置 fail-closed 限流规则，但本轮未连接 Redis。
- 需要：真实 Redis 环境下的 bucket 隔离、429、fail-closed 与 key 摘要验收。

## O-08：生产代理拓扑与 IP 阈值

- **状态：** `UNKNOWN`
- `resolveClientIp()` 采用 rightmost-minus-trusted-hops，但生产 `TRUST_PROXY` 拓扑尚未确认。
- D-2 的 IP 20/h 已实现，但共享 NAT 误伤风险仍需运营评估。
- 需要：生产代理链配置确认与阈值复核。

## O-09：S4 Pending 超时窗口

- **状态：** `BLOCKED`
- D-4 明确要求 S1 不得擅自冻结 `pending` 超时窗口。
- 本轮未定义该值，也未实施 checkout attempt。
- 需要：创始人后续书面明确业务值后，在 S4 实施。

## O-10：Quote v2 未实施

- **状态：** `NOT IN SCOPE`
- D-6 以 `FINAL-1.0` 为准，S1 不实施 `quote_line` 或 `requestHash v2`。
- 本轮未改动 Quote、Cart、finalize 门面。

## O-11：S2–S8 未授权

- **状态：** `NOT AUTHORIZED`
- 本授权只覆盖 S1。
- 未开始 Buyer 路由接入 Cart、Quote v2、Checkout 幂等、finalize 履约桥接或数字交付分域。

## O-12：审计日志追加状态

- **状态：** `FOLLOW-UP`
- 历史备份任务中 `backup_log.ndjson` 多次因 `PermissionError` 未能追加。
- 本轮 P0 备份结果将按既有口径记录；若审计日志追加失败，统一表述：
  ```text
  BACKUP DATA VERIFICATION PASS — AUDIT LOG APPEND INCOMPLETE
  ```
- 不重试、不手工改账本、不删除备份。

---

## 下一阶段必须另行授权的事项

```text
1. 0016/0017 Migration 执行与数据库结构验收
2. gcos_app 认证恢复 / T-08 / Credgen
3. 真实 Redis 限流验收
4. 真实验证码通知器实施
5. S2 Buyer 路由与 Cart/Quote 集成
6. S3 Checkout 幂等
7. S4 pending 超时业务值裁决与实施
8. S5 finalize 同事务履约桥接
9. S6 数字商品/服务交付分域
10. 真实支付 Provider 与商业发布
```

未获得上述单项书面授权前，均保持 `BLOCKED` 或 `NOT AUTHORIZED`。
