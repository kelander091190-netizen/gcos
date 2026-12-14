# GCOS Frontend Handoff Package

任务编号：`GCOS-FRONTEND-HANDOFF-PACKAGE-001`

本目录是供**网页版 AI 独立开发 GCOS 正式 UI**使用的只读交接包。目标读者不需要访问本地 GCOS 工作区，也不需要猜测后端接口、数据结构、业务状态或权限规则。

## 1. 重要边界

本交接包已完成：只读代码审计、页面/路由盘点、后端 API 盘点、DTO 与数据字典提取、RBAC 提取、页面—API 映射、业务状态机整理、核心业务流程整理、OpenAPI/TypeScript/JSON Schema/示例证据生成、前端约束与验收计划编写。

本交接包**没有完成**：新的业务功能开发、数据库变更、Migration 执行、真实 Provider 接入、真实资金/身份/通知接入、生产部署、在线 cutover、浏览器 E2E 重跑。

不得把本包中的源码提取结果当成运行态 `PASS`。本包使用的是以下证据口径：

| 标记 | 含义 |
| --- | --- |
| `SOURCE_EXTRACTED_RUNTIME_UNVERIFIED` | 从源码静态提取，当前交接任务未运行验证 |
| `PHASE24_ISOLATED_PG16_PASS` | Phase24 隔离 PG16 与虚构数据下的运行证据，不代表商业发布就绪 |
| `RESTART_PERSISTENCE_PASS` | 重启后关键事实仍可读，仅覆盖报告明确列出的实体 |
| `MOCK_ONLY` / `NOOP` / `INTERNAL_SIMULATION` | 模拟支付、模拟投递或空操作，不得显示为真实成功 |
| `BLOCKED` / `BLOCKED_MIGRATION_0043` / `BLOCKED_EXTERNAL` | 授权、Migration 或外部依赖未闭合，前端必须显示解除条件 |
| `UNVERIFIED` | 当前材料不足以判定，不得升级为 PASS |

唯一源码基线：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`。本包不授予修改该基线或启动下一阶段实施的权限。

## 2. 契约版本

```text
PACKAGE_ID:            GCOS-FRONTEND-HANDOFF-PACKAGE-001
API_CONTRACT_VERSION:  0.1.0-m1a1
OPENAPI_VERSION:       3.0.3
CONTRACT_SOURCE:       source-extracted
API_PREFIX:            /api/v1
```

`03_API_CONTRACT.json` 与 `03_API_CONTRACT.yaml` 由同一批源码证据生成。机器解析优先使用 JSON；两者若出现差异，必须回溯 `evidence/api_inventory_raw.json` 与源码，不得在前端自行调和。

## 3. 推荐阅读顺序

```text
README.md
  → 01_ARCHITECTURE.md
  → 02_ROUTE_AND_PAGE_MANIFEST.csv
  → 03_API_CONTRACT.json / .yaml
  → 04_DTO_AND_DATA_DICTIONARY.md
  → 05_BUSINESS_STATE_MACHINES.md
  → 06_AUTH_RBAC_MATRIX.md
  → 07_PERSISTENCE_AND_RUNTIME_MATRIX.md
  → 08_PAGE_API_MAPPING.csv
  → 09_BUSINESS_WORKFLOW_INTEGRATION.md
  → 10_FRONTEND_IMPLEMENTATION_RULES.md
  → 11_ERROR_AND_EXCEPTION_CATALOG.md
  → 12_FRONTEND_ACCEPTANCE_TEST_PLAN.md
  → generated-types/、examples/、schemas/、evidence/
  → 13_DELIVERY_SUMMARY.md
  → MANIFEST.sha256
```

网页版 AI 开始写页面前，至少必须先读完 `01`、`02`、`03`、`04`、`05`、`06`、`07`、`08`、`10`、`11`、`12` 和 `evidence/UNFINISHED_CAPABILITIES.md`。

## 4. 文件清单

### 4.1 核心文档

| 文件 | 用途 |
| --- | --- |
| `01_ARCHITECTURE.md` | 技术栈、目录、运行架构、API 基础路径、认证和数据边界 |
| `02_ROUTE_AND_PAGE_MANIFEST.csv` | 77 个页面的路由、工作空间、角色、用途、API、实现状态、源码定位 |
| `03_API_CONTRACT.json` | OpenAPI 3.0.3 机器可读契约：247 paths、276 operations、87 schemas |
| `03_API_CONTRACT.yaml` | 同一契约的 YAML 阅读版 |
| `04_DTO_AND_DATA_DICTIONARY.md` | DTO、字段、类型、敏感标记与数据字典说明 |
| `05_BUSINESS_STATE_MACHINES.md` | 账户、商户、商品、订单、支付、退款、履约、审批等状态机 |
| `06_AUTH_RBAC_MATRIX.md` | 商户/平台/Buyer 凭据、角色权限、Step-up 与租户边界 |
| `07_PERSISTENCE_AND_RUNTIME_MATRIX.md` | 模块持久化默认模式、隔离运行证据与前端可见约束 |
| `08_PAGE_API_MAPPING.csv` | 201 行页面—API 依赖、权限、状态与缺口 |
| `09_BUSINESS_WORKFLOW_INTEGRATION.md` | 21 条核心业务流程的接口调用顺序与 BLOCKED 条件 |
| `10_FRONTEND_IMPLEMENTATION_RULES.md` | 前端实现红线、表单、页面状态、数据与 W3 约束 |
| `11_ERROR_AND_EXCEPTION_CATALOG.md` | 响应信封、HTTP 映射、90 个去重错误码分类与 `request_id` 要求 |
| `12_FRONTEND_ACCEPTANCE_TEST_PLAN.md` | 静态、页面、API、RBAC、表单、流程、持久化、响应式、E2E 与安全验收计划 |
| `README.md` | 本总入口 |
| `13_DELIVERY_SUMMARY.md` | 目录、数量、校验值与未完成项汇总 |
| `MANIFEST.sha256` | 所有交付文件的 SHA-256 校验清单，不含清单自身 |

### 4.2 机器可读附件

| 目录/文件 | 用途 |
| --- | --- |
| `generated-types/dto-types.ts` | 85 个 TypeScript 接口，供前端类型参考；不得替代运行时 DTO 校验 |
| `examples/key-request-response.json` | 16 个关键请求/响应示例，token 已脱敏 |
| `schemas/ok-envelope.schema.json` | 成功响应信封 JSON Schema |
| `schemas/error-envelope.schema.json` | 失败响应信封 JSON Schema |
| `evidence/api_inventory_raw.json` | 43 个 Controller、276 个 operation 的原始提取证据 |
| `evidence/page_api_raw.json` | 页面 API 调用与 93 个 lib 函数原始提取证据 |
| `evidence/dto_classes_raw.json` | 132 个类及字段原始证据 |
| `evidence/sql_tables_raw.json` | 126 张 SQL 表结构原始证据 |
| `evidence/error_codes_raw.json` | shared 18 + API 81、去重 90 个错误码 |
| `evidence/DTO_FIELD_DICTIONARY.csv` | 1,911 行字段级字典 |
| `evidence/RBAC_PAGE_MATRIX.csv` | 77 行逐页 RBAC 映射 |
| `evidence/FRONTEND_PAGE_PRIORITY.csv` | 13 项前端开发优先级 |
| `evidence/UNFINISHED_CAPABILITIES.md` | 11 项未完成能力及解除条件 |

## 5. 前端实现强制规则

1. 正式运行时沿用 Next.js App Router + React 19 + TypeScript；不得引入 React 18/Vite 作为正式运行时。
2. 所有同源 API 走 `/api/v1/**`，保持 `credentials: include` 与 `cache: no-store`。
3. 浏览器只访问 Next.js；`next.config.mjs` 通过 `API_UPSTREAM` rewrite `/api/:path*`。隔离构建必须设置 `API_UPSTREAM=http://127.0.0.1:3102`。
4. 金额、手续费、佣金、结算金额只展示服务端返回值；前端不参与计算。
5. 权限只用于 UI 收敛；最终由后端 Guard、权限位和 RLS 执行。
6. 不得信任客户端传入的 `tenantId`、`buyerId` 或内部订单 ID。
7. 错误必须按 `11_ERROR_AND_EXCEPTION_CATALOG.md` 分类，并展示 `request_id`。
8. 页面必须有加载态、空态、错误态、权限不足态、成功反馈和响应式布局。
9. `Mock / Memory / NOOP / INTERNAL_SIMULATION / BLOCKED` 必须如实标注。
10. 空履约数组、空 ClamAV 结果、空风险评分不得显示为“已完成/安全/无风险”。
11. W3/W1/W2 必须复用唯一 Website/Page/Block/Renderer/Version/Release/Publish 内核。
12. 敏感 token、digest、身份资料不得进入 URL、localStorage、sessionStorage 或日志。

## 6. 当前未完成能力摘要

当前仍有 11 项未完成能力，完整表见 `evidence/UNFINISHED_CAPABILITIES.md`：

- 退款申请全链：422 `REFUND_AUTHORITATIVE_EVIDENCE_MISSING`，不得放宽冻结语义。
- Buyer Master ID 全链绑定：401，需要邮箱验证、显式 Claim 与账户绑定审计。
- 数字服务履约与 Migration 0043：`BLOCKED_MIGRATION_0043`。
- Migration 0028/0042/0043 未执行、未登记。
- ClamAV 实际扫描：`BLOCKED_EXTERNAL`。
- Ops Ticket / Dispute 完整状态机未 E2E。
- Risk/SLA 持久化未接入公开 API。
- W3 编辑器 D2 全矩阵未在 Phase24 重跑。
- 财务并发、解锁与锁定后写入限制未完整运行态验证。
- 真实 Provider、资金、身份、邮件未授权。

`COMMERCIAL_RELEASE: NOT_READY`。本包不是商业发布许可，也不是运行态验收报告。

## 7. 文件校验

使用本目录中的 `MANIFEST.sha256` 校验所有交付文件：

```bash
cd docs/frontend-handoff
sha256sum -c MANIFEST.sha256
```

Windows PowerShell 可使用：

```powershell
Get-FileHash -Algorithm SHA256 <文件路径>
```

清单不含自身。若任何文件哈希不匹配，停止开发并重新取得交接包，不得在本地“修正”契约后继续。

## 8. 停止条件

出现以下任一情况，网页版 AI 必须停止并向创始人/本地 AI 回报，不得自行绕过：

- 契约中不存在所需 API 或字段。
- 后端返回未列入错误目录的新错误码。
- 页面需要 `tenantId`、`buyerId`、内部订单 ID 来作出授权决定。
- 流程依赖 Migration 0028/0042/0043 Up/Down、真实 Provider、真实资金、真实身份或生产邮件。
- 需要把 `Mock / Memory / NOOP / INTERNAL_SIMULATION / BLOCKED` 包装成真实成功。
- OpenAPI JSON 与 YAML 冲突且无法由源码证据判定。
- `MANIFEST.sha256` 校验失败。

完成后按 `12_FRONTEND_ACCEPTANCE_TEST_PLAN.md` 验收；没有运行证据不得标记 `PASS`。
