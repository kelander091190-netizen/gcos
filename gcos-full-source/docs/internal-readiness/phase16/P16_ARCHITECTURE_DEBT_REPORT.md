# Phase 16 架构一致性与技术债独立审计报告

任务：`GCOS-PHASE16-ARCH-DEBT-INDEPENDENT-AUDIT`  
性质：**只读审计**。未修改源码、配置、数据库、迁移控制表或任何历史报告。  
方法：源码静态核查 + 文件哈希复算 + Phase 15 证据交叉比对。所有结论均附路径与行号；无法由证据支持的项目明确标为缺口。  
硬边界：**`COMMERCIAL_RELEASE: NOT_READY`**（`docs/internal-readiness/phase15/PHASE15_GAP_REGISTER.md:22`）。

## 0. 结论摘要

| 项目 | 独立结论 |
| --- | --- |
| 前后端边界 | **基本一致**：浏览器业务请求走同源 `/api/v1`，由 Next.js rewrite 到 NestJS；Web 无 DB 依赖。存在 1 处未使用的直连客户端死代码风险。 |
| 第二套建站引擎 | **未发现**。Website/Page/Block/Version/Release/Publish 的唯一写入与公开读取链路集中在 `website` 模块；模板注册表是目录而非引擎。 |
| 重复实现/模块耦合 | **存在可控技术债**：前后端 block schema 镜像、发布前检查镜像、分页 helper 重复；均有静态测试或后端复核，但需防漂移。 |
| migration 与控制表 | **重大治理缺口**：文件账本 43 个 Up SQL，V2 控制账本仅登记 24 个；19 个缺登记，其中 15 个属 `FILE_ONLY_CONTROL_ABSENT`。 |
| 证据一致性 | Phase 15 报告部分计数与证据快照不一致，需按时间点与来源分别解释，不得当作已闭合。 |

## 1. 前后端边界核实

### 1.1 Rewrite 与调用路径

- `apps/web/next.config.mjs:7-12` 明确声明浏览器只访问 Next.js，`/api/:path*` rewrite 到 `${API_UPSTREAM}/api/:path*`（默认 `http://localhost:3001`，`apps/web/next.config.mjs:2`），并注释“无业务逻辑、无 DB 访问”。
- 浏览器侧业务 API 客户端均使用同源相对路径，例如：
  - `apps/web/src/lib/website-api.ts:9-16`（`/api/v1...`）
  - `apps/web/src/lib/auth-api.ts:37`
  - `apps/web/src/lib/order-api.ts:19`
  - `apps/web/src/lib/platform-api.ts:28`
  - `apps/web/src/lib/buyer-cart-api.ts:147`
  - `apps/web/src/lib/buyer-checkout-api.ts:137`
  - `apps/web/src/lib/buyer-order-api.ts:63`
  - `apps/web/src/lib/ops-api.ts:73`
  - `apps/web/src/lib/reconciliation-api.ts:45`
  - `apps/web/src/lib/settlement-api.ts:19`
  - `apps/web/src/lib/public-website-api.ts:53`
- 服务端公开站点读取也调用同一个 NestJS public read endpoint，而非直接查库：`apps/web/src/lib/public-website-server.ts:13-25`；失败时 fail-closed 返回 null（`apps/web/src/lib/public-website-server.ts:31-35`）。

### 1.2 Web 无直接 DB 访问

- `apps/web/package.json:13-19` 依赖仅含 `@gcos/contracts`、`@gcos/shared`、`next`、`react`、`react-dom`，无 `pg`/Prisma/Supabase 等 DB 客户端。
- 对 `apps/web/src` 全量 grep 未发现 `DATABASE_URL`、PG client、ORM 或直接 SQL；仅出现对后端返回模式字段的类型声明 `apps/web/src/lib/reporting-api.ts:122,131-133`（`'memory' | 'postgres'`），不构成 DB 访问。
- 租户隔离由服务端会话推导，Web 不发送 `tenant_id`：`apps/web/src/lib/website-api.ts:1-5`。

### 1.3 边界风险（未使用但存在）

- `apps/web/src/lib/api-client.ts:4-7` 注释要求只调 NestJS，但 `apps/web/src/lib/api-client.ts:9,12` 使用 `env.apiBaseUrl` 拼接绝对地址；`apps/web/src/env.ts:4` 默认值为 `http://localhost:3001/api/v1`。若将来被业务代码启用，会绕过 `/api/*` 同源 rewrite 与 httpOnly cookie 边界。
- 当前仓库中 `apiClient` 仅见于自身测试 `apps/web/src/lib/api-client.test.ts:12` 与导出 `apps/web/src/lib/api-client.ts:31`，未发现生产调用。判定为**死代码风险**，不是已发生越界。

## 2. 重复实现与模块耦合

### 2.1 前后端 Block Registry 镜像

- 后端权威注册表：`apps/api/src/website/block-registry.ts:90-95`，注释说明前端在 `apps/web/src/lib/website-blocks.ts` 做静态镜像，并由静态测试保持对齐（`apps/api/src/website/block-registry.ts:90-95`）。
- 前端镜像：`apps/web/src/lib/website-blocks.ts:439-443,510-542,542-812`；`BLOCK_SCHEMAS` 由 16 个 legacy + 38 个 W3 schema 组成。
- 独立复算结果：后端 `schema(...)` 54 类、前端 `BLOCK_SCHEMAS` 54 类，集合完全一致；静态测试 `apps/web/src/components/website-editor/w3-renderer-coverage.test.ts:16-28` 校验注册类型有 case，但不校验字段级镜像一致性。
- 判定：**单一权威 + 手工镜像**，当前一致，但存在字段、默认值、requiredBindings 漂移风险。

### 2.2 发布前检查镜像

- 前端基于真实商品/文件列表做 UX 预检：`apps/web/src/components/website-editor/website-editor.tsx:194-236`，并明确注释“backend re-checks”（`apps/web/src/components/website-editor/website-editor.tsx:194`）。
- 后端在 publish 事务中重新校验 blocks、商品与文件引用：`apps/api/src/website/website.service.ts:947-957,967-1005`。
- 判定：权限与安全边界正确，但校验规则存在两份实现；若前端规则放宽不会直接造成越权，但会误导用户。

### 2.3 分页 helper 重复

- API：`apps/api/src/order/order.service.ts:64-74`，默认 20、上限 100（`apps/api/src/order/order.service.ts:35-36`）。
- Web：`apps/web/src/lib/order-filters.ts:156-168`，默认 20、上限 100。
- 当前数值一致，但是同名同语义的跨端重复，属低影响漂移债。

### 2.4 未发现重复写入引擎

- 对 `apps/api/src` 全量扫描，`website_version` / `website_release` / `website_publish` / `website.status` 的写入只出现在 `apps/api/src/website/website.service.ts:1013,1033,1050,1057,1080,1087,1130,1137`。
- `apps/api/src/website/website.module.ts:13-16` 仅注册 `WebsiteController`、`PublicWebsiteController` 与 `WebsiteService`、`PublicWebsiteService`、`TemplateService` 三个 provider。
- 判定：**无第二套 API 写入链**。

## 3. W1/W2/W3 内核一致性

### 3.1 单一数据模型

`infrastructure/db/0011_website_builder.sql` 定义同一套模型：

- `website`：`infrastructure/db/0011_website_builder.sql:33-57`
- `website_page.draft_blocks`：`infrastructure/db/0011_website_builder.sql:72-100`
- `website_version`（不可变 page 快照）：`infrastructure/db/0011_website_builder.sql:145-179`
- `website_release`（不可变网站级 release）：`infrastructure/db/0011_website_builder.sql:182-215`
- `website_publish`：`infrastructure/db/0011_website_builder.sql:218-247`
- `public_website_index` + 同步 trigger：`infrastructure/db/0011_website_builder.sql:250-293`

W2/W3 未新建第二套 page/version/release 表。

### 3.2 单一 Publish / Public Read 链路

- Publish 在一个事务中串行化 publish row、验证所有页面 draft、生成 version、生成 release、切换 current/previous 指针并同步公开索引：`apps/api/src/website/website.service.ts:907-1068`。
- 公开读取只从 `public_website_index` 找 current release，再读 immutable `website_release` 与 `website_version`，明确“never draft state”：`apps/api/src/website/public-website.service.ts:109-162,188-199`。
- 回滚只支持上一版本，UI 明示限制：`apps/web/src/components/website-editor/version-history-dialog.tsx:3-7,59-76`；API 对应 `apps/api/src/website/website.service.ts:1101-1140`。

### 3.3 模板注册表不是第二引擎

- `infrastructure/db/0039_phase13_w3_template_registry.sql:4,19-36,41-71` 建立 append-only `website_template`，且注释明确 `website_release` 不引用它。
- `apps/api/src/website/template.service.ts:17-24,111-134,170-217` 保存时复用 `WebsiteService.exportTemplate()` + `validateTemplate()`，导入时校验 hash 后复用既有 draft import 链，不触碰 publish/release/public。
- 判定：符合“一个内核”约束。

### 3.4 单一 Renderer

- 编辑器、预览、公开页面共享 `BlockRenderer` / `BlockNodeRenderer`：`apps/web/src/components/website-editor/preview-consistency.test.ts:15-23`；公开页实际 import 见 `apps/web/src/app/w/[slug]/public-website-view.tsx:11-14,85-90`。
- 发现 1 处 dead branch：renderer 有 `case 'product_card_w3'`（`apps/web/src/components/website-editor/block-renderer.tsx:452`），但该类型不在前后端注册表中；不构成第二引擎，但说明存在未清理的历史分叉。

## 4. Migration 文件与 V2 控制表一致性（只读）

### 4.1 独立复算

- `infrastructure/db/` 下 Up SQL（排除 control/security acceptance）共 **43** 个；`docs/MIGRATION_EXECUTION_LEDGER_V2.md:9-56` 登记 **24** 个 Up + **24** 个 Down，共 48 行，唯一 migration 24 个。
- 对 48 行逐条复算 SHA-256：**0 处不匹配**。控制 SQL 自身也声明权威范围为 0001–0022（`infrastructure/db/postgres_migration_ledger_control_v2.sql:15,28`）。
- 文件存在但 V2 ledger 无登记的 Up 文件共 **19** 个：0023–0026、0027–0041。
- Phase 15 差异矩阵分类：`docs/internal-readiness/phase15/runtime/P15_V2_DIFF_MATRIX.evidence.json` 中 summary 为 `REGISTERED_AND_APPLIED:24`、`APPLIED_CURRENT_BASELINE_MISSING:4`、`FILE_ONLY_CONTROL_ABSENT:15`；与 `docs/internal-readiness/phase15/PHASE15_V2_MIGRATION_CONTROL_RECONCILIATION_REPORT.md:25-31` 一致。

### 4.2 `FILE_ONLY_CONTROL_ABSENT` 清单（15 项）

0027 mock_order_binding、0028 identity_persistence、0029 buyer_order_list、0030 auth_onboarding_security、0031 ops_outbox_persistence、0032 phase7_ops_lifecycle_persistence、0033 phase9_legal_hold_permission、0034 phase9_mfa_recovery_request、0035 ops_idempotency、0036 provider_foundation、0037 merchant_rbac_settlement、0038 reporting_governance、0039 w3_template_registry、0040 ops_mutation_idempotency、0041 mfa_recovery_tenant_isolation。  
证据：`docs/internal-readiness/phase15/PHASE15_V2_MIGRATION_CONTROL_RECONCILIATION_REPORT.md:29-31`、`docs/internal-readiness/phase15/runtime/P15_V2_DIFF_MATRIX.evidence.json`。  
另有 4 项 `APPLIED_CURRENT_BASELINE_MISSING`：0023–0026（同报告 `:28`）。

### 4.3 证据口径不一致（必须保留为 Gap）

- Phase 15 报告称 V2 registry 56 行 / applied 50 行（`docs/internal-readiness/phase15/PHASE15_V2_MIGRATION_CONTROL_RECONCILIATION_REPORT.md:18-21`），最终 gate 日志也记录 `registry56 ... applied50`（`docs/internal-readiness/phase15/runtime/P15_GATE_FINAL.log` 的 `pg16_readonly` 段）；但差异矩阵证据快照记录 `v2_registry_count:28`、`v2_applied_history_count:28`。
- 报告称“完整账本含 Up/Down 共 52 项并已 PASS”（`docs/internal-readiness/phase15/PHASE15_V2_MIGRATION_CONTROL_RECONCILIATION_REPORT.md:17`），当前 markdown ledger 实际 48 行、控制 SQL 实际 48 个文件引用；gate 日志摘要为 52，但当前文件系统有 43 Up + 43 Down = 86 个 migration 文件。
- 判定：分类结论可用，计数口径不可混用。**本次审计未写控制表、未执行 migration、未改 ledger**。

## 5. 技术债清单（按影响排序）

| # | 严重度 | 技术债 | 证据 | 影响 |
| --- | --- | --- | --- | --- |
| 1 | 高 | V2 控制表未覆盖 19 个 Up migration，其中 15 项 `FILE_ONLY_CONTROL_ABSENT`、4 项 current/baseline 缺失 | `docs/MIGRATION_EXECUTION_LEDGER_V2.md:9-56`；`docs/internal-readiness/phase15/PHASE15_V2_MIGRATION_CONTROL_RECONCILIATION_REPORT.md:25-31` | 无法以控制表证明 runtime schema 可回滚、可审计；商业发布治理缺口 |
| 2 | 高 | 控制表计数证据口径互相矛盾（28 vs 56/50；48 vs 52；文件系统 86） | `docs/internal-readiness/phase15/runtime/P15_V2_DIFF_MATRIX.evidence.json`；`docs/internal-readiness/phase15/runtime/P15_GATE_FINAL.log`；`infrastructure/db/postgres_migration_ledger_control_v2.sql:15,28` | 自动化 gate 可能给出虚假一致性 |
| 3 | 中 | 前端 Block Schema 手工镜像后端 54 类，仅静态测试保证 case 存在，不保证字段级一致 | `apps/api/src/website/block-registry.ts:90-95`；`apps/web/src/lib/website-blocks.ts:439-443`；`apps/web/src/components/website-editor/w3-renderer-coverage.test.ts:16-28` | 新增/改字段时编辑表单与后端校验漂移 |
| 4 | 中 | 未使用的 `ApiClient` 默认直连 `localhost:3001`，与“只走 rewrite”的边界约束冲突 | `apps/web/src/lib/api-client.ts:4-12`；`apps/web/src/env.ts:4`；`apps/web/src/lib/api-client.test.ts:12` | 未来误用可绕过同源 cookie 边界 |
| 5 | 中 | 发布前检查在前端与后端各实现一份 | `apps/web/src/components/website-editor/website-editor.tsx:194-236`；`apps/api/src/website/website.service.ts:947-1005` | UX 提示与实际发布结果可能不一致 |
| 6 | 低 | 分页 normalize helper 跨端重复，当前数值一致 | `apps/api/src/order/order.service.ts:35-36,64-74`；`apps/web/src/lib/order-filters.ts:156-168` | 规则变更时双端漂移 |
| 7 | 低 | renderer 存在未注册 dead case `product_card_w3` | `apps/web/src/components/website-editor/block-renderer.tsx:452`；对照 `apps/api/src/website/block-registry.ts:95-520` | 历史分叉残留，误导覆盖率判断 |
| 8 | 中 | W3 产品交互与可访问性缺口（多选/组合/自由定位、响应式 token 未渲染、tab-order 未审计） | 详见 `docs/internal-readiness/phase16/P16_W3_PRODUCT_VISUAL_AUDIT.md` | 产品完整度未达“产品级”，不得宣称 PASS |

## 6. 最终判定

```text
FRONT_BACK_BOUNDARY: PASS_WITH_RISK (unused direct-base client)
SINGLE_ENGINE_INVARIANT: PASS
MIGRATION_CONTROL_RECONCILIATION: FAIL_WITH_GAPS
CONTROL_TABLE_WRITES_BY_THIS_AUDIT: NOT_PERFORMED
ARCHITECTURE_DEBT: PRESENT
COMMERCIAL_RELEASE: NOT_READY
```
