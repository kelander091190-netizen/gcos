# 07 — PG16 迁移与并发证据

## 1. 隔离环境

- 容器：`gcos-r1-pg16`
- 数据库：`gcos_r1_pg16_test`
- TCP：`127.0.0.1:55434`
- 本轮重新创建隔离数据库并按编号顺序应用全部 `[0-9][0-9][0-9][0-9]*.sql` 迁移，包含修改后的 0072。
- 未执行生产数据库迁移，未修改冻结 migration ledger，未修改 0028、0042、0043。

原始 setup 日志：`evidence/pg16_setup.log`。

## 2. 0072 验证内容

- `quota_reservation` 表、RLS、唯一约束、状态约束保持。
- `gcos_quota_reserve`：advisory lock 后再次幂等检查，唯一冲突安全重读并校验业务字段。
- `gcos_meter_and_confirm`：完整 `metric:businessRef` 键精确匹配；校验 tenant/metric/businessRef/state；聚合嵌套 confirm 结果。
- `gcos_quota_release_by_key`：精确键释放，CONFIRMED 禁止释放，RELEASED/EXPIRED 幂等。
- `gcos_quota_expire_stale`：SECURITY DEFINER、全局 advisory lock、只过期老 RESERVED，排除 active media 预留。

## 3. 并发与集成日志

- `evidence/quota_idempotency_pg16.log`：两个独立 Pool、20 并发同幂等键、字段冲突、TTL 边界与过期幂等。
- `evidence/media_metering_pg16.log`：真实 Bridge 入口、视频/帖子成功、重复 finalize/对账、失败释放、取消释放、UNKNOWN_RESULT 保留、状态异常。
- `evidence/file_metering_nestjs.log`：真实 NestJS 装配下的文件成功计量与失败释放。
- `evidence/r11_pg16_regression.log`：R1.1 PG16 集成回归。
- `evidence/rls_pg16.log`：RLS 跨租户读写回归。

SKIP 不计入 PASS；具体测试数与退出码以 `09_ENGINEERING_REGRESSION.md` 和原始日志为准。
