# GCOS Phase 3.1 A-D — Final Evidence Audit & E-G Readiness Assessment

任务编号：`GCOS-COMMERCIAL-V1-PHASE3-1-AD-FINAL-EVIDENCE-AUDIT-AND-EG-READINESS-001`

工作区：`<AUTHORITY_WORKSPACE>`

审计性质：**只读证据审查 / 报告输出**。除生成本报告文件外，本任务未修改业务源码、Migration、SQL、数据库、RLS、角色、权限、Provider、生产环境，未创建新的正式完整备份包，未篡改历史证据。

---

## 1. 最终结论

```text
A-D FINAL SOURCE EVIDENCE AUDIT: PASS_WITH_LIMITATIONS
A-D SOURCE / REPORT CONSISTENCY: PASS
A-D TEST EVIDENCE VERIFICATION: PASS
FROZEN BOUNDARY VERIFICATION: PASS
FORMAL BACKUP / CURRENT VERIFICATION: PASS
NEW P0 FINDINGS: 0
P1 FINDINGS / LIMITATIONS: 3
E-G IMPLEMENTATION AUTHORIZATION: NOT_AUTHORIZED_IMPLEMENTATION
COMMERCIAL V1 RELEASE READINESS: NOT READY
COMMERCIAL RELEASE STATUS: NOT READY
```

结论说明：A-D 的源码实施事实、测试证据、冻结边界、SHA 清单和正式备份链均可核对，与原交付报告主体一致；但身份访问审计动作覆盖、下载/删除请求可达性、平台审核 HTTP 路由尚未形成完整运营能力，因此不能把 A-D 报告为“身份安全验收通过”或“商业发布 READY”。

---

## 2. 审计范围与方法

本次审计直接读取以下原始材料并交叉核验，不采信报告中的转述作为唯一依据：

- A-D 实施报告与证据索引：
  - `docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_1_IDENTITY_AD_SOURCE_IMPLEMENTATION_001/SOURCE_IMPLEMENTATION_REPORT.md`
  - `.../FINAL_DELIVERY_REPORT.md`
  - `.../EVIDENCE_INDEX.md`
- 实际源码：
  - `apps/api/src/identity/identity.types.ts`
  - `apps/api/src/identity/identity.service.ts`
  - `apps/api/src/identity/identity.repository.ts`
  - `apps/api/src/identity/identity.dto.ts`
  - `apps/api/src/identity/identity.errors.ts`
  - `apps/api/src/identity/identity.module.ts`
  - `apps/api/src/identity/merchant-kyb.controller.ts`
  - `apps/api/src/identity/merchant-identity.controller.ts`
  - `apps/api/src/identity/identity-domain.test.ts`
  - `apps/api/src/app.module.ts`
  - `apps/api/src/common/api-error.ts`
  - `apps/web/src/lib/auth-api.ts`
  - `apps/web/src/app/dashboard/settings/page.tsx`
- 原始日志与清单：
  - `.../evidence/IDENTITY_DOMAIN_TEST.log`
  - `.../evidence/API_FULL_TEST.log`
  - `.../evidence/WEB_FULL_TEST.log`
  - `.../evidence/TYPECHECK_ALL.log`
  - `.../evidence/BUILD_ALL.log`
  - `.../evidence/AD_SOURCE_BOUNDARY.log`
  - `.../AD_SHA256.txt`
- 备份证据：
  - `<BACKUP_ROOT>/_backup_system/CURRENT.json`
  - `<BACKUP_ROOT>/GCOS_BACKUP_20261204_055524/GCOS_BACKUP_REPORT.md`
  - `<BACKUP_ROOT>/GCOS_BACKUP_20261204_062739/GCOS_BACKUP_REPORT.md`
  - `<BACKUP_ROOT>/.staging/FAILED_GCOS_BACKUP_20261204_055151`
- 决策与授权依据：
  - `docs/decisions/GCOS-COMMERCIAL-V1-PHASE3-1-UNIFIED-FOUNDER-DECISION-PACKAGE-001/`
  - `docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_1_OPERATIONAL_P0_DECISION_001/FINAL_DELIVERY_REPORT_IDENTITY_EXTENSION.md`

---

## 3. 逐项测试证据核验

| 项目 | 原始证据结果 | 审计判定 |
|---|---|---|
| 身份域定向测试 | `IDENTITY_DOMAIN_TEST.log`：`18 passed / 0 fail`，`EXIT_CODE=0` | PASS |
| API 全量测试 | `API_FULL_TEST.log`：`53 passed | 12 skipped (65)` 文件；`518 passed | 159 skipped (677)` 用例；`EXIT_CODE=0` | PASS；159 SKIPPED 未计入 PASS |
| Web 全量测试 | `WEB_FULL_TEST.log`：`12 passed` 文件；`113 passed` 用例；`EXIT_CODE=0` | PASS |
| 全仓 typecheck | `TYPECHECK_ALL.log`：shared/contracts/scan-core/web/api/worker 全部 `Done`，`EXIT_CODE=0` | PASS |
| 全仓 build | `BUILD_ALL.log`：packages/web/api/worker `Done`，`EXIT_CODE=0` | PASS；Next.js ESLint warning 不构成失败 |
| SHA-256 manifest | 独立逐行重算 `AD_SHA256.txt`：`TOTAL_LINES=23 OK=23 FAIL=0` | PASS |
| 冻结边界 | `AD_SOURCE_BOUNDARY.log`：`baseline_files=100`、`ad_intentional_changes=4`、`frozen_checked=132`、`frozen_pass=132`、`frozen_intentional=4`、`new_identity_files=9`、`failures=0` | PASS |
| Migration 边界 | `infrastructure/db/0027*`、`infrastructure/db/0028*` 均未发现 | PASS |

API 日志中出现 `RateLimitGuard` 的错误输出行，但测试汇总为 518 PASS / 159 SKIPPED / 0 FAIL 且退出码 0；本次审计不把它改写为失败，也不把 skipped 计为通过。

---

## 4. A-D 源码重点核验结果

| 核验项 | 源码证据 | 结论 |
|---|---|---|
| KYB OWNER 权限 | `IdentityService.assertMerchantOwner()` 仅允许 `MERCHANT_OWNER`；控制器 tenant/actor/role 均来自 `req.auth!` | PASS |
| KYB 五值枚举与六标签 | `KYB_REVIEW_STATES` 保持 5 值；`displayKybState()` 派生 6 个业务标签 | PASS |
| KYB 终态保护 | `submitKyb()` 对 `APPROVED` / `REJECTED` 抛 `IDENTITY_STATE_CONFLICT`；`recordVerificationDecision()` 同步 KYB projection | PASS |
| 平台决策白名单 | `isAllowedPlatformKybTransition()` 与 0026 一致；`APPROVED`/`REJECTED` 不可重开 | PASS（领域层）；HTTP 未暴露，见 P1-03 |
| KYC/KYB 隔离 | `VerificationCase.type` 分离；`KYC_STATES` 与 KYB 状态机独立；KYC VERIFIED 不改变 tenant.status | PASS |
| PersonRelationship 多角色 | 独立关系记录，角色枚举含 UBO/DIRECTOR/LEGAL_REPRESENTATIVE/AUTHORIZED_REPRESENTATIVE/CONTROL_PERSON/OTHER；同时校验 entity/person 属于同 tenant | PASS |
| ReviewHistory append-only | `IdentityRepositoryPort` 只有 `appendHistory()` 写入口，无 update/delete 路径；测试验证 4 条历史顺序 | PASS |
| 身份元数据与商品文件域隔离 | `objectRef = mock://identity/<id>`；无 `file_object`、无 presigned download、无商品文件 purpose 复用 | PASS |
| 真实证件字段/字节/URL | `NaturalPerson` 无证件号/完整出生日期字段；`maskedBirthDate` 仅允许 `YYYY-**` 或 `****-**`；存储层不保存/返回证件字节或真实 URL | PASS |
| 跨租户/跨 case/跨 purpose | 存储 key 为 `tenantId|objectId`；`readMetadata`/`requestDownload`/`requestDelete` 校验 caseId 与 purpose；repository 查询均带 tenant 过滤 | PASS |
| Mock 不被误认真实持久化 | `storage_mode='NON_PERSISTENT_MOCK'`、`objectRef=mock://identity/...`、源码注释与报告均声明进程内存、重启丢失、非生产存储 | PASS |

---

## 5. 冻结边界与授权边界核验

`AD_SOURCE_BOUNDARY.log` 显示 132 项冻结检查全部通过，4 项标记为 `AD_INTENTIONAL_CHANGE`，9 个新增 identity 文件标记为 `PASS_SOURCE_ONLY`，`failures=0`。独立检查 `infrastructure/db` 未发现 0027/0028 文件。

本次审计未发现以下越界行为：

```text
MIGRATION_CREATED_BY_AUDIT: NO
SQL_EXECUTED_BY_AUDIT: NO
DATABASE_CONNECTED_BY_AUDIT: NO
RLS_ROLE_PERMISSION_DEFINER_CHANGED_BY_AUDIT: NO
PAY_SM_PAY_EI_LEDGER_REFUND_FROZEN_SEMANTIC_CHANGE_BY_AUDIT: NO
REAL_IDV_PROVIDER_CONNECTED_BY_AUDIT: NO
REAL_PAYMENT_PROVIDER_CONNECTED_BY_AUDIT: NO
REAL_FUNDS_TOUCHED_BY_AUDIT: NO
PRODUCTION_DEPLOYED_BY_AUDIT: NO
FORMAL_FULL_BACKUP_CREATED_BY_AUDIT: NO
```

---

## 6. 正式备份与 CURRENT 有效性核验

| 项目 | 证据 | 结论 |
|---|---|---|
| CURRENT 指针 | `<BACKUP_ROOT>/_backup_system/CURRENT.json` 仍为 `GCOS_BACKUP_20261204_062739` | VALID |
| 实施前备份 | `GCOS_BACKUP_20261204_055524` 报告 `BACKUP PASS`，SHA/CRC PASS，恢复抽样 12/12 | PASS |
| 实施后备份 | `GCOS_BACKUP_20261204_062739` 报告 `BACKUP PASS`，16,103 文件，2,257,211,565 字节，SHA/CRC PASS，恢复抽样 12/12 | PASS |
| 失败备份暂存 | `<BACKUP_ROOT>/.staging/FAILED_GCOS_BACKUP_20261204_055151` 仍存在，未删除/未修改 | PRESERVED |
| CURRENT 内 A-D 源码 | 备份内 `identity.service.ts` / `identity.repository.ts` 哈希与工作区一致：`a70460...` / `a5f99c...` | PASS |
| 关键清单 | `manifests/FILE_MANIFEST.csv`、`manifests/RESTORE_SAMPLE.json`、`restore_instructions/RESTORE.md` 存在 | PASS |

补充说明：备份报告中的 `ZIP 文件数量：20` 指备份树内 ZIP 总数，ZIP 分布在 `archives/` 及多个子目录，不等于备份根目录直接可见的 ZIP 数量。备份报告明确声明包含凭证类文件与数据库转储，备份介质须保持与源端同等保密等级；本次审计未外发、未复制、未读取其中内容。

---

## 7. P0 / P1 问题清单

### 7.1 P0

```text
NEW_P0_COUNT: 0
```

未发现会推翻 A-D 源码实施事实、造成真实身份资料泄漏、造成跨租户越权、造成真实资金风险或伪造冻结边界的 P0 问题。

### 7.2 P1 限制项

| 编号 | 级别 | 事实 | 影响 | 原报告披露情况 |
|---|---|---|---|---|
| P1-01 | P1 / 新发现 | `IdentityAccessAction` 定义 `VIEW`，设计文档要求 `VIEW / DOWNLOAD / EXPORT / VERIFY / DELETE_REQUEST` 全量审计；但实际 `MockIdentityStorage` 只产生 `VERIFY`、`DOWNLOAD`、`EXPORT`、`DELETE_REQUEST`，`readMetadata()` 记录为 `VERIFY`，没有任何路径产生 `VIEW` | 不能声称身份访问审计五类动作全部覆盖；D 阶段身份安全验收前必须定义 `VIEW` 与 `VERIFY` 的边界或补齐实现 | 原报告 D 节笼统称“访问审计记录 VIEW / DOWNLOAD / EXPORT / VERIFY / DELETE_REQUEST”，与实际代码不完全一致 |
| P1-02 | P1 / 新发现 | `requestDownload()` 与 `requestDelete()` 存在于 `IdentityStoragePort` / `MockIdentityStorage`，但 `IdentityService` 和 controller 未暴露对应受控 API；`requestExport()` 虽暴露但始终拒绝 | 下载请求与删除请求不可通过服务层/HTTP 运营路径触发，不能称为完整 D 阶段受控上传、预览、下载、导出、删除请求 API | 原报告 D 节列出存储能力，未明确服务/HTTP 不可达 |
| P1-03 | P1 / 已披露 | `recordVerificationDecision()` 具备平台决策领域能力，但没有平台 HTTP controller/DTO/页面；KYB `NEEDS_INFO`/`APPROVED`/`REJECTED` 尚不能通过平台后台完成 | 平台审核闭环未形成；属于后续实施范围，不推翻 A-D 源码测试通过 | 原报告第 6 节已披露“平台审核 HTTP 路由属于 E-H 范围” |

### 7.3 非 P0/P1 观察项

- `registrationNumber` 与 `externalSubjectRef` 为自由文本，虽在 DTO 注释中声明为业务注册号/不透明引用，但源码未强制禁止填入真实证件号。当前为进程内存 Mock，不构成实际泄露；进入真实资料阶段前应增加格式约束与法律审查。
- `upsertMerchantEntity()` 每次调用生成新 ULID，且当前无 HTTP 路由暴露；若后续直接复用该服务方法，需要明确“一 tenant 一企业主体”还是“一 tenant 多企业主体”的约束，避免主体重复。
- API 日志中的 `RateLimitGuard` 错误输出未导致测试失败，但应在后续运营审计中确认是否为预期负向测试输出。

---

## 8. E / F / G 分阶段就绪矩阵

所有三阶段当前均为 `NOT_AUTHORIZED_IMPLEMENTATION`。本审计只评估就绪条件，不构成实施授权。

| 阶段 | 已有源码能力 | 缺少的源码能力 | 缺少的创始人决策 | 需独立授权的 DB 操作 | 法律 / Provider 确认 | 就绪结论 |
|---|---|---|---|---|---|---|
| E — Mock 退款权威证据链 | Refund R2 领域服务、Postgres adapter、0025 生命周期；`REFUND_AUTHORITATIVE_EVIDENCE_MISSING` fail-closed；Cart→Quote→Checkout→PaymentIntake→Settlement 权威链路已存在；`financial_event` observation-only | 订单 binding 写入/读取；`gcos_refund_load_order_context_v2` 调用；默认公开购买路径切换及 legacy 不可退款提示；同事务 binding + audit + finalize idempotency；获批时才写零费率 journal | `DR-P31-02`、`FIN-P31-ZERO-JOURNAL-01` 均 PENDING；`DR-M1A2-002` 仍 OPEN | 后继 Migration（编号由 Registry 确认，不默认 0028）、binding 表、context 函数、GRANT、隔离 PG16 Up/Down/RLS/ACL/跨订单负向测试 | 财务：零费率 journal 是否仅表达已验证结算事实；无真实 Provider/真实资金；不得伪造 journal/digest | NOT_AUTHORIZED_IMPLEMENTATION |
| F — UNKNOWN 退款恢复 | `resolveUnknown` HTTP 路由；`platform:refund:resolve` 专用权限；step-up；状态 UNKNOWN、generation、64-hex digest 格式校验；Refund R2 状态机与失败审计 | 以 binding digest 为权威核验；binding 的 quote/journal 有效性、journal 未冲正、金额币种一致性；禁止 `tenant_latest_journal` fallback；`gcos_refund_verify_evidence` 调用；失败状态保持规则最终化 | `DR-P31-04` PENDING；依赖 E 阶段 binding；需确认 DR-REF 白名单是否支持 `NEEDS_REVIEW` | E 阶段 DB 对象基础上追加 verify 函数/GRANT（若与 E 同 Migration 必须显式写明）；隔离 PG16 正确 digest、错误 digest、错误 generation、跨租户、SUPPORT 拒绝、失败不过账/不撤权测试 | 真实退款/资金/Provider 未授权；Mock 阶段不得宣称真实退款恢复合规 | NOT_AUTHORIZED_IMPLEMENTATION |
| G — 平台统一审计 | `GET /platform/audit` 与 `platform:audit:read` OWNER/ADMIN 门禁；`platform_audit_log` append-only；商户侧 `GET /merchant/identity/access-audit` 仅元数据 | `gcos_platform_audit_unified_list` DEFINER STABLE 函数；PLATFORM/FINANCIAL/REFUND/KYB 来源映射；服务端筛选与 keyset cursor `(created_at, audit_id, source)`；`p_limit` 1..500 收敛；统一 service/controller/前端；数据最小化投影；不授予 app 审计底表 SELECT | `DR-P31-03`、`DR-P31-06`、`DR-P31-08` 均 PENDING；权限矩阵必须不变 | 后继 Migration（编号由 Registry 确认）、DEFINER 函数、精确 GRANT/REVOKE、隔离 PG16 跨来源/游标/ACL/数据最小化测试；不改 0007/0024/0025/0026 签名与 Phase2 权限矩阵 | `IDENTITY` 来源在完整 D 阶段、身份资料安全审查和法律意见通过前不得启用；不输出证件号、出生日期、文件内容、原始 URL、token/密钥 | NOT_AUTHORIZED_IMPLEMENTATION |

---

## 9. 下一阶段需要创始人批准的具体事项

1. **A-D 剩余能力闭合（如继续）**
   - 明确是否授权补齐平台 KYB 决策 HTTP 路由、DR-P31-05 精确查询与 DR-P31-06 reasonCode 审计闭环。
   - 明确 `VIEW` 与 `VERIFY` 的语义边界，并授权补齐受控下载/删除请求 API 与相应测试。
   - 任何代码变更仍须按 `GCOS-INFRA-DUAL-AREA-BACKUP-POLICY-004` 先创建并验证正式完整备份。

2. **E — Mock 退款权威证据链**
   - 批准 `DR-P31-02`。
   - 单独批准或拒绝 `FIN-P31-ZERO-JOURNAL-01`；未批准时不得生成 journal，退款保持 fail-closed。
   - 确认 `DR-M1A2-002` 继续 OPEN。
   - 单独授权源码、Migration、隔离 PG16 运行态验证；不得连生产、不得接真实 Provider 或真实资金。

3. **F — UNKNOWN 退款恢复**
   - 批准 `DR-P31-04`。
   - 确认 `DR-REF` 状态机是否支持失败时保持 `UNKNOWN` 或转 `NEEDS_REVIEW`。
   - 依赖 E 阶段 binding 完成；单独授权源码与 DB 验证，可同批裁决但必须单独验收。

4. **G — 平台统一审计**
   - 批准 `DR-P31-03`、`DR-P31-06`、`DR-P31-08`。
   - 确认沿用 Phase 2 `platform:audit:read` 权限矩阵，不新增 alias，不向 app 角色开放审计底表 SELECT。
   - 单独授权源码、Migration、DEFINER/ACL 与隔离 PG16 验证；`IDENTITY` 来源暂不启用。

5. **身份与法律前置**
   - `DR-P31-09` 至 `DR-P31-12` 仍为 `PENDING FOUNDER DECISION`。
   - 真实身份资料、保留期限、删除例外、跨境传输、UBO 阈值、买家 KYC 义务需法律意见。
   - IDV / Payment Provider 字段、API、能力与责任边界需合同确认；不得虚构。

---

## 10. 本任务操作边界声明

```text
AUDIT_ONLY: YES
REPORT_FILE_CREATED: YES
BUSINESS_SOURCE_MODIFIED: NO
MIGRATION_CREATED: NO
MIGRATION_REGISTERED: NO
MIGRATION_EXECUTED: NO
SQL_EXECUTED: NO
DATABASE_CONNECTED: NO
RLS_ROLE_PERMISSION_DEFINER_CHANGED: NO
PROVIDER_CONNECTED: NO
REAL_IDENTITY_DOCUMENT_PROCESSED: NO
REAL_FUNDS_TOUCHED: NO
PRODUCTION_DEPLOYED: NO
FORMAL_FULL_BACKUP_CREATED: NO
HISTORICAL_EVIDENCE_TAMPERED: NO
```

---

## 11. 最终状态

```text
A-D FINAL SOURCE EVIDENCE AUDIT: PASS_WITH_LIMITATIONS
E-G READINESS: NOT_AUTHORIZED_IMPLEMENTATION
NEXT STAGE REQUIRES FOUNDER APPROVAL
COMMERCIAL V1 RELEASE READINESS: NOT READY
COMMERCIAL RELEASE STATUS: NOT READY
```
