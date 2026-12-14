# Commercial V1 Phase 2 — 决策摘要

任务：`GCOS-COMMERCIAL-V1-PHASE2-DECISION-PACKAGE-001`  
性质：创始人一次性审阅与授权依据  
状态：**DECISION PACKAGE COMPLETE / AUTHORIZATION PENDING**

---

## 1. 一句话结论

Phase 1 的四个业务阻断中，**KYB、Ledger、平台退款权限可以通过一个收敛后的最小 Migration 0026 关闭**；**普通 Mock 订单退款应走“禁止无权威证据成功”的方案 B，不需要写 0026 SQL**。创始人只需确认下列 5 项，即可进入隔离 PG16 实施，不必重新进行大范围盘点。

---

## 2. 需要创始人裁决的 5 项

| # | 决策项 | 建议 | 若不批准的后果 |
|---|---|---|---|
| D-1 | 0026 最小范围 | **批准**独立 `merchant_review` + 两个 Ledger 平台 list 函数 + 六个权限位 + 两个退款 reader `_v2` 函数；**不批准**扩展 `tenant_status`、新增 `PLATFORM_OPERATOR`、新增 LOGIN reader 角色、viewer 开 ledger、M26-D SQL。 | KYB/Ledger/退款专用权限继续 BLOCKED；Phase 1 源码别名与 fail-closed 继续有效。 |
| D-2 | 平台角色矩阵 | `OWNER/ADMIN` 全开 6 位；`SUPPORT` 开 refund read/decide/submit/resolve + risk read，**不开 ledger**；`VIEWER` 开 refund read + risk read，**不开 ledger/decide/submit/resolve**。应用层 operator 映射到 `PLATFORM_SUPPORT`。 | 权限矩阵无法固化；`operator` 对应关系 UNKNOWN。 |
| D-3 | 普通 Mock 订单退款 | **批准方案 B**：无权威 quote/journal 的订单禁止进入可执行退款；源码收敛为稳定 422，UI 明示不可退款；不改 0024/0025、不新增 `NOT_APPLICABLE`。 | 继续出现 raw `REFUND_ULID_INVALID` / `FINANCIAL_REVERSAL_JOURNAL_MISSING` 500，且 UI 可能误读。 |
| D-4 | 目标隔离库与执行范围 | 建议目标库 `gcos_commercial_v1_pg16_rt_001`；授权 0026 Up+Down；使用隔离 extension registry，不写权威 V2 控制 SQL。名称未批准前保持 UNKNOWN。 | 不得创建/注册/执行 0026；不得连接任何数据库。 |
| D-5 | 备份与 reader 路径 | 执行前必须验证备份容量并产生正式 `GCOS_BACKUP_*`；Ledger/退款平台读采用 token-hash DEFINER，**不新增可登录 reader 角色**。 | Phase 1 的 P0 备份 BLOCKED 状态延续；不得宣称最终备份完成。 |

---

## 3. 决策依据（一手证据）

| 结论 | 证据 |
|---|---|
| `tenant_status` 只有 3 值，且平台写函数只接受 active/suspended | `infrastructure/db/0001_auth_tenant.sql:46-58`；`0007_platform_admin.sql:340-379` |
| KYB 尚未实现 | `apps/api/src/merchant/merchant-operations.service.ts:176-196` |
| 0024 无 list 函数，14 表对 `gcos_app` 无 SELECT | `0024_financial_ledger.sql:721-765,1031-1085,1362-1363`；全文无 `_list` |
| 平台账务当前只返回事件索引且 raw journal BLOCKED | `apps/api/src/platform/platform-operations.service.ts:76-126` |
| 0007 无 refund/ledger/risk 权限位 | `0007_platform_admin.sql:88-108`；SQL 全库检索 0 处 |
| 源码别名 workaround 明示需 0026 | `apps/api/src/platform/commercial-platform.guard.ts:22-34` |
| 退款 ULID/journal 断言为 fail-closed | `0025_refund_lifecycle.sql:148-158,543-601`；`0024_financial_ledger.sql:1187-1190,1235` |
| `NEEDS_REVIEW` 只是 ledgerStatus | `refund.types.ts:35-43`；`0025:228-231` |
| 0023/0024/0025 均未进入权威 V2 控制 SQL | `postgres_migration_ledger_control_v2.sql:653-738`；`0023:11-13`；`0024:11-12`；`0025:8-10` |
| Phase 1 完整 P0 备份阻断 | `GCOS_COMMERCIAL_V1_MERCHANT_OPERATIONS_CLOSURE_001/P0_BACKUP_STATUS.md:6-21` |

---

## 4. 本包交付物

1. `COMMERCIAL_V1_PHASE2_MIGRATION_0026_MINIMAL_SCOPE.md` — 最小 SQL 范围、权限边界、Up/Down、删除项与授权建议。
2. `COMMERCIAL_V1_MOCK_REFUND_POLICY_PROPOSAL.md` — 两条退款路径、错误根因、方案 B 推荐与验收标准。
3. `COMMERCIAL_V1_PHASE2_EXECUTION_PLAN.md` — WP-1~WP-5 连续工作包、依赖/边界/验收/阻断。
4. `COMMERCIAL_V1_PHASE2_DECISION_SUMMARY.md` — 本文件。
5. `PHASE2_FROZEN_BOUNDARY_REPORT.md` + `evidence/PHASE2_FROZEN_BOUNDARY.log` — 冻结边界实测。
6. `PHASE2_DECISION_SHA256.txt` + `evidence/PHASE2_SHA256_VERIFY.log` — 交付文件 SHA256 清单与校验（7/7 OK）。

---

## 5. 边界与状态

```text
DECISION PACKAGE: COMPLETE
READ-ONLY REVIEW: PASS
DATABASE CONNECTION: NONE
SQL / MIGRATION / ROLE / RLS CHANGE: NONE
BUSINESS SOURCE CHANGE: NONE
FROZEN FILE CHANGE: NONE
FROZEN BOUNDARY RECHECK: 136/136 PASS
PHASE 1 MANIFEST RECHECK: 44/44 OK
MIGRATION 0026: NOT CREATED / NOT REGISTERED / NOT EXECUTED
PHASE 2 IMPLEMENTATION: NOT STARTED
REAL PROVIDER / REAL FUNDS / PRODUCTION: NOT AUTHORIZED
COMMERCIAL RELEASE STATUS: NOT READY
```

---

## 6. UNKNOWN（不得当作 PASS）

1. 目标隔离库名、Up/Down 授权、角色矩阵、M26-D 裁决、reader 路径：均待创始人书面确认。
2. 当前数据库实时状态：未连接、未核验。
3. `operator` 对应的 SQL 角色无一手证据。
4. Redis/MinIO/ClamAV 服务当前可用性未探测。
5. `I:` 盘空间是否已恢复未探测；Phase 1 备份阻断仅为历史证据。
6. R2 原始冻结脚本 `failures=8` 与最终核对 `failures=0` 的口径差异已有历史解释，但本包不重新裁定原始脚本，仅以 Phase 1 最终冻结日志作为基线。

---

## 7. 下一步

```text
IF D-1~D-5 APPROVED:
  按 COMMERCIAL_V1_PHASE2_EXECUTION_PLAN.md 从 G0/G1 进入 WP-1。
IF ANY DECISION PENDING OR REJECTED:
  不创建、不注册、不执行 0026；不改业务源码；保持当前 Phase 1 SOURCE CLOSURE 基线。
```
