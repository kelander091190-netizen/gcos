# ARCHITECTURE EVIDENCE — GCOS-UNIFIED-INTERNAL-CAPABILITY-CLOSURE-001

- 负责人：w3-lead（Architecture / W3 Product Architect）
- 阶段：第一阶段 · 只读源码实证与差距分类
- 性质：**架构级实证（READ_ONLY）**。本文件是六组 EVIDENCE 中的 `ARCHITECTURE_EVIDENCE.md`；只做源码路径 + 行号级取证、模块边界与调用关系判定、A/B/C 架构依据归类。
- 权威工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
- 输入：`PARTIAL_56_CLASSIFICATION.md`、`UNIFIED_136_BASELINE.md`、`IMPLEMENTED_NOT_VERIFIED_8_ACCEPTANCE.md`、`docs/internal-readiness/phase36-37/PHASE37_PRODUCT_ACCEPTANCE_MATRIX.md`

## 0. 边界声明（先于内容）

- 本轮**只读**：未修改任何业务源码 / Migration / DB / 配置；未执行 Migration；未连生产；未操作真实 Provider / 资金 / KYC / 生产邮件。唯一写入是本文件（独占交付物）。
- 分类口径：**A**=源码/领域实现存在，缺产品级 E2E/浏览器/负向证据；**B**=冻结边界内可用内部代码/API/DB/前端补齐的纯内部缺口；**C**=受真实 Provider/资金/法律/授权/生产操作阻断，不可内部闭合。
- SKIP 不计 PASS；Mock / Sandbox / InMemory / INTERNAL_SIMULATION / 内部模拟一律不算真实商业能力。
- **`COMMERCIAL_RELEASE = NOT_READY` 不变。**
- 注意：本文件为**架构证据**，不替代 qa-lead 的产品级 E2E（8 项 `IMPLEMENTED_NOT_VERIFIED` 的最终 PASS 仍以 qa-lead 独立实测为准），也不替代 backend/db/frontend/security 各自领域的行号级 EVIDENCE。凡跨领域结论均标注"需 X 组确认"。

---

## 1. 冻结边界架构验证（只声明，不修改）

### 1.1 冻结三文件 SHA-256（本轮实测，MATCH）

| 文件 | 基线哈希（EVIDENCE_INDEX §3） | 本轮 sha256sum 实测 | 结论 |
|---|---|---|---|
| `apps/api/src/auth/session.guard.ts` | `ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de` | 同值 | MATCH |
| `apps/api/src/platform/platform.guard.ts` | `1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81` | 同值 | MATCH |
| `packages/contracts/src/payment-state-machine.ts` | `b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9` | 同值 | MATCH |

命令：`sha256sum apps/api/src/auth/session.guard.ts apps/api/src/platform/platform.guard.ts packages/contracts/src/payment-state-machine.ts`（工作区根执行）。三项逐字节等于基线，**本轮未触碰**。

### 1.2 职责边界与架构性不可变项

| 冻结项 | 架构职责 | 边界含义（实现阶段不得越界） |
|---|---|---|
| `session.guard.ts` | 会话/租户上下文注入，服务端派生 tenantId/userId | 不得新增"客户端传 tenantId"绕过通道；ONB/TEN/AN 所有读写入口必须经此派生 |
| `platform.guard.ts`（`@RequirePlatform`） | 平台级权限闸门 | 平台审核/告警/报表写入口只能加判定，不得削弱既有权限位 |
| `payment-state-machine.ts` | 支付状态唯一权威 reducer | `result.fact.to` 是唯一状态出口（`payment-state-machine.ts:102, 499`；`stateOf()` 与之恒等，测试 T21 `payment-state-machine.test.ts:293-299`）。不得新增第二成功路径 |
| `payment.ts` / `webhook.ts` / `amount.ts` | 支付 intent / 验签 / 金额精度 | 金额 BigInt 精度与 intent 白名单冻结；PAY-008/FEE-006 只做状态投影 |
| 0006/0013/0014/finalize 签名、intent 白名单、退款语义 | 迁移与支付契约 | 不新增迁移改这些签名；退款语义不得自行扩张 |
| `fact.to` 唯一履约出口 | 结算/履约只在此出口发生 | `apps/api/src/payment-intake/phase36-async-closure.test.ts:92-93` 实测"仅 fact.to=succeeded 且 CANDIDATE 时结算恰好一次，迟到/重复不二次履约"；`payment-query.controller`/`buyer-fulfillment.*` 只查询投影不触发履约 |
| 默认 InMemory 持久化 | 未授权不得切 PG | `fulfillment-persistence-mode.ts` 等模式门受书面授权约束 |
| 0052/0053/0054/0055 迁移 | 不得擅自注册权威账本 | 财务 DONE 项依赖既有冻结账本语义 |

---

## 2. W3 / W2 共用建站引擎架构（含 STORE-006/007）

### 2.1 单一引擎实证（W3 与 W2 共用一套 Registry + Renderer）

| 层 | 真实源码路径:行号 | 证据与边界 |
|---|---|---|
| 前端权威 block schema | `apps/web/src/lib/w3/registry.ts:89`（`BLOCK_SCHEMAS`）、`:1011`（`BLOCK_TYPES`）、`:1093-1095`（MAX_BLOCKS=100/MAX_DEPTH=4） | `type:` 条目计数 = **54**；`BLOCK_SCHEMA_VERSION=3`（`:26`） |
| 服务端权威 block schema | `apps/api/src/website/block-registry.ts:126`（`BLOCK_SCHEMAS`） | `schema('type',…)` 形式；文件头注释 `:125-130` 明示"frontend keeps a generated local copy at `apps/web/src/lib/w3/registry.ts`（extracted from this server file by script）；validation authority stays here"——单一权威 + 单一派生，非双引擎 |
| 唯一渲染器 | `apps/web/src/lib/w3/render.tsx:1662`（`SiteRenderer`）、`:1680`（`data-w3-mode={ctx.mode}`）、`:102`（`RenderContext.mode: 'edit'\|'preview'\|'public'`）、`:33`（`RENDERED_BLOCK_TYPES`） | 编辑器画布、预览、公开站三者共用同一 `SiteRenderer`，以 `mode` 区分，不存在第二套渲染树 |
| registry↔renderer 一致性门禁 | `apps/web/src/lib/w3/__tests__/phase27-productization.test.ts:25-30` | `expect(BLOCK_SCHEMAS).toHaveLength(54)` + `RENDERED_BLOCK_TYPES` 无缺失，程序化保证"registry 有、渲染器缺"不成立 |
| 公开站渲染 | `apps/web/src/components/w3/PublicSite.tsx:9,74,148`（`SiteRenderer blocks=… ctx=…`） | 注释明确"与编辑器画布、预览共用同一个 SiteRenderer" |
| 响应式壳 | `apps/web/src/components/w3/PublicSiteResponsive.tsx:12-47` | 只把视口宽度→`Device`，再交唯一 `SiteRenderer`；"不复制渲染逻辑，也不引入第二套公开站页面" |
| W3 公开站路由 | `apps/web/src/app/(buyer)/w/[slug]/page.tsx:17-42` | 只渲染 `api.getPublicWebsite(slug)` 的公开投影（不含 draft/内部 ID）；非 demo slug 接口不可达直接报错不用内容顶替 |
| 编辑器路由 | `apps/web/src/app/dashboard/website/editor/[pageId]/page.tsx:14` | `<EditorApp pageIdFromRoute={…}>`，非 `local-demo` 走真实 pageId；无第二套 builder |
| 后端公开投影 | `apps/api/src/website/public-website.service.ts:24-26,117-123,153-202` | 只读 current release 快照 + fail-closed；"Draft blocks are never queried"；双重校验 tenant/release 归属 |

**结论**：W3 建站引擎为**单一引擎**（一个前端 registry + 一个服务端权威 registry + 一个 `SiteRenderer` + 一条保存链 + 一个 `draft_blocks` page schema），W2 通过 `website.service.ts:687-705`（"W2 templates"段：从现有 tenant-scoped client 组装 template view / `theme`/`pageOrder`）从 W3 派生，符合"W2 由 W3 模板体系派生"约束。STORE-004/005 的引擎基础为 DONE（基线已验证），本文件不重复判 DONE。

### 2.2 STORE-006 SEO 与搜索 — PARTIAL / 分类 B?（架构实证）

- **架构模块与路径**：站点设置 `apps/api/src/website/site-settings.ts:24-37`（`SiteSettings` 含 `seoTitle/ogImage/favicon/socialLinks/themePreset/pageOrder`）、`:40-47`（`EMPTY_SITE_SETTINGS`）、`:125`（`validateSiteSettings`）；路由 `apps/api/src/website/website.controller.ts:270,280`（`GET/PATCH :websiteId/settings`）；前端适配 `apps/web/src/lib/w3/api.ts:391-422`（`getSiteSettings`/`patchSiteSettings` 解析 seoTitle/ogImage/favicon/themePreset）；端点登记 `apps/web/src/lib/api-endpoints.ts:355-356,370`。
- **模块边界与调用关系**：SEO 元数据以 site settings 行存储（与 theme tokens 行分离，`website.service.ts:392-418`），经 `GET /website/:id/settings` 投影给前端；**公开站 `/w/[slug]` 只消费 release 快照中的 settings**（`public-website.service.ts:168` `parseReleaseSnapshot`），不读 draft settings。
- **实际缺口（关键负面证据）**：全工作区（排除 node_modules/.next/.git）`find -iname '*sitemap*'` / `iname '*robots*'` **0 命中**；`grep -rl sitemap|robots apps/web/src apps/api/src` **0 命中**。即**不存在 sitemap.ts / robots.ts 路由处理器，也无 sitemap/robots XML 生成**。SEO 仅停留在 title/og/favicon 元数据层，搜索可见性（sitemap/robots）在工程上未实现。
- **分类依据（B）**：纯内部缺口，可在冻结边界内新增 `apps/web/src/app/sitemap.ts`、`robots.ts`（Next.js 标准 route handler，消费公开站索引），不涉及 Provider/资金/授权。
- **可内部闭合方案 / 验收条件**：新增 sitemap/robots handler，从 `public_website_index` 生成已发布站点 URL 集；验收=`GET /sitemap.xml` 与 `/robots.txt` HTTP 200、含已发布 slug、不含 draft/未发布 slug、无跨租户泄漏；须 qa-lead 产品级实测，未实测前不标 A。

### 2.3 STORE-007 品牌主题 — PARTIAL / 分类 A（架构实证，待 E2E）

- **架构模块与路径**：`apps/api/src/website/site-settings.ts:18-37,51`（`SocialLink`、`THEME_PRESET_OPTIONS`）、`:14-16`（`SITE_SETTINGS_THEME_NAME`/`SITE_THEME_NAME`）；`website.controller.ts:264`（`GET theme-presets`）、`:270,280`（settings get/patch）；`website.service.ts:399-418,438-459`（`readThemeTokens` / theme 行 upsert）；前端 `apps/web/src/lib/w3/api.ts:412,422`（`themePreset` 解析）、`api-endpoints.ts:370`（`website_theme_presets_get`）。
- **模块边界与调用关系**：品牌主题 = theme tokens + themePreset + favicon/og，写入 `website_theme` 行（name 分隔），读取随 release 快照投影到公开站。与 SEO 共用 settings 端点但存储分离。
- **实际缺口**：源码与 API 齐备；基线标"主要缺验证证据"，QA 08 §5 归"无测试证据"。架构层未见缺口。
- **分类依据（A）**：功能完整，缺产品级浏览器/E2E（选预设→持久化→公开站一致）。
- **可内部闭合方案 / 验收条件**：qa-lead 跑"品牌主题预设切换→草稿保存→发布→公开站复现"E2E；未实测前维持 A（不升 DONE）。

> W3 sitemap/robots **架构证据结论**：两者均不存在（0 命中），STORE-006 不可因"SEO 元数据存在"而判 A/DONE，须新增内部实现（B）；STORE-007 主题架构完整，属 A 待 E2E。

---

## 3. SAT（订阅/用量/退款/履约）领域边界与 fact.to 唯一出口

| 领域 | 源码路径:行号 | 边界与调用关系 | 缺口 / 分类 |
|---|---|---|---|
| 订阅状态机 | `apps/api/src/unified/subscription.ts:21-28`（`SUBSCRIPTION_STATES`，8 态）、`:178 transitionSubscription`、`:258 applyRenewal`、`:329 evaluateEntitlement`、`:376 previewPlanChange`、`:432 applyPlanChange` | `.controller.ts:32 @Controller('merchant/subscription')` + 9 路由（`:37 Get/53 Post/72 transitions/91 renewals/111 plan-change/130 entitlement/148 plan-preview/163 events`）。纯领域层，无资金接线 | SUB-001~004：源码已实证（推翻旧"未实现"），缺口=产品级 E2E + 真实资金接线。资金属 C/授权，内部状态机属 A/B。见 §6 SUB 段 |
| 用量计量 | `apps/api/src/unified/usage-metering.ts:69 createUsageMeteringService`、`:102-119 quota()`（`OK/WARNING/EXCEEDED`，阈值 0.8） | `usage.controller.ts`/`usage.repository.ts`/`usage.service.ts` 存在；流程 usage event→PG 幂等写入→unpriced statement | USAGE-001~003：A（源码存在，缺 E2E；真实计费属 C） |
| 费用模拟 | `apps/api/src/unified/fee-simulation.ts:48 simulateFee` | 保留 `simulateFee` 行为，纯模拟不改冻结金额语义 | FEE-007：A（缺产品级"模拟→审计留痕"E2E） |
| 退款/冲回 | `apps/api/src/merchant/merchant-operations.service.ts:64-133`（listRefunds/requestRefund/getRefund）、`refund-buyer.controller.ts` | 内部退款申请/状态投影可闭合；**真实资金冲回受 Provider 阻断** | FEE-006/PAY-008/ORD-009：C（外部资金），内部投影 B |
| 支付状态出口 | `packages/contracts/src/payment-state-machine.ts:102,139,499`；消费 `apps/api/src/payment-intake/payment-intake.service.ts:124,308`、`payment-query.service.ts:7` | `fact.to` 唯一出口；`succeeded`+CANDIDATE 才结算一次；查询侧只读投影 | 冻结，不得新增第二出口（ORD-007 自动完成须走此出口） |
| 履约 | `apps/api/src/fulfillment/fulfillment.service.ts`/`.state-machine.ts`/`.repository.ts`、`buyer/buyer-fulfillment.service.ts` | 履约阶段/数字交付领域实现存在；完整里程碑 P0.5 降级 | ORD-005/ORD-006：ORD-005=B?→待实证（运行态未验证），ORD-006=DONE（基线） |

**架构结论**：订阅/用量为**纯内部领域层**（无资金接线），可在冻结边界内闭合到 A（补 E2E）；退款/冲回的**真实资金语义属 C**，内部仅状态投影；所有履约必须收敛到 `fact.to` 单一出口，不得新增第二成功/履约路径。

---

## 4. C 类（外部/授权阻断）架构性原因

| 类别 | 代表 ID | 架构性根因（为何不可内部闭合） |
|---|---|---|
| 真实 Provider 能力 | ADM-004、PAY-006、PAY-009、ONB-003、FILE-003、NOT-001 | 需要 Provider 合同 / Sandbox signing secret / 真实 ClamAV Worker / 真实邮件短信渠道。内部 adapter 是 Mock/InMemory/Noop（`ops/adapters/noop-notification.sink.ts`），不构成真实商业能力 |
| 真实资金/计费 | FEE-006、PAY-008、USAGE-003（真实计价部分） | 内部只能做状态投影与 unpriced statement；资金冲回/计价需 Provider+授权，且受冻结金额语义约束 |
| 法律/税务/corridor/国家准入 | GEO-001/003/004/005、ADM-004 | `countryPolicy/geoPolicy/taxPolicy` 全库 0 命中或仅静态文案；结论依赖法律税务决策，非工程可判定 |
| 创始人授权 | CAT-006/007/008、CMS-001/002/003、GEO-002、PAY-013、STORE-003 | PRD 0.3 对 P1→P0.5 降级 / DEC-006"MVP 不做优惠券" / 自定义域名 DNS 与证书 / 真实 Provider 上线均需创始人书面授权；不得以 Maslow/服务/后台任务通知替代授权，不得改 PRD 原状态 |
| 灾备连续性 | OPS-005 | 唯一 NOT_IMPLEMENTED，需专项方案与真实演练，非纯代码补齐 |

架构含义：上述项即使写出全部内部代码也无法把状态从 PARTIAL/BLOCKED 提升为商业可用；实施阶段必须维持 C 标注，不得用内部模拟顶替验收。

---

## 5. 架构级跨模块依赖与文件冲突风险（7 交叉域）

> 说明：以下"共享文件/写冲突"是架构层判定，具体行号级落地以 backend/db/frontend/security EVIDENCE 为准；本文件给出**冲突面与必须冻结项**。

| 交叉域 | 涉及源码（架构面） | 共享文件 / 写冲突风险 | 租户/权限风险 | 必须冻结 |
|---|---|---|---|---|
| 订阅/用量/费用统一数据模型（backend↔db↔frontend） | `unified/subscription.*`、`usage-*`、`fee-simulation.ts`；前端 `dashboard/settings/subscription/page.tsx` | 三者共用 tenant-scoped client 与 entitlement 判定；若各自建状态投影易出现 SUB entitlement 与 USAGE quota 口径不一致 | entitlement/quota 必须服务端派生 tenantId（session.guard）；前端 `INTERNAL_SIMULATION/NOT_LIVE` 不得当真实 | 冻结金额语义、amount.ts、不接真实计费 |
| 财务审批/期间锁定/对账差异（backend↔db↔frontend） | `financial-ledger/*`、`platform/(console)/ledger|reconciliation` 页面 | 审批写入与 `platformOverview` 的 DEFINER(0040) 聚合（`reporting.service.ts:262-354`）共用账本；期间锁定若与不可变事件账本冲突将破坏 FIN-001/002 | 跨租户聚合必须走权限门 DEFINER，不得直查原始行 | 0006/0013/0014/finalize 签名、权威账本注册 |
| 通知队列/偏好/退订（backend↔db↔frontend） | `unified/notification-preferences.ts:1-60`、`ops/ops.notification.ts`、`ops/adapters/postgres-outbox-writer.ts`、`dashboard/notifications` | 偏好（`canNotify`/`applyUnsubscribe`）与 outbox 写入共用 notification 决策；内存 outbox 重启丢失，切 PG 需授权 | SECURITY 类通知不可退订（`:38` `category==='SECURITY' && channel!=='INTERNAL'` 拒绝）；退订状态租户隔离 | 默认 InMemory→PG 需书面授权；真实渠道属 C |
| 团队邀请/角色分配（frontend↔backend↔security） | `auth/merchant-permissions.ts`、`merchant-role.guard.ts`、`dashboard/settings/team`、`platform/(console)/roles|users` | 平台角色与商户细粒度 RBAC 两套模型并存，易出现邀请 granting 超出 platform.guard 权限位 | 必须经 platform.guard/@RequirePlatform；不得让邀请绕过 tenant 边界 | `platform.guard.ts` 冻结；RBAC 位不得削弱 |
| 文件授权/数字交付（frontend↔backend↔security） | `files/file.controller.ts`、`public-website.service.ts:76-102`（Collect fileIds）、`dashboard/files`、`/files` 下载链 | 公开站从 release 快照 Collect 的 fileId 下载授权与订单履约交付共用文件模块；深层授权校验分散 | 下载授权须校验 tenant+订单归属；ClamAV 扫描属外部 C | 不得把内部隔离当真实恶意软件扫描 |
| 运营看板/事故/SLA（frontend↔backend↔db） | `unified/incident.*`、`incident.controller.ts:37-87`、`platform/(console)/incidents|system|ops/tasks` | 事故写入门 `incident-write-gate` 与看板读面共用；ops/tasks 页面部分 NOT WIRED | ready 探针假阳性（OPS-001/002）会误导运营判断 | 事故不得绕过冻结 guard |
| RLS 双 GUC 与跨租户负向（db↔security↔qa） | `withTenant`/`withAuthenticatedTenant`（`reporting.service.ts:175`）、session.guard | 所有 PARTIAL 读写入口必须带 tenant GUC；遗漏即跨租户 | `withTenant` 由服务端派生 tenantId | `session.guard.ts` 冻结；不得客户端传 tenantId |

---

## 6. 56 项 PARTIAL 架构级实证（逐项）

> 统一字段：**路径:行号**（架构模块）/ **边界关系** / **缺口** / **分类依据** / **内部闭合与验收**。领域细节以 grouping 组 EVIDENCE 为准；此处给架构面判定。B?→本文件给出收敛建议，最终以对应组 EVIDENCE + ChatGPT 审查为准。

### ADM 组
- **ADM-002 商户与账户管理** — 路径 `apps/api/src/platform/platform.controller.ts`（partial 分类表列）、`@Controller('platform')` 体系；边界：商户读/状态变更经 platform.guard + tenant 派生。缺口：KYB 资料桥接不完整。分类 **B**（内部缺口；真实 KYB 状态属 C/ONB-003）。闭合：补 KYB 资料内部桥接 + 页面，验收=商户列表/状态变更浏览器 E2E + 权限负向。
- **ADM-003 国家与费率政策台** — 架构面：费率政策部分实现，国家政策台/capability registry 缺；`ADM-004` 已因真实 Provider 合同判 C，本项国内模型可内部建。分类 **B**。缺口：capability registry 与国家政策台 UI。闭合：内部静态政策台 + registry 读面（不得声称真实 corridor 决策）。
- **ADM-005 运营看板和风险队列** — 路径 `platform-operations.controller.ts:56 @Get('risk')`、`platform/(console)/risk`；边界：risk 读面经 platform.guard。缺口：独立风险规则/评分缺失。分类 **B**。闭合：内部风险规则表 + 评分读面，验收=风险队列 E2E。
- **ADM-006 功能开关与紧急关闭** — 路径 `platform/(console)/settings/feature-flags`、`platform/ops/settings/:key PUT`（`api-endpoints.ts:218-219`）；边界：开关经 platform.guard。缺口：无统一开关中心。分类 **B**。闭合：统一开关中心 UI + 缓存失效策略。

### AN 组（含接管项，行号级见 §7）
- **AN-001 业务事件分析** — `apps/api/src/reporting/reporting.controller.ts:13 @Controller('merchant/reports')`、`:18 @Get('overview')`；service `reporting.service.ts:166 merchantOverview`。缺口：业务事件维度分析未成型。分类 **B**（初判 B，本文件确认源码有 reporting 基座）。闭合见 §7。
- **AN-002 商户经营报表** — 同 `@Get('merchant/reports/overview')`；`reporting.service.ts:166-260`（withAuthenticatedTenant 租户隔离）。缺口：经营报表维度/导出。分类 **B**。
- **AN-003 平台运营报表** — `reporting.controller.ts:31-51`（`@Controller('platform')`：`:40 @Get('reports/overview')`、`:51 @Get('ops/governance')`）；`reporting.service.ts:266-354 platformOverview`（DEFINER(0040) 聚合，`aggregateComplete:true`、`aggregateSource`）。缺口：运营报表产品级验证。分类 **B**（架构完整，偏 A；因矩阵标 PARTIAL 保守记 B，待 qa E2E）。

### AUTH 组
- **AUTH-001 邮箱注册与唯一身份** — `auth/auth.controller.ts` POST `/auth/register`（本轮 seed 实测 201）；缺口：邮箱验证/滥用防护未落地。分类 **B**。冻结：session.guard。
- **AUTH-002 邮箱验证与滥用防护** — `auth/account-security.controller.ts`（email-verification/request|confirm）；边界：验证令牌不涉外部邮件即内部态。分类 **B?**→**B**（内部实现存在，缺产品级验证与滥用负向）。真实邮件送达属 C。
- **AUTH-004 多因素认证** — `mfa-policy.ts`、`mfa-enforcement.interceptor.ts`、`account-security.controller.ts`（mfa/enroll|confirm|unbind|step-up|recovery）。分类 **B?**→**B**（内部实现存在）；未授权不得全局 enforce MFA。
- **AUTH-005 密码重置与账户恢复** — `account-security.controller.ts`（password-reset/request|confirm）；分类 **B?**→**B**；真实邮件投递属 C。
- **AUTH-006 账户资料与联系方式变更** — `merchant/merchant.controller.ts`；缺口：登录邮箱/密码修改未开放（F-14 类）。分类 **B**。
- **AUTH-007 账号限制与申诉** — `ops/platform-ops.controller.ts`；缺口：账户级限制/申诉闭环。分类 **B**。
- **AUTH-008 数据导出与账户关闭** — account-lifecycle 编排（个人账户级）；租户级导出属 TEN-007。分类 **B?**→**B**（个人账户导出编排存在）。

### BUY / CAT 组
- **BUY-010 本地化显示** — `(buyer)/s/[slug]/page.tsx`、`/cart`、`/checkout`；缺口：交易链路本地化不完整。分类 **B**。
- **CAT-004 数字商品文件关联** — 商品目录 + `files/file.controller.ts`；缺口：深层授权校验依赖文件模块。分类 **B?**→**B**（内部授权可补；ClamAV 属 C/FILE-003）。
- **CAT-005 委托服务需求表单** — 商品目录元数据；缺口：完整委托表单体验。分类 **B**（CAT-006/007 的真实库存/加购属授权 C，不得越界）。

### FEE / FIN 组
- **FEE-006 退款、取消与费用冲回** — `merchant-operations.service.ts:64-133`；真实资金冲回受 Provider 阻断。分类 **C**（内部状态投影 B）。
- **FIN-003 三方对账** — `financial-ledger/services/reconciliation.service.ts`、`financial-observation.controller.ts`；缺口：三方对账 28 文件命中但运营化未闭合。分类 **B?**→**B**（内部对账可补，外部 Provider 对账单属 C）。
- **FIN-004 财务审批与职责分离** — 平台权限 + governance；缺口：完整审批流未验证。分类 **B**。
- **FIN-006 差异工单与升级** — 差异工单设计存在；独立升级未运营化。分类 **B?**→**B**。
- **FIN-005 财务导出与期间锁定** — 基线 NOT_IMPLEMENTED→FIX 提升 PARTIAL；无导出/期间锁定 API。分类 **B**（内部缺口，不得破坏不可变账本）。

### FILE / GEO / NOT 组
- **FILE-006 容量与滥用保护** — `files/`；缺口：P1 容量滥用保护不完整。分类 **B**（真实扫描 FILE-003 属 C）。
- **GEO-006 语言、币种与时间本地化** — 部分实现；FX 未实现。分类 **B**（本地化展示内部可补）；真实 corridor/税务属 C。
- **NOT-002 通知队列与送达日志** — `ops/ops.notification.ts`、`postgres-outbox-writer.ts`；缺口：内存 outbox 重启丢失。分类 **B?**→**B**（切 PG outbox 需授权；真实渠道 NOT-001 属 C）。

### ONB 组（行号级见 §7）
- **ONB-001 商户资料表单** — `merchant-operations.controller.ts:23 @Controller('merchant')`；缺口：KYB/市场资格为 INTERNAL_SIMULATION。分类 **B?**→**B**。
- **ONB-002 平台审核工作流** — `platform-operations.controller.ts:86-109`（merchant-reviews/decide，`@RequirePlatform`）；缺口：完整工作流与真实 KYB 状态。分类 **B?**→**B**（内部审核流可闭合，真实 KYB 属 C/ONB-003）。
- **ONB-004 商品类别准入** — 分类 **A**（基线分类表），主要缺验证证据；维持 A 待 E2E。
- **ONB-005 复审与申诉** — `identity-lifecycle.controller.ts:152-174`（`POST cases/:caseId/appeal`，summary 标 internal simulation only）；缺口：真实复审状态。分类 **B?**→**B**（内部申诉状态机可闭合）。

### OPS / ORD 组
- **OPS-001 应用与基础设施监控** — `health/health.controller.ts`/`health.service.ts`；缺口：ready 探针假阳性。分类 **B?**→**B**。
- **OPS-002 关键业务告警** — 同上 + `ops/notification`；分类 **B?**→**B**（真实渠道属 C）。
- **OPS-006 容量与成本管理** — 基线 NOT_IMPLEMENTED→PARTIAL；无容量成本工具。分类 **B**。
- **ORD-005 委托履约阶段** — `fulfillment/fulfillment.controller.ts`；缺口：完整里程碑 P0.5 降级、运行态未验证。分类 **B?**→**B**（领域实现存在）。
- **ORD-009 退款申请与售后入口** — `refund/refund-buyer.controller.ts`；真实退款 Provider 阻断。分类 **B?**→**C 拆分**（入口 B，真实退款 C）。
- **ORD-010 订单沟通与争议** — ops dispute 状态机；运行态/订单级消息关联未验证。分类 **B?**→**B**（真实 Provider dispute 属 C/PAY-009）。

### PAY 组
- **PAY-003 商户支付资格闸门** — `common/deployment-environment.ts`；缺口：Provider 能力级资格未建模。分类 **B**（环境级内部可补，Provider 能力属 ADM-004 C）。
- **PAY-008 部分退款与全额退款** — 真实 Provider 退款阻断。分类 **C**（隔离 PG16 已过，真实资金不可内部闭合）。
- **PAY-014 支付密钥和环境隔离** — `deployment-environment.ts`；缺口：Provider 密钥轮换未闭合。分类 **B**（内部环境隔离可补，真实密钥轮换属授权）。

### SEC 组（七项，逐项；架构面统一边界，细节以 `SECURITY_EVIDENCE.md` 为准）
> 共同架构边界：冻结 guard（`session.guard.ts`/`platform.guard.ts`，本轮哈希 MATCH）+ CSRF + 审计表（`identity_access_audit`/`platform_audit_log`）+ `withTenant` 租户隔离 + `payment-state-machine`。七项均 **B?**→**B/A**（内部安全能力存在，缺 D1–D13 权限负向产品级证据；真实漏洞修复属内部）。以下逐项给出差异面。
- **SEC-001 安全开发生命周期** — 边界：CI/测试门禁 + 冻结文件哈希校验（本文件 §1 实测 MATCH）。缺口：SDL 流程产品级证据。分类 **B**（内部流程/门禁可补）。
- **SEC-002 认证和授权防护** — 路径 `session.guard.ts`/`platform.guard.ts`；边界：会话与平台权限双闸门。缺口：绕过/越权负向 E2E。分类 **B**。
- **SEC-003 输入、输出与网络安全** — 边界：DTO 校验 + URL/安全 token 正则（`registry.ts:1023` ALLOWED_PROP_KEYS 正则族）。缺口：注入/越界负向证据。分类 **B**。
- **SEC-004 密钥、加密与敏感资料** — 边界：`payment.ts`/`webhook.ts` 冻结 + 密钥环境隔离（`deployment-environment.ts`）。缺口：密钥处理负向验证；真实密钥轮换属授权 C。分类 **B**。
- **SEC-005 审计、防篡改与安全监控** — 路径 `identity_access_audit`/`platform_audit_log`（基线原文）；审计账本存在。缺口：审计完整性与防篡改产品级验证。分类 **A**（偏 A，架构完整待 E2E）。
- **SEC-006 隐私与数据主体权利** — 路径 account-lifecycle 导出/删除编排；边界：租户隔离 + 个人信息处理。缺口：权利请求闭环 E2E；租户级导出 TEN-007 属 B。分类 **B**。
- **SEC-007 风险管理与滥用防护** — 边界：rate-limit（Redis）+ 风险队列（ADM-005/risk）；缺口：滥用负向证据。分类 **B**。

### SUP / TEN 组
- **SUP-001 支持工单** — `ops` tickets；缺口：SLA 自动升级不完整。分类 **B**。
- **SUP-002 客服角色和受控访问** — 客服受控访问内部实现；分类 **B**。
- **SUP-003 工单 SLA 与升级** — SLA 自动升级不完整；分类 **B**。
- **TEN-003 团队邀请** — `auth/merchant-permissions.ts`、`merchant-role.guard.ts`、`dashboard/settings/team`；缺口：商户细粒度 RBAC（F-29）。分类 **B**（不得绕 platform.guard）。
- **TEN-004 角色分配和撤销** — 同上；分类 **B**。

### SUB 组（源码实证纠正，逐项）
> 共同源码：`unified/subscription.{ts,service.ts,controller.ts,repository.ts,dto.ts}`，8 态状态机（`subscription.ts:21-28`）+ 9 路由（`subscription.controller.ts:37/53/72/91/111/130/148/163`）；前端 `dashboard/settings/subscription` 标 INTERNAL_SIMULATION/NOT_LIVE。四项均 **B**（源码已实现推翻旧"未实现"；缺口=产品级 E2E，真实资金接线属 C）。验收=9 路由隔离 E2E + entitlement 强制点负向。
- **SUB-001 套餐与功能 entitlement** — 关键函数 `evaluateEntitlement`（`subscription.ts:329`）/ `GET entitlement`（controller `:130`）。缺口：entitlement 强制点覆盖的产品级验证。分类 **B**。
- **SUB-002 订阅生命周期与账单** — 关键函数 `transitionSubscription`（`:178`）/ `applyRenewal`（`:258`）；路由 transitions(`:72`)/renewals(`:91`)。缺口：生命周期 E2E + 真实账单（后者 C）。分类 **B**。
- **SUB-003 套餐升级／降级／取消** — 关键函数 `previewPlanChange`（`:376`）/ `applyPlanChange`（`:432`）；路由 plan-change(`:111`)/plan-preview(`:148`)。缺口：升降级预览/应用 E2E。分类 **B**。
- **SUB-004 套餐权限执行** — 关键函数 `evaluateEntitlement`（`:329`）；缺口：权限强制点覆盖度验证（前端 NOT_LIVE）。分类 **B**。

### 补入项
- **STORE-006 SEO 与搜索** — 见 §2.2，分类 **B**（sitemap/robots 0 命中，须新增）。
- **STORE-007 品牌主题** — 见 §2.3，分类 **A**（架构完整，待 E2E）。

---

## 7. 接管项行号级实证（6 项 INITIAL 'B?'：ONB-001/002/005、AN-001/002/003）

> 按 team-lead 第一批任务要求，逐项给出源码路径+行号 / API / DB / 前端 / 测试证据 / 剩余缺口 / A|B|C / 可否内部闭合。

### 7.1 ONB-001 商户资料表单 — B?→**B**
- 源码：`apps/api/src/merchant/merchant-operations.service.ts:182 reviewStatus`（`MerchantReviewStatusView`）、`:215 assertTenantActive`（`withTenant` 租户校验）；文件头 evidence 指向 `merchant-operations.service.ts`（SOURCE_PATH_CHECK BASENAME_MATCH）。
- API：`merchant-operations.controller.ts:23 @Controller('merchant')`、`:81 @Get('review-status')`。
- DB：`withTenant({tenantId,userId})` 派生，商户资料/onboarding 状态表；KYB 相关为 INTERNAL_SIMULATION。
- 前端：`/dashboard/settings/profile`（分类表列）。
- 测试：`merchant-operations` 相关单测 + PHASE20_TRACEABILITY（SKIP 不计）。
- 缺口：商户资料表单完整闭环；KYB/市场资格不得冒充真实（真实状态属 C/ONB-003）。
- 分类 **B**：内部表单与状态投影可闭合；验收=资料保存→审核态回显 E2E + 租户负向。

### 7.2 ONB-002 平台审核工作流 — B?→**B**
- 源码：`apps/api/src/platform/platform-operations.service.ts`（merchantReviews / decideMerchantReview）、controller `platform-operations.controller.ts:86 @Get('merchant-reviews')`、`:103 @Post('merchant-reviews/:tenantId/decide')`。
- API：上两路由，均 `@RequirePlatform('platform:merchant:read'/:suspend')`（`:88,:104`）。
- DB：Migration 0026 M26-A KYB review list（token-hash DEFINER，`:86` 注释）；审计字段落库。
- 前端：`/platform/(console)/merchants/[id]`、`identity/cases`。
- 测试：`platform-operations` 单测 + 平台权限负向。
- 缺口：完整审核工作流（多级/留痕）；真实 KYB 属外部 C。
- 分类 **B**：内部工作流可闭合（不改变 operational status 权威语义，`:101-103` 注释）；验收=审核决策 E2E + platform.guard 权限负向。

### 7.3 ONB-005 复审与申诉 — B?→**B**
- 源码：`apps/api/src/identity/identity-lifecycle.controller.ts:152 @Post('cases/:caseId/appeal')`、`:155 summary='Appeal a rejected review case back to PENDING (internal simulation only)'`、`:157-174 appeal()` 调 `identities.appealDecision(...)`；`:128 @Post('cases/:caseId/kyc-submission')`；`:194 @Controller('platform/identity/lifecycle')`、`:197 @Get('review-policy')`。
- API：`POST /merchant/identity/lifecycle/cases/:caseId/appeal`、`POST .../kyc-submission`、`GET /platform/identity/lifecycle/review-policy`。
- DB：identity cases 状态机（appeal→PENDING 内部模拟）；审计 `identity_access_audit`。
- 前端：`platform/(console)/identity/cases`、`/dashboard/settings/profile`。
- 测试：`identity-lifecycle.test.ts`。
- 缺口：真实复审/申诉结论受 KYB 外部阻断；内部模拟状态机可闭合但不得标真实。
- 分类 **B**：内部申诉状态投影可闭合；验收=appeal→PENDING 隔离 E2E，明确 INTERNAL_SIMULATION 标注，不接真实 KYC。

### 7.4 AN-001 业务事件分析 — B?→**B**
- 源码：`reporting.controller.ts:13 @Controller('merchant/reports')`、`:18 @Get('overview')`；`reporting.service.ts:166 merchantOverview`、`:175 withAuthenticatedTenant`。
- API：`GET /merchant/reports/overview`（Query `ReportQueryDto`：UTC/币种窗口）。
- DB：`withAuthenticatedTenant(this.pool, auth, …)` 租户隔离；事件/账本读面。
- 前端：`/dashboard/reports/page.tsx`。
- 测试：`reporting.dto.test.ts`、`reporting-migrations.static.test.ts`（报告 SQL 静态门禁）。
- 缺口：业务事件维度（按事件类型聚合）未在 overview 成型。
- 分类 **B**：内部聚合可补；验收=事件维度分析 E2E + 跨租户负向。

### 7.5 AN-002 商户经营报表 — B?→**B**（偏 A）
- 源码：`reporting.service.ts:166-260 merchantOverview`；金额 `moneyRows(...)` 与 UTC 窗口。
- API/DB/前端：同 AN-001（`/merchant/reports/overview`；`/dashboard/reports`）。
- 测试：`reporting.dto.test.ts`。
- 缺口：经营报表维度/导出的产品级验证；金额一致性须走冻结 amount.ts 精度。
- 分类 **B**（架构完整偏 A；矩阵标 PARTIAL，保守 B）：验收=商户报表字段/金额精度 E2E。

### 7.6 AN-003 平台运营报表 — B?→**B**（偏 A）
- 源码：`reporting.controller.ts:31 @Controller('platform')`、`:40 @Get('reports/overview')`、`:51 @Get('ops/governance')`；`reporting.service.ts:266-354 platformOverview`（`:272 Promise.all[dashboard, aggregate, opsSnapshot]`、`:282-284 DEFINER 权限门聚合、`:353-354 aggregateComplete/aggregateSource='DEFINER(0040):gcos_platform_report_aggregates'`）、`:362 governance()`。
- API：`GET /platform/reports/overview`、`GET /platform/ops/governance`。
- DB：0040 DEFINER 聚合视图（权限门），非直查原始行——符合 §5 财务冲突冻结。
- 前端：`platform/(console)/reports/page.tsx`。
- 测试：`reporting-migrations.static.test.ts`。
- 缺口：产品级验证；不得用 `dashboardResult` 有界行列表冒充全量聚合（`:282-284` 注释明示）。
- 分类 **B**（架构完整偏 A）：验收=平台报表全量聚合一致性 E2E + 权限负向。

---

## 8. 8 项 IMPLEMENTED_NOT_VERIFIED 架构实证（A 类候选，PASS 待 qa-lead）

| ID | 源码路径:行号 | 架构边界 | 缺口 / 分类依据 | 内部闭合验收 |
|---|---|---|---|---|
| FEE-007 费率模拟与审计 | `unified/fee-simulation.ts:48 simulateFee` | 纯模拟，不改冻结 amount/费率语义 | A：源码存在，缺"配置费率→模拟→审计落库→浏览器可查"E2E | qa-lead 隔离 E2E；skip 不计 |
| NOT-003 通知偏好与退订 | `unified/notification-preferences.ts:1-60`（`canNotify:29`、`unsubscribed:52`、`applyUnsubscribe:56`） | 内部偏好决策；SECURITY 类不可退订（`:38`）；真实渠道 C | A（内部）+ C（真实送达）：内部偏好可 E2E，真实邮件/短信属 BLOCKED_EXTERNAL | 偏好开关/退订隔离 E2E + 真实渠道标注 C |
| OPS-003 事故管理 | `unified/incident.ts:1-11 INCIDENT_STATES`、`:43 createIncident`、`:73 transitionIncident`；`incident.controller.ts:37-87`（list/get/create/transitions） | 事故写入门 `incident-write-gate` + 平台 guard | A/B 边界：API+状态机齐全偏 A；若写入门/UI 未全链路则 B | qa-lead 跑 create→transition→close E2E |
| ORD-007 验收与自动完成 | `fulfillment/fulfillment.state-machine.ts`、`fulfillment.service.ts` | 自动完成必须走 `fact.to` 唯一履约出口，不得新增第二出口 | A：源码存在，缺触发自动完成 E2E；不得绕过冻结出口 | E2E 验收触发自动完成 + 唯一出口断言 |
| TEN-007 租户导出与关闭 | account-lifecycle（个人账户级导出/删除）；租户级 API 待 backend 确认 | 个人账户生命周期 ≠ 租户导出，不得冒充 | B（待实证）：若租户级 export/close API 缺失，属源码缺口非纯测试 | backend-lead 行号级确认租户级 API 是否存在 |
| USAGE-001 资源事件计量 | `unified/usage-metering.ts:69 createUsageMeteringService` | usage event→PG 幂等→unpriced statement；无真实计费 | A：源码存在，缺幂等写入 E2E | qa-lead 幂等 E2E |
| USAGE-002 额度、警告与超额 | `usage-metering.ts:102-119 quota()`（OK/WARNING/EXCEEDED，阈值 0.8） | 内部阈值判定；真实额度计费属资金 C | A：缺 quota 触发/警告/超额 E2E | qa-lead 阈值 E2E |
| USAGE-003 资源费用账单 | `usage.repository.ts`/`usage.service.ts`（unpriced statement） | 未计费 statement 落 PG；真实计价属 C/授权 | A（内部 statement）+ C（真实计价） | statement 生成 E2E；真实计价标授权阻断 |

> 8 项最终 PASS 一律以 qa-lead 独立 E2E 回报为准；本表仅为架构层 A 类候选，不宣称通过验收（`IMPLEMENTED_NOT_VERIFIED_8_ACCEPTANCE.md` 边界一致）。

---

## 9. 覆盖与对账

- 56 PARTIAL：ADM 4 + AN 3 + AUTH 7 + BUY 1 + CAT 2 + FEE 1 + FILE 1 + FIN 4 + GEO 1 + NOT 1 + ONB 4 + OPS 3 + ORD 3 + PAY 3 + SEC 7 + SUP 3 + TEN 2 + SUB 4 + 补入 STORE 2 = **56**（与 PARTIAL_56_CLASSIFICATION 对账闭合）。
- 8 IMPLEMENTED_NOT_VERIFIED：FEE-007、NOT-003、OPS-003、ORD-007、TEN-007、USAGE-001/002/003 = **8**（与 UNIFIED_136_BASELINE §2 一致）。
- 合计覆盖 **64** 项；每项含 PRD ID / 路径:行号 / 边界 / 缺口 / A|B|C / 内部闭合验收。
- 架构分类收敛统计（本文件建议，待各组 EVIDENCE 与 ChatGPT 审查后定稿）：A≈6（ONB-004、STORE-007、FEE-007、ORD-007、USAGE-001/002/003 中部分，另 SEC-005）、B≈48、C≈4（FEE-006、PAY-008 + ORD-009/PAY-014 的真实资金部分 + 8 项中真实渠道/计价部分）。**最终以 team-lead 汇总为准，本文件不提前宣称分类完成。**

## 10. 阶段边界声明

- 本轮只读源码实证；唯一写入为 `docs/internal-readiness/unified-internal-closure/ARCHITECTURE_EVIDENCE.md`（本文件）。
- 冻结三文件本轮实测哈希 MATCH，未修改；未碰 payment.ts/webhook.ts/amount.ts、0006/0013/0014/finalize、intent 白名单、退款语义、`fact.to` 唯一履约出口。
- 未执行 Migration、未写 DB、未连生产、未操作真实 Provider/资金/KYC/邮件。
- 未把 SKIP 当 PASS、未把 Mock/InMemory/INTERNAL_SIMULATION 当真实商业能力。
- **`COMMERCIAL_RELEASE = NOT_READY` 不变。** 提交 ChatGPT 独立审查前不进入代码实施。
