# D 组 · Phase36 UI/UX 收敛报告（Task #11）

- 任务：Phase36+Phase37 / D 组 frontend-lead / TaskList #11
- 生成：2026-12-13
- 证据：`evidence/browser-run/*.png`（6 张真实 Edge 截图）、`browser-evidence.json`（transport=STUB_API，仅验证 UI 状态机，非真实业务数据）

## 1. 修复项与用户可见结果

| ID | 问题 | 修复后用户可见结果 | 截图证据 |
|---|---|---|---|
| CR-18 | 身份页 `Provider authoritative` 误导 | 顶部徽标 `INTERNAL_SIMULATION / NOT_PERFORMED / NOT_LIVE`；banner 说明核验模式=INTERNAL_SIMULATION、provider_verification=NOT_PERFORMED、review authority=PLATFORM_INTERNAL_SIMULATION（identity.types.ts:40-42）；底部提示真实 Provider 需单独授权 | `04-identity-page.png` |
| CR-19 | 三方差异端点未接 | 对账页下方新增「三方对账差异（只读观察）」面板：租户 ID 输入框 + 查询按钮；未选租户显示「请先选择租户后再查询差异（未选择租户时不会发起任何请求）」空态；选租户后显示 minor+币种列，OBSERVATION_ONLY/NOT_LIVE | `01-reconciliation-no-tenant.png`、`02-reconciliation-with-tenant.png` |
| BILLING_HISTORY | 账单历史空占位 | Tab 更名「用量对账单」：NOT_PRICED / monetaryEffect NONE / INTERNAL_SIMULATION 徽标；明确「不收费、不开票、不是账单或支付历史」；unitsByMetric 原样展示 | `06-usage-statement.png` |
| D-01 | `/platform/trust` 死链 | 「Trust 案件待分流」「进入裁决台」改指真实 `/platform/disputes`；快捷入口仅真实路由 | `03-platform-overview.png` |
| D-02 | 平台总览硬编码 148/$1,284,930 | 指标卡来自 `GET /platform/dashboard` 服务端字段（merchant_total/active/product_published/order_total）；显示 MOCK_PAYMENT payment_notice；最近商户/订单由服务端返回，无数据则空态 | `03-platform-overview.png` |
| D-03 | 系统运维静态数字冒充 | 每项指标加 (NOOP) 后缀 + 顶部 NOOP/INTERNAL_SIMULATION 徽标 + 「不代表真实系统健康状态」 | `05-system-noop.png` |
| D-04 | 功能开关对所有键写 true/false | 仅服务端值为 true/false 的布尔键显示切换按钮；非布尔键「只读」徽标；写入需理由≥3 字符 | 源码 + 单测（无独立截图，属表单约束） |
| D-06 | 欢迎语硬编码 Koto Studio | 欢迎语来自 `GET /auth/me` 的 merchant_name/tenant_name/email，DEMO_MODE 才用示例名 | 源码 + 单测 |

## 2. 四态一致性

所有改动页复用 `ResourceState`：loading（骨架 + aria-live）、error（错误码文案 + request_id + 重试）、empty（明确空态文案）、permission-denied（专用组件）。写操作复用 `AsyncButton`（pending 禁用、成功/失败反馈、不自动重放）。浏览器证据中三条差异端点请求观察：未选租户=0 请求、选租户=1 请求，证明「不发隐式跨租户查询」的 UX 承诺落到实际网络行为。

## 3. 反馈与语义

- 成功反馈：写操作成功后由调用方 reload 列表，服务端响应为准；无前端自判成功。
- 失败反馈：错误码经 `formatApiError` 映射并展示 request_id；4xx 不重试。
- 状态文案：全部文字化，不依赖颜色；金额整数 minor + 显式币种。

## 4. 诚实披露（无假能力）

PLATFORM_PROVIDER / PLATFORM_SUBSCRIPTION / FEE_RULES 面板保持「服务端无端点 / NOT_LIVE / 无费率」，无假 Provider、假费率、假订阅；LIVE 能力一律 DISABLED。系统运维 NOOP、身份 INTERNAL_SIMULATION、用量 NOT_PRICED 均显式标注。不存在把 Mock/Sandbox 标为真实能力的场景。

## 5. 浏览器证据边界声明

截图在 Edge headless + 受控 stub 传输下采集（无真实 PG/Redis/API 栈）。stub 只返回空/受控信封，用于验证 UI 状态机与网络行为（如未选租户不发请求）；**不作为真实业务数据或真实鉴权通过的证据**。真实 API 字段/operationId 由 `06_API_WIRING.md` 与单测对照后端 controller 验证。真实数据 E2E 仍需服务编排（API+Web+PG16+Redis）+ 隔离 fixture，保持 BLOCKED 直到提供运行环境。
