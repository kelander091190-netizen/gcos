# Phase33 → Phase34 遗留项登记册

TASK_ID: `GCOS-PHASE33-CLOSEOUT-AND-PHASE34-READINESS-001`
编制日期: 2026-12-13
纪律: 只登记真实状态，不把可修复工程问题无限期遗留；分类限定为 `FIX_IN_PHASE34 / BLOCKED_EXTERNAL / BLOCKED_AUTH / ALREADY_RESOLVED`。

## 1. 用户指定遗留项

| ID | 遗留项 | 分类 | 当前事实与证据 | Phase34 处理要求 |
|---|---|---|---|---|
| CR-01 | InMemory 默认运行路径及持久化切换 | **BLOCKED_AUTH** | `GAP-PERS-02`；非法值 fail-closed 已实现；在线 cutover 需新授权 | 不得静默切生产；Phase34 可在隔离 env 验证 identity/audit 的 postgres 模式 |
| CR-02 | Webhook 审计 PG 持久化 | **FIX_IN_PHASE34** | `F_INDEPENDENT_AUDIT.md` D4；当前仅 InMemory audit store | 新增/复用审计表与 adapter，隔离 PG16 验证；不接真实 Provider 密钥 |
| CR-03 | 0052/0053 权威迁移账本注册 | **BLOCKED_AUTH** | `MIGRATION_LEDGER_AUTHORITY_STATUS.md` Phase B NOT AUTHORIZED；账本无 0052/0053 | Phase34 任务书必须显式申请账本 Phase B 授权；未授权不得伪造 APPLIED |
| CR-04 | 完整浏览器商业 E2E | **FIX_IN_PHASE34** | `PHASE33_E2E_EVIDENCE.md` §2/§3；`scripts/phase32-commerce-e2e.mjs` 已存在但未跑 | 编排 API/Web/PG16/Redis + 合成 fixture；扩展身份/KYC/KYB 场景 |
| CR-05 | D6 八场景 PARTIAL | **FIX_IN_PHASE34** | D6 领域/API/DB PASS，浏览器层未跑 | 在隔离环境逐场景补跑；真实 Provider 部分仍 BLOCKED_EXTERNAL |
| CR-06 | 真实 Provider / 真实资金 / 真实身份资料 | **BLOCKED_EXTERNAL** | `GAP-EXT-01~05`；能力 PENDING_PROVIDER_CONFIRMATION | 需合同、Sandbox、法律税务、创始人授权；Phase34 只能用 Mock/Synthetic |
| CR-07 | 生产 DB / 生产部署 / 商业 MFA enforce | **BLOCKED_AUTH** | `GAP-AUTH-02` | 不在 Phase34 默认授权内；如需必须单独任务书 |
| CR-08 | MinIO / ClamAV 镜像缺失 | **BLOCKED_EXTERNAL** | `GAP-EXT-04` | 镜像可用后另行验证；不得以 Mock 冒充扫描通过 |
| CR-09 | 前端 2 条 Web 白盒断言失败 | **ALREADY_RESOLVED** | `F_WEB_TEST_FINAL_121_20261213.log` 121/0；§9.4 | 不再作为遗留；历史失败证据保留 |
| CR-10 | PG 集成 8 项 skipped | **ALREADY_RESOLVED** | `F_PG16_UNIFIED_INTEGRATION_8TESTS_20261213T141740Z.log` 8/8 PASS | 不再作为遗留 |
| CR-11 | 全库严格逆序 Down caveat | **BLOCKED_AUTH** | 45 成功/9 失败；历史迁移冻结；恢复走 pg_dump | 不修历史迁移；Phase34 迁移必须自身 Up/Down/ReUp 验证 |

## 2. 本轮只读核验新增/细化的遗留项

| ID | 遗留项 | 分类 | 当前事实与证据 | Phase34 处理要求 |
|---|---|---|---|---|
| CR-12 | CURRENT `includedFiles/includedBytes` 静态滞后 | **FIX_IN_PHASE34** | 实测 58,331/969,810,077 vs metadata 58,256/969,281,004；`MEASURE_CURRENT_TRUTH.ps1`；同步脚本只改 lastUpdatedAt | 在获得备份写授权的 Phase34 收尾中重算并同步 meta；本只读任务未修改 |
| CR-13 | SOURCE/CURRENT HASH TSV 末行字面反引号 | **FIX_IN_PHASE34** | 两 TSV 第 58,313 行 `[BT]t`；Manifest 自身 upsert 写入方式导致 | 修正为真实 TAB 分隔；重跑 TSV/KEY/RESTORE 一致性；当前任务禁改 |
| CR-14 | 0028 identity persistence 未执行/未注册 | **BLOCKED_AUTH** | `0028_identity_persistence.sql` 首行 FILE CREATION ONLY；权威账本无 0028 | Phase34 必须把 0028 及新迁移纳入隔离验证与账本授权申请 |
| CR-15 | 身份关系对象缺完整业务约束 | **FIX_IN_PHASE34** | UBO/Director/Legal Rep/Authorized Rep 仅有 role 枚举；无持股比例/授权书/有效期业务规则 | 补齐差异化身份路径与证据链 |
| CR-16 | 身份核验触发规则缺失 | **FIX_IN_PHASE34** | 源码仅有主体类型枚举；无 country/business/risk/provider/transaction 触发决策 | 设计 fail-closed 规则引擎；买家 KYC 默认关闭 |
| CR-17 | 身份证据 retention/legal hold 缺失 | **FIX_IN_PHASE34** | 加密存储有；无 TTL/保留策略；export NOT_SUPPORTED | 定义保留期、删除请求、legal hold 与审计告警 |
| CR-18 | 前端 `Provider authoritative` 误导文案 | **FIX_IN_PHASE34** | `dashboard/settings/identity/page.tsx:19` vs `identity.types.ts:40-42` | 改为 INTERNAL_SIMULATION / NOT_PERFORMED；禁止 Mock 冒充权威 |
| CR-19 | 三方对账差异端点未接前端 | **FIX_IN_PHASE34** | Controller 存在；web src 未调用；E 报告口径已过时 | 接入真实端点并保持只读 OBSERVATION_ONLY |
| CR-20 | 前端能力横幅 PLAN_CATALOG / BILLING_HISTORY / FEE_RULES / PLATFORM_PROVIDER / PLATFORM_SUBSCRIPTION | **FIX_IN_PHASE34** | `E_FRONTEND.md` §3；无假数据但能力不可用 | 后端端点落地后再接；LIVE 能力仍禁用 |
| CR-21 | 账户级数据导出/关闭未闭合 | **FIX_IN_PHASE34** | `PRD_IMPLEMENTATION_MAPPING.md` AUTH-008；requestIdentityExport NOT_SUPPORTED | 与 identity lifecycle 统一设计，但不处理真实身份证件 |
| CR-22 | 真实身份 Provider LIVE 接入 | **BLOCKED_EXTERNAL** | `identity-provider.mock.ts`；`review-policy` NOT_PERFORMED | 需合同/Sandbox/法律授权；Phase34 不得接入真实 |
| CR-23 | 买家 KYC 无条件要求风险 | **FIX_IN_PHASE34** | 当前未见 buyer KYC 流程；`KYC_STATES` 有 NOT_REQUIRED | 规则中显式默认关闭，禁止过度收集 |

## 3. 关闭原则

- `ALREADY_RESOLVED`：有最终日志/证据且本轮复核一致，不再列入未来必做。
- `FIX_IN_PHASE34`：工程可在隔离环境修复，不依赖真实资金/Provider/生产；Phase34 任务书必须写明验收标准。
- `BLOCKED_AUTH`：需要独立书面授权；工程准备可做，但不得执行生产/账本/cutover。
- `BLOCKED_EXTERNAL`：需要外部 Provider、合同、镜像、法律税务或真实资料；不得以 Mock 替代 PASS。

本登记册不修改任何源码、Migration、报告或 Manifest；仅作为 Phase34 统一实施任务书的输入。
