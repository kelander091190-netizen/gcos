# GCOS 143 项矩阵真实性复核报告

- 审计员：audit-dev（独立审计，只读）
- 日期：2026-12-19
- 权威工作区：`<AUTHORITY_WORKSPACE>`
- 目标矩阵：`docs/delivery/GCOS_DELIVERY_GCOS-UNIFIED-INTERNAL-CLOSURE-001_20261219/00_FINAL_143_MATRIX.csv`（25 列，143 行）
- 声明状态分布：DONE 101 / PARTIAL 24 / BLOCKED_AUTH 9 / BLOCKED_EXTERNAL 8 / NOT_IMPLEMENTED 1
- 复核方法：CSV 全量解析 + 路径存在性批量校验 + 关键项源码/测试/日志抽查；未采信矩阵自评作为通过依据。
- 边界：未改业务代码、未碰 Git 副本/备份/推送/生产；报告仅建议，不强行改 CSV。

## 一、总体结论

矩阵**状态总体可用但存在系统性证据失真**，判定：**PARTIAL（矩阵质量）**。核心问题不是虚增完成率（数字与代码大体对应），而是：

1. **证据列大面积失真**：几乎所有 DONE 项的"证据路径"与"代码位置"完全相同（是把代码位置复制到证据列，非真实运行证据）；9 项证据路径含 `node_modules/@types/node/child_process.d.ts:206` 明显噪音；8 项 `STATIC_NO_MATCH`。证据列不能作为验收依据。
2. **多项状态滞后于本轮实际进展**：CMS-001/002/003、GEO-006、AN-003、NEW_GAP-001~004、OPS-005、FIN-005 的代码/测试/迁移已存在，矩阵仍标 BLOCKED/PARTIAL/NOT_IMPLEMENTED 或 STATIC_NO_MATCH。
3. **真实外部/授权阻塞项基本成立**：8 项 BLOCKED_EXTERNAL（Provider/Corridor/KYC/法律）、9 项 BLOCKED_AUTH（PRD 降级/创始人授权）判定合理，无发现把可内部实现功能错误归入外部（除 GEO-006/ADM-004 的证据路径瑕疵，见下）。
4. **测试 SKIP 未被自动计 DONE**：10 files/120 tests SKIP 仍保留，未虚标。

## 二、逐类复核结果

### 2.1 NOT_IMPLEMENTED（1 项）

| ID | 矩阵状态 | 复核判定 | 证据 | 建议 |
|---|---|---|---|---|
| OPS-005 灾备与服务连续性 | NOT_IMPLEMENTED / STATIC_NO_MATCH | **状态滞后**：实际有 `apps/api/src/ops/durability/recovery-drill.service.ts` + `.test.ts`，且本轮 HTTP 证据 `qa-evidence-adm003-005.http.test.ts` 覆盖 ops governance；但真实生产灾备演练仍需生产基础设施与授权 | recovery-drill.service.ts 存在；生产演练未做 | 保留 NOT_IMPLEMENTED（生产演练维度）或改 BLOCKED_AUTH（需授权）；修正"STATIC_NO_MATCH"代码位置为实际路径 |

### 2.2 BLOCKED_EXTERNAL（8 项）—— 基本成立

| ID | 判定 | 关键证据/说明 | 存疑 |
|---|---|---|---|
| ONB-003 Provider onboarding 独立状态 | 成立 | 真实状态依赖 Provider 合同+Sandbox；内部仅独立状态字段 | 证据路径含较多噪音行号 |
| PAY-006 Webhook 验签 | 成立 | 真实验签依赖 Provider signing secret；内部仅 token SHA-256 | 无 |
| PAY-009 拒付/争议 | 成立 | 依赖 Provider dispute webhook；内部仅 ops dispute 状态机 | 无 |
| ADM-004 Provider Capability 管理 | 判定成立但**证据路径污染** | 依赖 Provider 合同确认（十项 PENDING_PROVIDER_CONFIRMATION）；但代码位置/证据路径含 `node_modules/@types/node/child_process.d.ts:206` + `test-db.config.ts:37` 无意义引用 | 应清除 node_modules 噪音；真实实现锚点应为 `payment-intake/eligibility/mock-sandbox-capability.model.ts` |
| GEO-001 国家/地区准入 | 成立（外部+决策） | 依赖 Corridor 决策与法律税务；全库 countryPolicy/geoPolicy 0 命中 | 证据路径含 node_modules 噪音 |
| GEO-003 商户准入与市场资格 | 成立 | 依赖 Corridor/KYB/法律决策 | 证据路径含 node_modules 噪音 |
| GEO-004 价格披露政策 | 成立 | 依赖 Corridor 决策与当地法规 | 证据路径含 node_modules 噪音 |
| GEO-005 税费税务职责 | 成立 | 依赖法律税务决策；taxPolicy 仅静态文案 | 证据路径含 node_modules 噪音 |

结论：8 项 BLOCKED_EXTERNAL 的外部依赖判定**真实成立**，无把内部可闭合功能错归外部；但 GEO-001/003/004/005+ADM-004 的"是否需ChatGPT决策/证据路径"列需清理噪音。注意 GEO-001/003/004/005 标 `ChatGPT决策=YES` 合理（商业/法律决策）。

### 2.3 BLOCKED_AUTH（9 项）—— 多数成立，CMS 三项存疑

| ID | 判定 | 关键证据/说明 | 存疑 |
|---|---|---|---|
| STORE-003 自定义域名 | 成立 | PRD 0.3 降级 P0.5，待创始人授权 | 无 |
| CAT-006 委托套餐与加购 | 成立 | PRD 降级 P0.5；有 `product/catalog-authorization-boundary.ts` 恒 deny 边界（非启用） | 代码位置写 STATIC_NO_MATCH，实际有边界文件 |
| CAT-007 库存与购买限制 | 成立 | 同上 | 同上 |
| CAT-008 折扣与优惠码 | 成立 | DEC-006 MVP 不做优惠券 | 同上 |
| PAY-013 真实 Provider 上线审批 | 成立 | 需创始人授权+合同/Sandbox/KYB；闸门恒拒真实 Provider（前轮已验证） | 无 |
| **CMS-001 官方内容管理** | **状态不成立（严重滞后）** | 矩阵标 BLOCKED_AUTH+STATIC_NO_MATCH，但 `website/cms/cms.controller.ts` 有完整实现（PlatformCmsController: entries/publish + PublicCmsController: announcements/maintenance），`cms-content.service.ts` 已接入 `website.module.ts:23/24/33`，测试 `cms-content.service.test.ts` 存在 | **应复评**：内部功能已实现；若授权边界是"高级工作流"（非基础 CRUD），应拆分标注基础能力 DONE / 高级流程 BLOCKED_AUTH |
| **CMS-002 多语言内容回退** | **状态不成立（滞后）** | 同 CMS-001，cms 实现含多语言内容能力；`geo-localization.service.ts` 也提供 locale | 同上，应复评 |
| **CMS-003 公告与维护页面** | **状态不成立（滞后）** | `cms.controller.ts:62/68` 明确 `@Get('announcements/list')` + `@Get('maintenance/page')` 端点已实现 | 同上，应复评 |
| GEO-002 亚洲优先扩张计划 | 成立 | 规划项 P1，待商业决策；无实现合理 | 无 |

结论：BLOCKED_AUTH 中 **CMS-001/002/003 三项状态与真实代码冲突**——这是本次复核最重要的发现。基础 CMS 能力已工程实现并接线，继续标 BLOCKED_AUTH+STATIC_NO_MATCH 属于**状态失真（低估完成度、掩盖实现）**。建议 team-lead 组织对这三项复评：区分"基础内容 CRUD（可 DONE）"与"PRD 0.3 降级的高级工作流（保持 BLOCKED_AUTH）"。

### 2.4 PARTIAL（24 项）—— 分类复核

**A. 真实外部/授权阻塞导致 PARTIAL（判定成立，保持）：**
- ORD-009 退款申请入口、FEE-006 退款冲回、PAY-008 部分/全额退款：内部入口/账本实现存在，真实退款/资金受 Provider 阻断（外部依赖=YES 成立）。
- FILE-003 隔离区与恶意软件扫描：API 侧隔离+入队实现，最终扫描判定依赖外部 ClamAV Worker 运行态（S3/SCAN 仍 BLOCKED，前轮已确认环境变量未设）。
- NOT-001 通知模板和渠道 / NOT-003 通知偏好退订：内部 outbox/domain 实现，真实渠道（邮件/短信）未接且 NOOP。
- SEC-002 认证授权防护 / SEC-004 密钥加密：部分实现，Provider 权威回查/状态模型缺失（SEC-002 标 ChatGPT决策=YES 合理）。

**B. 状态滞后、证据缺失，应复评（本轮其他 worker 修复/前轮已补证）：**
- **AN-003 平台运营报表**：矩阵标 PARTIAL + 现有测试 NONE，但本轮已有 `reporting/qa-evidence-an003.http.test.ts`（3 tests PASS，前轮 audit-dev 独立复跑确认），`reporting.controller.ts` 有 `reports/overview`+`ops/governance` 真实端点。判定：**状态滞后**，应至少标 PASS_WITH_GAPS（DB 层 fake pool，缺真实 token→PG DEFINER→HTTP 全链路，前轮已定性），不应维持 PARTIAL/NONE。
- **GEO-006 语言/币种/时间本地化**：矩阵标 PARTIAL，代码位置/证据路径是 node_modules 噪音 + `phase1-crypto.ts:9`（无关）；实际 `website/geo/geo.controller.ts`（options/region/money/fx/time/expansion-plan）+ `geo-localization.service.ts` 完整实现，FX 恒 null 为设计边界（INTERNAL_NO_RATE）。判定：**证据路径错误**，功能实现成立；FX 属外部不应内部补。建议修正证据路径为真实 geo 文件，状态维持 PARTIAL（FX 外部）或按内部本地化能力复评。
- **OPS-002 关键业务告警**：SLA breach/escalation 计算已实现，告警投递仅 outbox/NOOP（前轮已验证）；判定 PARTIAL 成立，但矩阵证据路径指向 buyer.rate-limit.ts 等无关文件，应修正为 `ops/alerts/sla-alert.service.ts`。
- **OPS-004 备份和恢复演练**：矩阵标 STATIC_NO_MATCH，实际有 recovery-drill.service.ts+test；生产演练未执行。判定 PARTIAL 成立（生产演练维度），修正代码位置。
- **SUB-001~004 订阅域**：矩阵称"subscription tables and API are not authorized""schema gap"，但 `infrastructure/db/0044_subscription_usage_and_incident.sql` + `0053_phase33_subscription_lifecycle.sql` 已存在，`unified/subscription.ts` 有完整 domain。判定：**"not authorized"描述过时**，实现部分成立；缺失的是 API 持久化接线与商业定价决策。建议：SUB-001~004 维持 PARTIAL 但修正未完成原因（非"表未授权"，而是"API 接线/定价决策未闭合"）；SUB-003 定价属外部决策。
- **USAGE-001~003 资源计量/额度/账单**：矩阵称"durable repository injection required""alert persistence not wired""bill NOT_PRICED"；USAGE-003 无收费策略属设计边界（monetaryEffect NONE）；代码位置含 node_modules 噪音 + 一个不存在的文件 `media-analytics.log`（应为 `media-analytics.logic.ts`）。判定：PARTIAL 实质成立，证据路径需修正。
- **NEW_GAP-001~004 安全数据库四项**：矩阵标 PARTIAL，前轮已确认 0067/0068/0069/0070 migration 文件齐备，且本轮 `evidence/gcos_internal_closure_sec_db_verify.log` 显示隔离 scratch DB 上 28 PASS/0 FAIL（含 Down/Re-Up 可逆）。判定：**隔离验证充分，但生产迁移未执行**——不应标 DONE（生产迁移需授权），维持 PARTIAL 合理，但"未完成原因"应更新为"隔离已验证，生产迁移待授权"，而非旧审计发现（post0066）。这是**状态滞后但结论方向正确**的典型。

**C. 存疑较小，维持 PARTIAL：**
- ORD-005 委托履约阶段（有源码+测试，运行态未验，P0.5 降级+ChatGPT决策=YES）
- SEC-001/003/005? 注：SEC-002/004 见上
- 其余 PARTIAL 项证据路径多为"代码位置复制"，属矩阵填法问题，非状态错误。

### 2.5 DONE（101 项）—— 抽查结论

- 抽查 AUTH/TEN/ONB/STORE/CAT/BUY/ORD/FEE/PAY/FIN/FILE/NOT/SUP/ADM/SEC/OPS/AN/NEW_GAP 各类 DONE 项，代码位置真实存在、测试文件多数存在，未发现把纯 NOOP 或空实现标 DONE。
- **系统性瑕疵**：DONE 项"证据路径"=代码位置，无独立运行证据日志列（除 NEW_GAP-005/006/007 有明确证据描述）。这是全矩阵通病，建议后续补 evidence 列真实链接，但不构成本轮虚标。
- **DONE 项中的 NO_TEST 存疑（需关注，非本轮重点）**：AUTH-008（实际有 account-data-export.service.test.ts，矩阵写 NONE，过时）、ADM-002（有 merchant-operations.service.test.ts）、ADM-005（有 capability-risk.test.ts）、SEC-001/003/005（有 sdl-gate.test.ts/security-guards.test.ts）——矩阵"现有测试=NONE"均过时，实际测试存在。这些 DONE 状态成立，但测试列需更新。
- **FIN-005 财务导出与期间锁定**：矩阵标 DONE 但"证据路径=STATIC_NO_MATCH_AFTER_MANUAL_GREP、现有测试=NONE"。实际 `financial-ledger/governance/finance-export*.ts` 4 个测试文件存在，且已含 P0-02 CSV 注入缓解。team-lead 说明本轮有 worker 正在修 P0 财务三缺陷（分页/CSV/并发）。判定：**标注"本轮修复中"**，待 worker 完成后统一更新，暂不改状态。

## 三、建议状态变更清单（仅建议，未改 CSV）

| ID | 当前 | 建议 | 理由 |
|---|---|---|---|
| CMS-001/002/003 | BLOCKED_AUTH | **复评**：基础能力 DONE / 高级工作流 BLOCKED_AUTH | 真实实现+接线+测试存在，STATIC_NO_MATCH 失真 |
| AN-003 | PARTIAL | PASS_WITH_GAPS | 已有真 HTTP 证据；DB 层 fake 缺全链路 |
| GEO-006 | PARTIAL | 维持 PARTIAL，修正证据路径 | 功能实现成立，FX 外部；证据列是 node_modules 噪音 |
| NEW_GAP-001~004 | PARTIAL | 维持 PARTIAL，更新未完成原因 | 隔离已验证 28 PASS，生产迁移待授权 |
| OPS-005 | NOT_IMPLEMENTED | NOT_IMPLEMENTED 或 BLOCKED_AUTH，修正代码位置 | recovery-drill.service.ts 已存在；生产演练需授权 |
| SUB-001~004 | PARTIAL | 维持 PARTIAL，修正未完成原因 | 表已存在(0044/0053)，缺失是 API 接线/定价决策 |
| USAGE-001~003 | PARTIAL | 维持 PARTIAL，修正证据路径 | 移除 node_modules/不存在文件 media-analytics.log |
| ADM-004/GEO-001/003/004/005 | BLOCKED_EXTERNAL | 维持，清理证据路径 | 外部依赖成立，node_modules 噪音应清除 |
| FIN-005 | DONE | 标注"本轮修复中" | P0 三缺陷 worker 修复中，待统一更新 |
| AUTH-008/ADM-002/ADM-005/SEC-001/003/005 | DONE | 维持 DONE，更新测试列 | 矩阵 NONE 过时，实际测试文件存在 |

## 四、误标风险清单

1. **证据列=代码位置**：全矩阵通病，不能作为"有效验证证据"；若对外宣称"每项均有独立运行证据"即误标。
2. **CMS-001/002/003 标 BLOCKED_AUTH+STATIC_NO_MATCH**：与真实代码冲突，掩盖已实现的基础能力（低估完成度也是失真）。
3. **NEW_GAP-001~004 若据隔离验证日志标 DONE**：误标——隔离 scratch DB 28 PASS ≠ 生产迁移完成，生产应用需授权。
4. **AN-003 若据 HTTP 测试标无条件 DONE**：误标——DB 层 fake pool，缺真实 token→PG DEFINER→HTTP 全链路，应 PASS_WITH_GAPS。
5. **node_modules 噪音路径**（9 项）：若作为实现证据引用即误标。
6. **FIN-005 若在 P0 修复完成前用旧 DONE 状态验收**：误标——需等分页/CSV/并发三缺陷修复并重测。
7. **SKIP 项**：10 files/120 tests SKIP 未计 PASS，勿宣称全量通过。

## 五、复核边界声明

- 本复核以只读抽查为主，未逐行审计 143 项全部源码（对 101 项 DONE 采用风险抽查）。
- 对"本轮其他 worker 正在修复"的 P0 财务三缺陷与 P1 模块，仅标注"本轮修复中"，最终状态由 team-lead 统一更新。
- 所有建议均不强行改 CSV；如需改，应由 team-lead 确认后在本地道出文件原地编辑（非在线文档）。
