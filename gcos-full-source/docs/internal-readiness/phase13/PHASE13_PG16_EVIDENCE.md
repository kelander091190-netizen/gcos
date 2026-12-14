# Phase 13 PG16 Evidence

## 1. 环境

容器：`gcos-mvp05-s2-pg16-test`  
业务运行时库：`gcos_phase8_e2e_pg16_rt_001`  
迁移安全库：`gcos_phase13_migration_safety_001`  
管理员：`gcos_test_admin`；口令来自隔离 env 文件，不进入报告或聊天。

## 2. 验证项

- Migration 0037–0039 Up→Down→Up。
- RLS ENABLE + FORCE、gcos_app 非 superuser/非 BYPASSRLS。
- 新增 append-only 表无未授权 UPDATE/DELETE。
- 权限矩阵与既有安全回归不退化。
- 运行时 API 读写 tenant 隔离。

## 3. 结果

- `runtime/P13_MIGRATION_37_38_39_SAFETY.evidence.json`：Up→Down→Up 14 步 PASS；gcos_app 标记 `false:false`（非 superuser / 非 BYPASSRLS）；RLS+FORCE 与 SELECT/INSERT-only 授权断言全 PASS。
- `runtime/P13_RUNTIME_MIGRATION_APPLY.evidence.json`：0037–0039 运行库应用 3 步 PASS。
- `runtime/P13_COMMERCE_FULL_LIFECYCLE_E2E.json`：20/20 PASS，所有业务写入走隔离库与真实编译服务；无真实 Provider、真实资金或生产身份资料。
- `runtime/P13_RUNTIME_SMOKE.evidence.json`：隔离 API 健康、公开目录与 Phase 13 新增端点 401 门禁 10/10 PASS。
- 运行库补齐：0027/0029/0036 在隔离库以受控 raw apply 执行；执行前 `P13_RUNTIME_PRE_MIGRATION_GAP_FILL.dump` 备份，日志 `P13_APPLY_0027_mock_order_binding.log`、`P13_APPLY_0029_buyer_order_list.log`、`P13_APPLY_0036_phase11_provider_foundation.log`。
- 结论：`INTERNAL_PG16: PASS_WITH_GAPS`；运行库控制表与文件级权威账本未完全一致，仍列为缺口。
