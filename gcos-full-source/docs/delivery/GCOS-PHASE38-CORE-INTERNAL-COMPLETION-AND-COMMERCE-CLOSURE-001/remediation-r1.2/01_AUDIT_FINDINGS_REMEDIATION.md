# 01 — R1.2 审计发现与修复映射

## 1. 基线与安全门

- 预期/实际起始 HEAD：`f9582bcbcaf7bc80bd711f6555c940310bc386cd`
- 分支：`delivery/internal-closure-full-source-20261219`
- 本地 Git 克隆 HEAD 与预期一致，工作区 clean。
- 远端 `git ls-remote` 出现一次瞬时空响应，随后用 GitHub 只读 API 核对远端 delivery HEAD，仍为 `f9582bcbcaf7bc80bd711f6555c940310bc386cd`，没有他人新增提交。
- 当前安全备份：`I:/GCOS_R1_1_SAFETY_20261219B`
- 独立 verify：`evidence/backup_verify_pre_r1_2.log`，EXIT 0，status PASS，34,487 文件、2,406,592,000 字节、key 44/44、restore sample 35/35、single backup PASS。
- 源码修改在 verify PASS 后才开始；未修改 `I:/GCOS/CURRENT`，未重建、未清理历史备份。

## 2. 只读审计发现

### P0-01 媒体 Worker 计量幂等键断链

证据：

- `business-metering.bridge.ts` 构造完整键 `metric:businessRef` 并作为 `gcos_meter_and_confirm` 第二参数传入。
- `0072_phase38_r1_1_database_quota_reservation.sql` 使用 `idempotency_key LIKE '%:' || p_business_ref`。
- 入库键为 `video_publish:<id>` / `post_publish:<id>`，模糊模式变成 `%:video_publish:<id>`，无法匹配。
- 结果：真实媒体发布成功后计量返回 `RESERVATION_NOT_FOUND`，生产 worker 计量链路失败。

修复：

- 数据库函数第二参数语义改为完整 `p_idempotency_key`，SQL 使用精确等值匹配。
- 解析并校验 tenant、metric、businessRef、state；去掉 `ORDER BY created_at DESC LIMIT 1`。
- 测试通过真实 Bridge 调用，而不是直接调用 SQL 函数。

### P0-02 confirm 返回语义未聚合

证据：

- `gcos_meter_and_confirm` 外层恒返回 `ok=true`，嵌套 `gcos_quota_confirm` 的 JSON 仅作为 `confirm` 字段返回。
- Bridge 只检查外层 `ok`，理论上可出现 usage 已插入但预留未确认的不一致。

修复：

- SQL 聚合 `confirm.ok` 与 `confirm.code`；Bridge 同时验证外层与嵌套 confirm 结果，否则抛错回滚整个事务。

### P1-01 终态失败与取消未释放

证据：

- Worker `FAILED` / `DEAD_LETTER` 分支没有释放 reservation。
- `MediaDistributionsService.cancel()` 没有释放 reservation。
- `RETRY_WAIT` / `UNKNOWN_RESULT` 保持预留是正确行为，但此前终态失败无明确释放路径。
- 文件服务除 `classifyUpload` 违规路径外，多个确定失败分支未释放 reservation。

修复：

- Worker 终态失败同事务释放；`RETRY_WAIT` 与 `UNKNOWN_RESULT` 不释放。
- 取消且尚未成功发布时释放；`UNKNOWN_RESULT` / `PUBLISHING` 仍禁止取消。
- 文件所有确定失败路径释放；已 CONFIRMED 的 reservation 禁止释放。

### P1-02 同幂等键并发竞态

证据：

- `gcos_quota_reserve` 幂等检查在 advisory lock 之前。
- 两个并发事务都看不到已有记录，锁内重读用量与预留但没有再次检查幂等键。
- 后到事务 INSERT 触发 `UNIQUE(tenant_id,idempotency_key)`，把数据库唯一约束异常抛给业务，而不是返回同一 reservation ID。

修复：

- advisory lock 后再精确检查幂等键。
- 捕获唯一约束冲突后安全重读并校验业务字段；字段不一致返回 `IDEMPOTENCY_CONFLICT`，不伪装成功。
- 新增 20 并发同键真实 PG16 测试。

### P1-03 业务成功未严格要求有效 reservation

证据：

- `onBusinessSuccessInTx` 在 reservation 缺失、RELEASED、EXPIRED 时仍直接写 usage，属于 fail-open。
- `DbQuotaEnforcementService.confirmAndMeterOn` 把所有非 `FILE:` 前缀动作映射为 `VIDEO_PUBLISH`，POST 发布会被错映射（当前无调用点，属潜伏缺陷）。

修复：

- reservation 缺失、字段不一致、状态非法一律 fail closed。
- CONFIRMED 幂等重放安全返回；首次成功必须先确认 RESERVED。
- `confirmAndMeterOn` 改用 reservation.metric 映射动作。

### P1-04 预留过期没有真实调度入口

证据：

- `DatabaseQuotaRepository.expireStale()` 与 `gcos_quota_expire_stale()` 只有测试调用，没有生产 worker/scheduler。
- RESERVED 泄漏后会永久占用配额。
- 过期函数 SECURITY INVOKER 在 FORCE RLS 下对普通 app 连接可能更新 0 行。

修复：

- 新增真实 NestJS `QuotaExpiryWorkerService`，只在 postgres 模式启动，定时器 unref，记录执行数量与失败告警。
- SQL 函数改为可控 SECURITY DEFINER，取全局 advisory lock，只清理超过 TTL 的 RESERVED，并排除有效媒体重试与 UNKNOWN_RESULT 对账中的预留。

## 3. 保护范围

本轮未推倒重做 R1/R1.1 已验证成果：Plan Catalog、订阅与 entitlement、商户仅 `RENEW_START`、续费幂等字段与 PG16 持久化、财务导出与审批修复、平台权限/MFA、tenant usage 幂等键、R1.1 数据库配额锁与 reservation 状态机、备份与恢复证据。只补足本轮明确发现的缺陷与证据。
