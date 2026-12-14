# 10 前端开发约束

以下规则适用于网页版 AI 与其他前端协作者。违反者视为破坏 GCOS 契约。

## 1. 技术栈

- 必须沿用当前正式栈：Next.js App Router + React 19 + TypeScript；当前安装版本见 `01_ARCHITECTURE.md`。
- 不得引入第二套正式运行时，不得引入 React 18 / Vite 作为正式运行时。
- W1/W2/W3 必须继续使用唯一 Website/Page/Block/Renderer/Version/Release/Publish 内核。

## 2. 禁止事项

- 不得修改数据库、Migration、Registry、Ledger 或冻结文件。
- 不得重写后端业务、金额计算、支付/退款状态、权限判断。
- 不得自行发明 API、DTO 字段、业务状态；一律以 `03_API_CONTRACT.yaml`、`04_DTO_AND_DATA_DICTIONARY.md`、`05_BUSINESS_STATE_MACHINES.md` 为准。
- 不得绕过认证、CSRF、租户边界或 Step-up。
- 不得把 `Mock / Memory / NOOP / INTERNAL_SIMULATION / LOCAL_DELIVERED` 显示为真实成功。
- 不得把空数组履约、空 ClamAV 结果、空风险评分显示为“已完成/安全/无风险”。
- 不得默认给商户展示空白建站画布；应展示模板、引导和可恢复草稿。

## 3. 表单与校验

- 所有表单必须接入真实 DTO 校验规则（必填、格式、长度、枚举值）。
- 金额、币种、手续费、佣金、结算金额只展示服务端返回值；前端不参与计算。
- 提交时禁用重复点击；需要幂等的接口使用后端规定的 idempotency key 或依赖服务端幂等语义。
- 错误响应必须按 `11_ERROR_AND_EXCEPTION_CATALOG.md` 分类处理；不得把所有错误概括为“操作失败”。

## 4. 页面状态

每个页面至少实现：

- 加载态（loading skeleton/spinner）。
- 空数据态（明确说明为什么空、下一步做什么）。
- 错误态（含 `request_id`、retryable 判断、重试入口）。
- 权限不足态（不泄露资源存在性）。
- 成功反馈（toast / inline status），且不把 Mock 写真实事实。
- 响应式布局（桌面、平板、移动）；表格需可横向滚动或卡片化。

## 5. 数据与权限

- `credentials: include` 保持同源 cookie；不要手动拼接内部 tenantId。
- 所有权限显示只能用于 UI 收敛，最终由后端 Guard/RLS 执行。
- 公开页面只使用公开安全投影；不要请求或渲染 draft/internal ID。
- 敏感字段（email、token、credential、digest、身份资料）不写 localStorage/sessionStorage，不进 URL，不进日志。
- 一次性 access token 只在内存中使用，展示一次后即清除。

## 6. W3 建站

- 编辑器区块类型来自 block registry；未知类型必须 fail-closed 显示“不支持的区块”。
- 保存草稿、预览、发布必须走统一 API；不得前端伪造 release。
- 响应式 Token 是否参与渲染以实际渲染器为准；`UNVERIFIED` 时不得宣称支持。
- 键盘 Tab 顺序、对齐参考线、任意嵌套拖放应按真实组件能力实现，不可只做静态演示。

## 7. 设计目标

界面应面向正式商业产品，而非工程演示后台。要求：信息层级清晰、状态语义准确、空态有引导、错误可恢复、操作有反馈、视觉与商户/平台/买家三端统一。

## 8. 验收

完成页面后按 `12_FRONTEND_ACCEPTANCE_TEST_PLAN.md` 逐项自测；没有运行证据不得标记 PASS。
