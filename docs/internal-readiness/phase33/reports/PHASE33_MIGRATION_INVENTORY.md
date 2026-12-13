# PHASE33 迁移清单

TASK_ID: `GCOS-PHASE33-PAYMENTS-FUNDS-SUBSCRIPTIONS-001`
纪律: 先检查迁移序列；不重复创建对象；不改冻结历史 Migration；可审查可回滚；仅隔离 DB 执行；禁碰生产。权威账本 V2 Phase B 未授权（BLOCKED_AUTH）。

## 1. 本阶段新增迁移

| 编号 | 文件 | 用途 | 回滚 | 隔离验证 |
|---|---|---|---|---|
| 0052 | `0052_phase33_fee_rules.sql` | fee_snapshot 版本化费用快照表 | `0052_phase33_fee_rules.down.sql`（严格反向） | 待 F 组执行 |
| 0053 | `0053_phase33_subscription_lifecycle.sql`（F 组编写中） | 放宽 0044 订阅 CHECK 至 8 态/13 事件；加 billing_period_key、applied_renewal_keys、event (tenant_id,event_key) 唯一约束 | 对应 .down.sql | 待 F 组执行 |

## 2. 复用（未新增、未改写）的既有迁移
0001–0051 全部未改写。支付商业相关：0023 payment_event_intake、0024 financial_ledger、0025 refund_lifecycle、0026 commercial_v1_operations、0036 provider_foundation、0037 merchant_rbac_settlement、0044 subscription_usage_and_incident、0050 feature_flag、0051 order_idempotency。

## 3. 0052 关键安全属性（总负责人审查通过）
- `BEGIN/COMMIT` 包裹；`CREATE TABLE IF NOT EXISTS`，不重复创建。
- BYPASSRLS 守护：`gcos_app` 若具 rolbypassrls 则 RAISE EXCEPTION（fail-closed）。
- tenant_id CHAR(26) REFERENCES tenant；owner_scope CHECK（TENANT→tenant_id 非空 / PLATFORM→tenant_id 空）。
- ENABLE + FORCE RLS；RLS policy 双分支：TENANT 用 gcos_tenant_id()；PLATFORM 需双 GUC（app.platform_ops_scope='1' + app.platform_actor_id 非空），无 GUC 则不可见（fail-closed）。
- 金额 NUMERIC(20,0)（整数 minor）；currency CHAR(3) 正则 ^[A-Z]{3}$；无浮点列。
- snapshot_key TEXT PRIMARY KEY = SHA-256 幂等键，ON CONFLICT DO NOTHING 语义（append-only 幂等）。
- fact_label CHECK 固定 INTERNAL_SIMULATION_OBSERVATION_ONLY（费用是观察，非扣款/资金）。
- 权限：REVOKE ALL FROM PUBLIC/gcos_test_app/gcos_app；GRANT SELECT,INSERT ON fee_snapshot TO gcos_app（无 UPDATE/DELETE → append-only）。
- 注释完整；依赖 0001（tenant, gcos_tenant_id）。

## 4. 隔离验证结果（F 组实测）
- 环境：Docker postgres:16.6，隔离库 `gcos_full_mig_verify_009`，验证后 DROP 归零。
- 最终轮：`scripts/phase33_isolated_verify.sh` → SCRIPT_RC=0、PASS=42/FAIL=0、55 迁移全量 Up、MIG_FAIL=0（UTC 14:08:44→14:09:37）。
- 覆盖：0052/0053 Up/Down/Re-Up；0053 专项 13 项（4 放宽 CHECK + metadata 列 + event_key 唯一 + FORCE RLS×2 + 新态写入 + 重放被拒 + 跨租户 0 行 + Down fail-closed/Re-Up）；FORCE RLS；gcos_app 无 BYPASSRLS；双 GUC fail-closed；幂等重放 no-op。
- 原始日志：`evidence/F_PG16_ISOLATED_FULL_VERIFY_0052_0053_20261213T140844Z.log`（另有首轮 29 PASS 与全量 Down 链日志）。
- 全库反向 Down 链 45 成功 / 9 失败（历史迁移跨表依赖，非本阶段引入；0052/0053 自身回滚通过）；全库回滚走 GCOS_RECOVERY pg_dump。
- 不连生产、不伪造权威账本 APPLIED。

## 5. 权威账本状态
- `docs/MIGRATION_LEDGER_AUTHORITY_STATUS.md` = SUCCESSOR_V2_AUTHORITATIVE，Phase A 完成，Phase B NOT AUTHORIZED。
- 0052/0053 未在权威账本注册（BLOCKED_AUTH），如实保留，不伪造 APPLIED。

（0053 落地与隔离验证结果在集成后填充实测值。）
