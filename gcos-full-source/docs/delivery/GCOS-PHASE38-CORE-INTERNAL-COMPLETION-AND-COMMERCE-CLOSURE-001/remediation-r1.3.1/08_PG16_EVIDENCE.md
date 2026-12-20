# 08 — PG16 证据索引

## 1. 环境

- 本地 `psql` 不可用；使用 Docker `postgres:16.6` 容器及其内置 `psql`。
- R1.3 复用容器 `gcos-r1-pg16`（55434）；R1.3.1 新建独立容器 `gcos-r1-3-1-pg16`（55436）。
- 管理员角色 `migadmin`（非 `postgres`，容器中不存在 `postgres` 角色）。
- 隔离库：`gcos_r1_3_1_pg16_test`。

连接示例：

```bash
docker exec -e PGPASSWORD=lead_admin_pw_2026 gcos-r1-3-1-pg16 \
  psql -h 127.0.0.1 -U migadmin -d gcos_r1_3_1_pg16_test
```

## 2. 证据文件清单

| 文件 | 内容 |
|---|---|
| `pg16_r1_3_1_migration_drill.log` | 0073/0074 Up/Down/Re-Up 全原始 SQL 日志、退出码、每步状态快照 JSON，40,572 字节 |
| `pg16_r1_3_1_roles.sql` | 从源库导出的 roles 定义（2,082 字节） |
| `pg16_r1_3_1_schema.sql` | 从源库导出的 schema（755,120 字节） |
| `merchant_quota_confirm_release.log` | 商户配额 15 项完整日志（36,699 字节） |
| `merchant_quota_confirm_release_focused.log` | 商户配额聚焦重跑 15/15 汇总 |
| `media_nestjs_module_integration.log` | 真实 NestJS 模块 12/12 汇总 |
| `quota_expiry_worker_10point.log` | QuotaExpiryWorker 十项 10/10 汇总 |
| `p1_regression_r1_1_r1_2_r1_3.log` | 保护性回归 84/84 汇总 |

## 3. 数据真实性

- 所有关键测试使用隔离 PG16，未用 InMemory 数据库替代。
- 每个用例检查数据库最终状态、usage_event、reservation、发布记录，不只看 HTTP 状态码或 Worker 返回值。
- `media_channel_provider` 种子数据（`mock_social_feed`、`mock_video_channel`、`mock_shop_broadcast`）在迁移脚本与集成测试中恢复，满足 0063 文件守卫与媒体渠道账号外键约束。

## 4. 原始日志原则

- 未把历史日志作为本轮测试结果；本轮所有日志时间戳为 2026-12-20。
- SKIP 不计入 PASS；未执行的测试标记 NOT_RUN（本轮核心测试无 NOT_RUN）。
- 演练失败步骤（如初次 `pg_dump -X` 无效选项、0073 Down 在源库失败）已在 07 文档如实记录，未伪装成 PASS。
