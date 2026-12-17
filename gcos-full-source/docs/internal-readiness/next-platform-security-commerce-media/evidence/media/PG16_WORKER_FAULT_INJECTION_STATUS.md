# Media worker 真实 PG16 故障注入 — 执行状态

结论：**NOT EXECUTED（未由 media-backend 执行）**。

原因（如实记录）：
- 本机可用的隔离 PG16 是 docker 容器 `gcos-phaseE-remediation-pg16`（postgres:16.6，宿主端口映射 127.0.0.1:55435）。
- 从宿主用 Node `pg` 以 `migadmin` 连接返回 `SASL: SCRAM-SERVER-FIRST-MESSAGE: client password must be a string`：容器要求口令认证，media-backend 不持有该口令，也不应修改 db-lead/qa-lead 的共享验证容器（新建/重置 scratch 库、改角色口令均属 DB 侧）。
- 因此三个场景（超时→UNKNOWN_RESULT 不是 FAILED；迟到结果 FENCED；对账收敛）当前只由 **Fake Pool 单测** `apps/api/src/media/distribution.worker.test.ts`（41 项）与纯逻辑单测 `media-phase2.test.ts`（43 项）覆盖，**不声称已在真实 PG16 上 PASS**。

给 qa-lead / db-lead 的执行建议（直接在容器内跑 psql 即可，无需宿主口令）：
1. 建 scratch 库并应用 0001..0065（沿用 `scripts/media_0060_db_verify.sh` 的 `docker exec … psql -U migadmin` 路径）。
2. 场景 A（超时≠失败）：插入 tenant/merchant_entity_binding/media_channel_provider(mock_social_feed)/media_channel_account(CONNECTED)/media_asset/media_asset_version(CLEAN)/media_distribution(QUEUED, caption='[mock:timeout]')，以 `app.platform_ops_scope='1'` + `app.platform_actor_id='system:media-worker'` 运行 worker.runOnce → 断言 status='UNKNOWN_RESULT'、reconciliation_required=true、published_at IS NULL、attempt.status='UNKNOWN'、无 media_traffic_event。
3. 场景 B（迟到结果 FENCED）：把 media_distribution.generation 再加 1（模拟新 Worker 接管）后调用 worker.finalize 路径 → 断言 attempt.status='FENCED' 且 distribution 未被旧结果覆盖、无 traffic。
4. 场景 C（对账收敛）：caption='[mock:lost-response]' 首次 runOnce → UNKNOWN_RESULT 且 provider 已注册；`worker.reconcileOne(id, tenantId)` → 断言 status='SUCCEEDED'、reconciled_at/published_at 非空、external_status='PUBLISHED'、3 条 reconciled=true 的 MOCK_ADAPTER 事件。
5. 注意：Mock adapter 成功仅代表 Mock 适配器行为，**不等于真实社交平台发布成功**。
