# Commercial V1 Phase 2 — 连续执行计划

任务：`GCOS-COMMERCIAL-V1-PHASE2-DECISION-PACKAGE-001` / 任务 C  
性质：后续实施编排（本轮只做计划）  
状态：**PLAN READY / AUTHORIZATION PENDING / NOT STARTED**

---

## 0. 总体原则

1. **先授权后执行**：`MIGRATION_0026_AUTHORIZATION_REQUEST.md:116-126` 的 5 项前置条件未满足前，不得创建/注册/执行 0026，不得改角色或权限。
2. **先静态后运行态**：先完成源码、SQL 静态测试、fake-pool 测试、SHA/冻结边界；获授权后才打开 DB/Redis/HTTP 门控。
3. **跳过不算通过**：Phase 1 的 `489 PASS / 159 skipped` 中，159 skipped 必须继续保持 skipped，直到对应门控与真实资源就绪。
4. **历史证据不外推**：0023/0024/0025 均为隔离库非权威 extension；生产执行 NO EVIDENCE。
5. **冻结边界不动**：0001–0025、权威 V2 控制 SQL/extension、PAY-SM/PAY-EI、DR-REF 决策档案不改。
6. **真实 Provider/资金/生产部署不启动**。
7. 集中实施、集中修复最多两轮；超过则停止并报告，不反复拆分汇报。

---

## 1. 工作包总览

| WP | 名称 | 前置 | 授权边界 | 验收结论口径 |
|---|---|---|---|---|
| WP-1 | Migration 0026 源码与隔离 PG16 验证 | 创始人书面授权 + 目标库 + 备份容量确认 | 仅授权的新 SQL/角色/权限；不改冻结文件 | 0026 UP/DOWN + 结构/RLS/ACL 测试 PASS |
| WP-2 | Commercial V1 DB / Redis / HTTP 集成测试 | WP-1 完成后或独立授权的目标库 | 只打开已授权门控与服务 | 159 skipped 中适用项转 PASS，不适用项明列 |
| WP-3 | KYB / 退款权限 / Ledger / Risk 运行态验收 | WP-1 + WP-2 | 不改业务核心语义 | 角色矩阵、跨租户、审计 fail-closed PASS |
| WP-4 | 普通 Mock 订单退款缺口关闭 | 创始人选择方案 B + 源码修改授权 | 源码/UI/测试；不改 0024/0025 | 稳定 422 + 零伪造 + 负向测试 PASS |
| WP-5 | 商户与平台后台最终回归 | WP-1~WP-4 全通过 + P0 备份成功 | 只读回归与交付 | 全量 typecheck/test/build/SHA/备份 PASS |

---

## 2. WP-1 — Migration 0026 源码与隔离 PG16 验证

| 字段 | 内容 |
|---|---|
| **目标** | 实现并执行最小 0026：独立 `merchant_review`、两个 Ledger 平台 list 函数、六个平台权限位、两个退款 reader `_v2` 函数；不实现 M26-D SQL。 |
| **前置依赖** | 创始人书面授权；目标隔离库名；Up/Down 是否均授权；角色矩阵确认；extension registry 路径确认；执行前备份容量核验。 |
| **建议目标库** | `gcos_commercial_v1_pg16_rt_001`（**建议名，状态 UNKNOWN / 待授权**；不得自行使用现有 R2/FL/PAY-EI 库）。 |
| **授权边界** | 允许创建新 SQL 文件 0026/up/down、独立 registry extension、新函数/表/类型/精确 GRANT；禁止改 0001–0025、权威 V2 控制 SQL、PAY-SM/PAY-EI、DR-REF、钱包/Payout/资金。 |
| **主要动作** | 1) 写 `0026_commercial_v1_operations.sql` 与 down；2) 写隔离 registry extension（step_order 在 0025 之后）；3) 静态测试与 SHA；4) 授权后执行 Up；5) PG16 结构/RLS/ACL/非空 Down 验证；6) 执行 Down 再 Up 验证可逆。 |
| **验收标准** | Up 幂等；Down 在非空 review 行时 fail-closed；14 张 financial 表对 `gcos_app` SELECT 仍为 0；新函数 REVOKE PUBLIC 且仅精确 GRANT；平台权限矩阵逐位匹配；无资金表/钱包/Payout 对象；registry 状态标记为 `ISOLATED EXTENSION REGISTERED`，不得简写为权威注册。 |
| **实际阻断** | 0026 请求仍 `REQUESTED / NOT AUTHORIZED / NOT EXECUTED`；目标库与执行范围 UNKNOWN；Phase 1 完整 P0 备份因 I 盘空间不足 BLOCKED；当前执行器 allowlist 不含建议库。 |
| **可复用资产** | `0025_REGISTRY_EXTENSION_V2.sql:9-59`；`migration_ledger_executor_v2.py` 的 V2 门禁；`0024.down.sql:17-40` / `0025.down.sql:12-41` 的非空保护模式；`postgres_migration_ledger_control_v2.sql:115-265` 的状态/SHA/顺序门禁。 |

---

## 3. WP-2 — Commercial V1 DB / Redis / HTTP 集成测试

| 字段 | 内容 |
|---|---|
| **目标** | 把 Phase 1 因门控未开而 skipped 的适用测试转为真实运行态证据。 |
| **前置依赖** | WP-1 授权目标库就绪；`TEST_DATABASE_URL`、`APP_DB_PASSWORD` 注入；按需要打开 `RUN_DB_TESTS` / `GCOS_RT_INTEGRATION` / `RUN_S3_TESTS` / `RUN_SCAN_TESTS`。 |
| **授权边界** | 只允许连接授权隔离库与本地测试服务；不得连生产；不得改冻结测试数据库断言（如 cart harness 的 `gcos_mvp05_s2_test`）。 |
| **主要动作** | 1) 运行 auth/merchant/product/store/website/public-website DB 测试；2) 运行 buyer checkout PG+HTTP 测试；3) 运行 platform owner bootstrap 与必要 file/order/platform 全栈测试；4) 对 159 skipped 逐项标注 PASS / STILL SKIPPED / NOT APPLICABLE。 |
| **验收标准** | 每个转 PASS 项有真实日志与库名；`CART-T8/T9` 永久 skip 保持 NOT APPLICABLE；buyer checkout 的 RateLimitGuard override 事实保留；Redis/MinIO/ClamAV 未启动的项不得标 PASS。 |
| **实际阻断** | 当前四个门控变量均 NOT_SET；`docker-compose.test.yml:5-13` 明确静态未启动；159 skipped 分布为 31+32+11+15+15+12+13+4+8+2+7+4+5。 |
| **可复用资产** | `buyer-checkout.runtime.integration.test.ts:55-385`（PG+HTTP，免 Redis）；`cart.postgres.integration.harness.ts:27-589`（run-scoped fixture 与精确清理）；`platform-owner-bootstrap.test.ts`（DEFINER/权限探针）。 |

---

## 4. WP-3 — KYB / 平台退款权限 / Ledger / Risk 运行态验收

| 字段 | 内容 |
|---|---|
| **目标** | 验证 WP-1 新增对象在真实 PG16 上满足业务与权限语义。 |
| **前置依赖** | WP-1 Up 成功；WP-2 基础 DB 测试通过；平台测试账号与目标库已授权。 |
| **授权边界** | 只读/受控写测试；不接真实 Provider；不写生产租户；不改 0007/0024/0025 冻结文件。 |
| **主要动作** | 1) KYB review list/decide 状态转移与审计；2) 六权限位角色矩阵；3) 退款 reader `_v2` 跨租户 fail-closed；4) Ledger list 事件/journal 投影与 cursor 隔离；5) Risk 四类派生项从真实状态生成。 |
| **验收标准** | active 商户默认行为不变；suspended 不被审核接口恢复；跨租户 decide/read 42501 或 404；viewer 不能 decide/submit/resolve；敏感操作 step-up 成功/失败双路径；`gcos_app` 直读 financial 表被拒；risk 项与真实 order/refund/merchant 状态一致。 |
| **实际阻断** | `reviewStatus()` 当前 `NOT_IMPLEMENTED`；平台权限位在 SQL 中 0 处；Ledger list 不存在；退款 reader 专用入口不存在；上述均需 WP-1 后才有对象可测。 |
| **可复用资产** | `platform.service.test.ts:344-373,521-560`（suspended/restore，当前整文件 skipped）；`commercial-v1.test.ts:24-109`（别名、租户隔离、风险派生）；R2 PG16 102 项 matrix 的跨租户/审计模板。 |

---

## 5. WP-4 — 普通 Mock 订单退款缺口关闭

| 字段 | 内容 |
|---|---|
| **目标** | 按推荐方案 B 关闭 Phase 1 报告 `:191` 的 BLOCKED。 |
| **前置依赖** | 创始人批准方案 B；源码修改授权（本决策包不授权改源码）。 |
| **授权边界** | 只改源码/UI/测试；不改 0024/0025；不改状态机；不改 PAY-SM/PAY-EI；不改 DR-REF；不写伪造 journal。 |
| **主要动作** | 1) 服务层权威证据门禁；2) 稳定 422 错误码与 pg 异常映射；3) ledger posting 防御性前置校验；4) UI 不可退款提示与按钮门禁；5) 负向测试与 PG16 验证。 |
| **验收标准** | 见 `COMMERCIAL_V1_MOCK_REFUND_POLICY_PROPOSAL.md` 第 6 节；尤其“无 refund_request / 无 journal / 无 revoke / 无成功状态”。 |
| **实际阻断** | M26-D A/B 未裁决；当前 raw SQL 异常源码推导为 500；无无-journal 端到端测试；`isFullRefund` PG 落库差异 UNKNOWN。 |
| **可复用资产** | `refund-flow.test.ts` 19 例；`refund-ledger-integration.test.ts` 6 例；R2 测试夹具与 102 项 matrix 的 fail-closed 断言模式。 |

---

## 6. WP-5 — 商户与平台后台最终回归

| 字段 | 内容 |
|---|---|
| **目标** | 形成可交付的 Commercial V1 Phase 2 验收包。 |
| **前置依赖** | WP-1~WP-4 完成；P0 备份容量与权限恢复；所有冻结文件复核通过。 |
| **授权边界** | 只读回归、文档、SHA、备份；不启动真实 Provider/资金/生产。 |
| **主要动作** | 1) API/Web typecheck、全量 test、隔离 build；2) 冻结边界与 SHA 复算；3) 汇总 159 skipped 的最终分类；4) 重新执行 P0 非破坏性备份并核验 CRC/restore；5) 生成最终报告。 |
| **验收标准** | API/Web 全量测试 0 FAIL；冻结边界 0 FAIL；Phase 2 SHA 清单全部 OK；正式 `GCOS_BACKUP_*` ID 存在且备份后交付文件要么纳入备份、要么明确标注未纳入；`COMMERCIAL RELEASE STATUS: NOT READY` 保持，除非另行授权关闭 Provider/资金/法律/KYB/生产门槛。 |
| **实际阻断** | 当前完整 P0 备份 BLOCKED（`WinError 112`）；E 盘交付快照不是正式 backup ID；真实 Provider/资金/生产部署未授权。 |

---

## 7. 执行顺序与门禁

```text
G0  创始人书面授权（范围、目标库、Up/Down、角色矩阵、M26-D=B、reader策略）
 ↓
G1  执行前：身份/冻结 SHA/备份容量/目标库 allowlist/门控变量检查
 ↓
WP-1 0026 源码 + 隔离 PG16 Up/Down/RLS/ACL
 ↓
WP-2 DB/Redis/HTTP 集成测试（不适用项明列）
 ↓
WP-3 KYB / 退款权限 / Ledger / Risk 运行态验收
 ↓
WP-4 Mock 退款策略 B 源码/UI/测试关闭
 ↓
WP-5 最终回归 + P0 备份 + 交付
```

---

## 8. 当前状态

```text
PHASE 2 EXECUTION PLAN: READY
PHASE 2 AUTHORIZATION: PENDING
MIGRATION 0026: NOT CREATED / NOT REGISTERED / NOT EXECUTED
DATABASE CONNECTION THIS PHASE: NONE
SQL / MIGRATION / ROLE / RLS CHANGE THIS PHASE: NONE
BUSINESS SOURCE CHANGE THIS PHASE: NONE
REAL PROVIDER / REAL FUNDS / PRODUCTION: NOT AUTHORIZED
COMMERCIAL RELEASE STATUS: NOT READY
```
