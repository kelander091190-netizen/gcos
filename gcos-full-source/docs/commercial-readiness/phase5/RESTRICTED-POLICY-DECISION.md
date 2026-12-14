# RESTRICTED-POLICY-DECISION

任务：`GCOS-PHASE5-COMMERCIAL-READINESS-AND-FOUNDER-DECISION-PACKAGE-001`  
决策：D-7  
Work ID：W-P5-007  
性质：restricted 商品政策决策材料；裁决前不改变 Phase 2–4 已冻结语义。  
基线：PRD ONB-004、Phase 2 双闸门、Phase 3 HTTP/PG16 运行态、Phase 4 P0-C 纵深防御。

## 1. PRD 明文与工程解释

| 项 | PRD 明文 | 工程实现/解释 | 边界 |
|---|---|---|---|
| allowed | 类别清单中的允许状态 | 可发布、可展示、可结账 | 无争议 |
| restricted | PRD 列出该状态，但未明确定义存量交易行为 | 禁新发布；已发布商品继续展示和结账 | 工程解释，不是 PRD 明文裁决 |
| prohibited | 禁类，禁止发布/结账 | 发布与 Quote 拒绝；公开查询隐藏 | 无争议 |
| review_required | 需审核状态 | 发布与 Quote 拒绝；公开查询隐藏 | 无争议 |
| 未知类别 | 未在策略表中的类别 | 视为异常，发布/Quote 拒绝，公开隐藏 | fail-closed |
| 缺失策略表 | 策略表不可用或行缺失 | fail-closed | 不得降级为全放行 |
| 策略表不可用 | 查询失败/表不存在 | 发布/Quote 与公开链路均 fail-closed | 不得缓存旧策略长期放行 |

## 2. 当前实现证据

- Phase 2：`CategoryPolicyService` 接入 product.changeStatus(active) 与 quote.createQuote 双闸门，14 tests PASS。
- Phase 3：HTTP + PG16 验证 allowed 发布成功；restricted/prohibited/review/missing/unknown 发布 Forbidden；Quote allowed/restricted 成功，prohibited/review Forbidden；表缺失 fail-closed。
- Phase 4 P0-C：`order.service.ts` 的 `listPublicProducts()` 与 `getPublicProduct()` 增加 `PUBLIC_CATEGORY_JOIN`，只公开 `allowed` 与 `restricted`；单测 4/4、PG16 11/11、HTTP 7/7、浏览器 6/6 PASS。
- restricted 既有可见/可交易行为未改变。

## 3. 场景矩阵

| 场景 | 当前行为 | 推荐新政策 | 替代方案 A：立即全禁 | 替代方案 B：保持现状 |
|---|---|---|---|---|
| 新商品发布 restricted | 禁止 | 禁止 | 禁止 | 禁止 |
| 已发布 restricted 展示 | 允许 | 有条件允许，带复审期限 | 隐藏 | 允许 |
| 已存在 restricted 结账 | 允许 | 有条件允许；策略版本记录 | 禁止 | 允许 |
| 已支付订单履约 | 继续履约 | 不因策略变化阻断已支付订单 | 不阻断 | 不阻断 |
| 退款 | 按原订单处理 | 按原交易与 Provider 规则，不因类别变化自动拒绝 | 同推荐 | 同推荐 |
| 争议 | 按 case 处理 | 保留证据并人工复核 | 同推荐 | 同推荐 |
| 策略变化后的存量商品 | 当前行为随策略表变化 | 引入版本、复审截止日、kill switch | 立即下架 | 无期限存在 |

## 4. 推荐政策

推荐：禁止新发布 + 有条件允许存量展示与结账 + 复审截止日 + kill switch + 订单级风险拦截能力。

具体要素：

1. 新发布 restricted 一律拒绝。
2. 存量 restricted 在复审截止日前可展示与结账，但必须绑定策略版本。
3. 复审截止日由创始人/合规确认；本任务不设定具体日期。
4. 高风险类别或 Provider restriction 可启用 kill switch，停止新交易但保留售后。
5. 已支付订单履约、退款与争议不受事后类别变化影响。
6. 策略表不可用一律 fail-closed。

## 5. 推荐理由

- 保留存量商户交易稳定，避免一刀切造成历史订单和收入中断。
- 通过复审期限和 kill switch 收口合规风险。
- 区分新发布与存量，能精确表达 PRD 禁类意图与工程解释。
- 策略版本和订单级证据可为后续争议、退款和审计提供追溯。

## 6. 风险与代价

| 风险 | 影响 | 缓解 |
|---|---|---|
| 存量商品长期不复审 | 合规暴露持续 | 复审截止日与自动提醒 |
| 策略变化后已支付订单被误拦 | 消费者投诉与履约失败 | 订单级快照与售后豁免 |
| kill switch 过宽 | 误伤 allowed 商品 | 按 category/policy version/tenant 精确控制 |
| 策略表不可用 | 全站公开商品隐藏 | 监控告警与短时降级 Runbook，禁止长期放行 |

## 7. 实施影响

### 代码

授权后新增策略版本、复审状态、订单级快照、kill switch 和运营后台入口；不改 PAY-SM、D-7 finalize、FeeLine 冻结语义。

### 数据库

新增 policy version、存量豁免、复审状态、kill switch 记录与拦截证据；不改历史订单和账本。

### 运营

商户通知、整改期、申诉入口、客服话术、复审责任人和升级路径。

### 商业

影响存量商品收入、消费者信任与平台风险暴露。

## 8. 创始人需要决定的问题

1. 是否批准“禁新发布 + 有条件存量 + 复审截止日 + kill switch”为正式政策？
2. 是否批准复审截止日由合规/运营另行设定，而不是写死在代码中？
3. 是否要求订单级风险拦截，还是仅在商品/Quote 层拦截？
4. 是否授权后续实施 W-P5-007，并在实施前保留当前行为？

## 9. 决策后可实施范围

裁决前不改现有行为。裁决后另立实施任务，按授权修改策略版本、运营入口和测试；所有实施需隔离 PG16 + HTTP + 浏览器 E2E 验证，并保留 restricted 既有行为变更的审计记录。
