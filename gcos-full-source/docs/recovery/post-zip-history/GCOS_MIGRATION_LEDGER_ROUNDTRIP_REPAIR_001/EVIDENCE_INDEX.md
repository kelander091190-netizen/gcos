# 阶段 A 证据索引

**任务编号：** `GCOS-MIGRATION-LEDGER-ROUNDTRIP-REPAIR-001`  
**性质：** 冻结边界判定、Option B 授权与阶段 A 实施证据索引  

---

## 1. 本目录交付物

| 文件 | 用途 |
|---|---|
| `FREEZE_BOUNDARY_DETERMINATION.md` | 批准前冻结边界判定（历史轮次证据） |
| `DECISION_REQUEST.md` | 控制源处置请求（历史轮次证据） |
| `FOUNDER_INTENT_DR_MLR_ROUNDTRIP_001.md` | Option B 意向记录（尚未签署轮次） |
| `FOUNDER_APPROVAL_DR_MLR_ROUNDTRIP_001.md` | 创始人“批准”正式授权记录 |
| `FREEZE_BOUNDARY_VERIFY.py` / `.log` | 冻结边界只读核验脚本与输出 |
| `FROZEN_ARTIFACT_SHA256.txt` | 冻结/派生工件 SHA 证据 |
| `SOURCE_REPAIR_LIST.md` | 阶段 A 源码修复清单 |
| `MIGRATION_LEDGER_V2_STATE_MODEL.md` | V2 状态模型 |
| `UP_DOWN_LIFECYCLE_STATE_DIAGRAM.md` | UP/DOWN/UP 生命周期图 |
| `AUTHORITATIVE_REGISTRATION_0001_0022.md` | 0001–0022 权威注册核对表 |
| `DOWN_ORDER_VERIFICATION_REPAIR.md` | DOWN 完全逆序验证报告 |
| `UNKNOWN_BLOCKING_AND_RECOVERY_REPAIR.md` | UNKNOWN 阻断与受控恢复报告 |
| `HISTORICAL_STATE_COMPATIBILITY.md` | 历史状态兼容方案 |
| `SUCCESSOR_V2_SHA256.txt` | successor 权威文件与旧历史文件 SHA |
| `OFFLINE_TESTS.log` | 16/16 离线测试输出 |
| `EXECUTOR_VERIFY.json` / `EXECUTOR_PLAN_UP.json` / `EXECUTOR_PLAN_DOWN.json` | 执行器 registry 验证与离线计划 |
| `SIMULATED_ROUNDTRIP.json` | 24/24/24 离线状态机模拟结果 |
| `PHASE_A_VERIFY.log` | 11/11 静态验收输出 |
| `INDEPENDENT_REVIEW_PHASE_A.md` | 独立复审：PASS WITH NON-BLOCKING FINDINGS |
| `REVIEW_FINDINGS_DISPOSITION.md` | 非阻断发现处置 |
| `PHASE_A_FINAL_REPORT.md` | 阶段 A 最终报告 |
| `PHASE_A_STATUS.md` | 当前状态索引 |
| `P0_BACKUP_EVIDENCE.md` | P0 备份证据 |
| `DELIVERY_SHA256.txt` | 本目录最终交付物 SHA 清单 |

---

## 2. 关键既有证据

| 文件 | 关键位置 | 证明内容 |
|---|---|---|
| `docs/recovery/post-zip-history/0014A_OIDVECTOR_DEFECT_ANALYSIS_REPORT.md` | `:42` | 明确称 `postgres_migration_ledger_control.sql` 为“冻结账本” |
| `docs/recovery/post-zip-history/0014A_PATCH_IMPLEMENTATION_AND_LEDGER_REFREEZE_REPORT.md` | `:1,:22,:167` | 冻结账本修改必须作为独立受控重冻结事项 |
| `docs/recovery/post-zip-history/GCOS_MVP05_BUYER_CHECKOUT_RUNTIME_INTEGRATION_001/FINAL_SHA256.txt` | `:24,:36` | 冻结控制文件与 harness 均在运行态集成最终 SHA 清单中 |
| `infrastructure/db/postgres_migration_ledger_control.sql` | `:61-71` | APPLIED 主键方向盲 |
| 同上 | `:189-203` | `assert_allowed()` 方向盲 |
| 同上 | `:267-281` | `attempt_begin()` 方向盲 |
| 同上 | `:24-27,:514-581` | DOWN 顺序声明与 seed 注册范围 |
| 同上 | `:382-386` | `attempt_finish()` 可二次改写 UNKNOWN |
| 同上 | `:105-125` | UNKNOWN 门禁只按同 id/direction |
| 同上 | `:456-459` | resolve 证据仅非空检查 |
| `docs/recovery/post-zip-history/GCOS_MVP05_BUYER_CHECKOUT_RUNTIME_INTEGRATION_001/RT_MIGRATION_HARNESS.py` | `:299-300` | DOWN 按硬编码列表执行，忽略 `_order` |
| `docs/recovery/post-zip-history/GCOS_MIGRATION_LEDGER_ROUNDTRIP_INDEPENDENT_AUDIT_001/MIGRATION_LEDGER_ROUNDTRIP_INDEPENDENT_AUDIT.md` | `:20-68` | 最终 FAIL 与 P0/P1/P2 清单 |
| 同上 `FINDINGS_AND_MINIMAL_FIX_PLAN.md` | `:20-120` | 最小修复方案及授权边界 |

---

## 3. 冻结文件当前 SHA

详见 `FROZEN_ARTIFACT_SHA256.txt`。关键值：

```text
infrastructure/db/postgres_migration_ledger_control.sql
f2bab4253e85d3d018147bfa5ba44b0bbdc1525bd0a75d938747e64ba3d28621

RT_MIGRATION_HARNESS.py
90a5edb68cfb8b9b293c2eddd00d4f9804a3dfe3123459e986f557f51f00ebf7
```

两者与 `FINAL_SHA256.txt` 冻结值一致，本轮未改动。

---

## 4. 阶段 A 边界声明

```text
新增权威源码与文档：SUCCESSOR V2 文件、生成器、状态机、执行器、校验器、测试、派生账本、权威状态索引。
旧冻结控制文件、旧 harness、旧派生账本、旧校验器、冻结 0006/0013/0014/0014a/0015 Migration 均未修改。
未连接数据库、Redis、生产环境或支付 Provider。
未执行 SQL/DDL/DML/UP/DOWN/Migration。
真实数据库 roundtrip 未声称通过；阶段 B 仍需单独授权。
```
