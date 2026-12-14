# 12 前端验收测试计划

本计划供网页版 AI 或独立前端团队在**获得相应环境授权后**执行。当前 `GCOS-FRONTEND-HANDOFF-PACKAGE-001` 只完成只读审计与契约交付，不执行新的浏览器 E2E、不启动生产资源、不改动数据库或业务源码。计划中的 `PASS` 必须附带可复核证据；仅有源码或本交接包不能升级为运行态 `PASS`。

## 1. 适用范围与判定口径

### 1.1 覆盖对象

- 77 个页面：逐页见 `02_ROUTE_AND_PAGE_MANIFEST.csv`。
- 276 个后端 operation / 247 个 OpenAPI path：见 `03_API_CONTRACT.json` 与 `03_API_CONTRACT.yaml`。
- 1,911 行 DTO 字段字典：见 `evidence/DTO_FIELD_DICTIONARY.csv`。
- 201 行页面—API 依赖：见 `08_PAGE_API_MAPPING.csv`。
- 90 个去重错误码：见 `evidence/error_codes_raw.json` 与 `11_ERROR_AND_EXCEPTION_CATALOG.md`。
- 11 项未完成能力：见 `evidence/UNFINISHED_CAPABILITIES.md`。

### 1.2 证据等级

| 等级 | 含义 | 可否标为验收通过 |
| --- | --- | --- |
| `SOURCE_EXTRACTED_RUNTIME_UNVERIFIED` | 仅由源码静态提取，本交接包未运行验证 | 否，只能作为实现依据 |
| `PHASE24_ISOLATED_PG16_PASS` | Phase24 隔离虚构数据、真实 PG16 下通过 | 隔离环境内可通过；不得宣称商业发布就绪 |
| `RESTART_PERSISTENCE_PASS` | 重启后关键事实仍可读 | 仅覆盖已明确列出的实体 |
| `MOCK_ONLY` / `NOOP` / `INTERNAL_SIMULATION` | 模拟投递、模拟支付或空操作 | 不得标记为真实成功 |
| `BLOCKED` / `BLOCKED_MIGRATION_0043` / `BLOCKED_EXTERNAL` | 缺少授权、Migration 或外部依赖 | 否，必须展示解除条件 |
| `UNVERIFIED` | 文档或源码未给出可核对依据 | 否 |

### 1.3 环境前置

```text
Web:       http://127.0.0.1:3000
API:       http://127.0.0.1:3102
Web 构建： API_UPSTREAM=http://127.0.0.1:3102
隔离 API： NODE_ENV=development
           MOCK_PAYMENT_ENABLED=true
           MFA_ENFORCEMENT_MODE=shadow
           AUTH_TOKEN_SIMULATION_DELIVERY=true
隔离 DB：  gcos_phase8_e2e_pg16_rt_001
隔离 Redis:127.0.0.1:16379
```

未设置 `API_UPSTREAM` 时，Next.js 构建产物会固化默认 `http://localhost:3001`，导致公开页 500；任何页面测试前必须先核对构建参数。

禁止把隔离 Mock、虚构数据、模拟邮件令牌当成真实资金、真实身份或真实送达。生产 DB、Migration 0028/0042/0043 Up/Down、真实 Provider、真实资金、真实通知、在线 cutover 与商业 MFA enforce 均不在本计划授权内。

## 2. 静态契约验收（Tier A）

| 用例 | 操作 | 通过标准 | 证据 |
| --- | --- | --- | --- |
| A-01 | 解析 `03_API_CONTRACT.json` | OpenAPI `3.0.3`，247 paths、276 operations、87 schemas | 解析日志与统计输出 |
| A-02 | 读取 `03_API_CONTRACT.yaml` | 与 JSON 版 path/operation 数一致 | diff 或统计日志 |
| A-03 | 读取 `02_ROUTE_AND_PAGE_MANIFEST.csv` | 77 行；每行有路由、角色、API、源码定位 | CSV 校验输出 |
| A-04 | 读取 `08_PAGE_API_MAPPING.csv` | 201 行；API Path 以 `/api/v1` 或契约声明路径为准 | CSV 校验输出 |
| A-05 | 读取 `evidence/DTO_FIELD_DICTIONARY.csv` | 1,911 行；无空字段含义；敏感字段有标记 | CSV 校验输出 |
| A-06 | 读取 `evidence/RBAC_PAGE_MATRIX.csv` | 77 行；角色、凭据、后端强制点齐全 | CSV 校验输出 |
| A-07 | 读取 `MANIFEST.sha256` | 所有非清单交付文件逐文件哈希一致 | 校验命令输出 |
| A-08 | 校验生成类型 | `generated-types/dto-types.ts` 可被 TypeScript 解析 | typecheck 日志 |
| A-09 | 校验错误码 | shared 18 + API 81，去重 90 | 统计输出 |
| A-10 | 契约一致性抽查 | 任意 10 个页面映射的 method/path 可在 OpenAPI 中找到 | 抽查表 |

静态契约验收只证明交接包内部一致，不证明 API 可运行。

## 3. 页面路由与渲染验收（Tier B）

对 `02_ROUTE_AND_PAGE_MANIFEST.csv` 的 77 个页面逐页执行。

| 用例 | 覆盖 | 通过标准 |
| --- | --- | --- |
| B-01 | 未登录访问受保护页 | 跳对应登录页或返回 401 视图；不泄露内部数据 |
| B-02 | 已登录访问许可页 | 页面标题、Shell、导航、主内容区完整，无未处理异常 |
| B-03 | 加载态 | 首屏有 skeleton/spinner，不出现“加载中…”永久占位 |
| B-04 | 空数据态 | 说明为何为空并给出下一步动作；不是空白页 |
| B-05 | 错误态 | 显示错误文案、`request_id`、`retryable` 与重试入口 |
| B-06 | 权限不足态 | 隐藏或禁用越权操作；不提示资源是否存在 |
| B-07 | 成功反馈 | 写操作后有 inline/toast 反馈；Mock 标注 `MOCK_ONLY` |
| B-08 | 页面跳转 | 清单中的“页面跳转关系”可点击到达，无死链 |
| B-09 | 公开投影 | `/s/**`、`/w/**`、`/{locale}/**` 不暴露 draft、内部 ID、tenantId |
| B-10 | 路由动态段 | 非法 ID/slug 返回 404 或安全错误态，不抛出原始异常 |
| B-11 | 浏览器控制台 | 无未处理 JS 异常；Next.js `redirect()` 的 throw 需单独识别，不误判 |
| B-12 | 截图证据 | desktop/tablet/mobile 三断点各一张，命名含路由与状态 |

## 4. API 对接验收（Tier C）

| 用例 | 操作 | 通过标准 |
| --- | --- | --- |
| C-01 | 使用 `requestApi()` 调用成功 GET | 返回 `{ ok:true, data, request_id }` |
| C-02 | 调用失败请求 | 返回 `{ ok:false, error:{ code, message, request_id, retryable } }` |
| C-03 | 请求头 | `content-type: application/json`、`credentials: include`、`cache: no-store` |
| C-04 | 错误码映射 | 按 `11_ERROR_AND_EXCEPTION_CATALOG.md` 分类，不统一显示“操作失败” |
| C-05 | `request_id` 透传 | 错误页和排障日志使用同一 `request_id`，不生成本地伪 ID |
| C-06 | 429 处理 | 指数退避或明确提示；不无限重试 |
| C-07 | 409 处理 | 重新拉取权威状态后按后端提示重试；不本地推进状态 |
| C-08 | 422 处理 | 显示具体业务前置条件；不绕过冻结规则 |
| C-09 | 网络异常 | `NETWORK_ERROR` / `MALFORMED_RESPONSE` 可恢复，保留 request_id |
| C-10 | 同源代理 | 浏览器网络面板请求进入 `/api/v1/**`，无直连后端端口 |

## 5. 认证、RBAC 与 CSRF 验收（Tier D）

| 用例 | 角色/凭据 | 通过标准 |
| --- | --- | --- |
| D-01 | 商户后台 | `gcos_session` 生效；`GET /auth/me` 决定菜单与操作 |
| D-02 | 平台后台 | `gcos_platform_session` 生效；与商户 cookie 不互通 |
| D-03 | `MERCHANT_OWNER` | 可使用 owner-only 操作 |
| D-04 | `MERCHANT_STAFF` | 只有 READ/CREATE/UPDATE/PUBLISH/REVIEW 入口 |
| D-05 | `MERCHANT_FINANCE` | 只有 READ/SETTLEMENT_READ/SETTLEMENT_REQUEST 入口 |
| D-06 | `PLATFORM_VIEWER` | 所有写入口不可见；后端同时返回 403 |
| D-07 | `PLATFORM_SUPPORT` | 无 `platform:refund:resolve` 入口；后端拒绝 resolve |
| D-08 | Buyer 写请求 | 带 `x-csrf-token`；缺 token 返回 `BUYER_CSRF_INVALID` |
| D-09 | Quote 历史 | Bearer 凭据只在内存，不进 URL/localStorage |
| D-10 | MFA shadow | 界面不声称商业 MFA 已强制；Step-up 以服务端响应为准 |
| D-11 | 会话过期 | 401 后清视图态并跳对应登录页 |
| D-12 | 租户伪造 | 请求体中的 `tenantId`、`buyerId`、内部 `orderId` 不改变服务端授权结果 |

前端隐藏按钮不构成安全边界；每个负向用例都必须同时核对后端 401/403/404 结果。

## 6. 表单、DTO 与幂等验收（Tier E）

| 用例 | 操作 | 通过标准 |
| --- | --- | --- |
| E-01 | 必填字段清空 | 前端提示与 DTO `@IsNotEmpty` / `@IsDefined` 一致 |
| E-02 | 枚举字段输入非法值 | 阻止提交或由后端返回 `VALIDATION_ERROR` |
| E-03 | 长度/格式 | email、URL、slug、period、token 等格式与 DTO 一致 |
| E-04 | 金额与币种 | 前端只显示服务端返回值；不得本地计算手续费或结算额 |
| E-05 | 重复提交 | 按钮禁用；服务端幂等冲突显示为冲突态 |
| E-06 | 文件上传 | 状态来自服务端；不把 `pending/quarantined/scanning/failed` 显示为可用 |
| E-07 | W3 draft 保存 | block props 名称与 registry 一致；未知类型显示“不支持的区块” |
| E-08 | 敏感字段 | token、digest、身份资料不进入 URL、localStorage、sessionStorage 或日志 |

## 7. 业务流程与 CRUD 验收（Tier F）

每条流程必须记录请求序列、HTTP 状态、`request_id`、关键响应字段、截图与结论。

| 用例 | 流程 | 当前允许结论 |
| --- | --- | --- |
| F-01 | 商户登录 → 建店 → 公开店铺 | 隔离 PG16 可通过；不得用虚构数据证明商业发布 |
| F-02 | 创建商品 → 绑定文件 → 发布 → 公开目录 | ClamAV 未真实扫描时不得显示“安全可用” |
| F-03 | 买家浏览 → 购物车恢复 | 购物车恢复可 PASS；身份绑定链 401 必须保留 BLOCKED |
| F-04 | Checkout → 订单 → Mock 支付 | 只可显示 `MOCK_ONLY`，不得称真实资金成功 |
| F-05 | 数字权益 → 下载链接 | entitlement 可读；下载凭据有时效 |
| F-06 | 买家订单履约视图 | 服务履约空数组 + `BLOCKED_MIGRATION_0043` 不得显示“已完成” |
| F-07 | 退款申请 | 当前 422 为冻结语义正确行为；不得改前端绕过 |
| F-08 | 团队邀请 | 创建/接受/成员列表可验证；通知为 `SUPPRESSED`/模拟 |
| F-09 | 财务审批 | 申请/决策/读取可验证；无 Ledger 写入 |
| F-10 | Period Lock | 锁定后可验证；解锁与锁定后全写入口未完整验证 |
| F-11 | Ops Ticket | 仅创建/列表可验证；完整状态机未 E2E |
| F-12 | Dispute | 需 CSRF；完整状态机与审计未 E2E |
| F-13 | W3 模板 gallery/detail/公开页 | 可验证；导入/编辑按 Phase23 继承证据，D2 全矩阵未重跑 |
| F-14 | W3 保存草稿 → 发布 → 公开访问 | immutable release 不得可编辑；草稿与发布视图必须区分 |
| F-15 | 平台商户管理 | 只使用已授权隔离数据；真实 KYC/KYB 与 Provider onboarding BLOCKED |

## 8. 持久化与重启验收（Tier G）

| 用例 | 方法 | 通过标准 |
| --- | --- | --- |
| G-01 | 写后读 | 使用真实 API 写入后立即读取，字段一致 |
| G-02 | 重启后读 | 重启隔离 API，重新读同一资源 |
| G-03 | 团队邀请 | invitations / members 保留关键事实 |
| G-04 | 财务治理 | approval / period_state 保留关键事实 |
| G-05 | Ticket / Dispute | 读取链路 200 但空数组只记 `LINK_ALIVE`，不记 PASS |
| G-06 | memory 默认 | Ops/Outbox/AccountLifecycle/Fulfillment/MerchantEntityBinding 默认 memory，不得显示“已持久化” |
| G-07 | Migration | 0028/0042/0043 未执行状态如实显示；不得在 UI 中伪造已具备能力 |
| G-08 | ClamAV | 无真实扫描环境时状态为 `BLOCKED_EXTERNAL`，不显示 clean |

## 9. 响应式与视觉验收（Tier H）

断点：桌面 `1440×900`、平板 `768×1024`、移动 `390×844`。

| 用例 | 通过标准 |
| --- | --- |
| H-01 | 三断点下主内容不被裁切，表格可横向滚动或卡片化 |
| H-02 | 商户/平台 Shell 导航可展开/收起，方向指示与状态一致 |
| H-03 | 长订单号、金额、错误文案不破坏布局 |
| H-04 | 表单标签、帮助文字、错误提示在小屏可读 |
| H-05 | W3 编辑器工具栏在窄屏不遮挡画布 |
| H-06 | 公开店铺和公开网站首屏有明确品牌层级和 CTA |
| H-07 | 颜色、间距、字号与统一设计 Token 一致 |
| H-08 | 每个断点保留截图，文件名含路由、断点、状态 |

## 10. 浏览器 E2E 验收（Tier I）

推荐执行顺序：

```text
商户登录 → 建店 → 商品发布 → W3 模板导入/草稿/发布 → 公开店铺浏览
→ 买家 session → 购物车恢复 → Checkout → Mock 支付 → 数字权益下载
→ 买家履约视图 → 退款负向 422 → 平台登录 → 商户与订单治理
→ 团队邀请 → 财务审批 → Period Lock → 重启后关键事实读取
```

E2E 判定：

- `PASS`：全流程 HTTP 状态、页面状态、关键字段、持久化与截图均满足预期。
- `PARTIAL`：主链通过，但存在明确 BLOCKED 子链。
- `BLOCKED`：缺少授权、Migration、Provider 或外部服务，不可通过前端伪装。
- `FAIL`：与契约不符、出现未处理异常或越权成功。

## 11. 安全与隐私验收（Tier J）

| 用例 | 通过标准 |
| --- | --- |
| J-01 | 公开端点只返回安全投影，无 draft/internal ID |
| J-02 | 跨租户资源返回 404/403，前端不渲染另一租户数据 |
| J-03 | 一次性 token 仅内存展示一次，刷新后不可复用 |
| J-04 | 浏览器存储无 cookie 之外的敏感认证信息 |
| J-05 | 日志与网络面板无 email digest、token、身份资料明文 |
| J-06 | 错误态不暴露 SQL、堆栈、内部 object key |
| J-07 | 文件上传状态严格取服务端事实 |
| J-08 | 高风险操作由服务端 Step-up 结果驱动 |

## 12. 完成标准

一套页面或流程只有在以下条件全部满足时才能标记 `PASS`：

1. 对应页面路由与 API 映射来自本交接包，不自制契约。
2. 静态契约校验通过。
3. 浏览器实测通过，有三断点截图。
4. 请求/响应证据含 HTTP 状态与 `request_id`。
5. 负向用例覆盖 401、403、404、409、422、429 中与该页面相关的项。
6. `Mock / Memory / NOOP / INTERNAL_SIMULATION / BLOCKED` 如实标注。
7. 未完成能力未被前端伪装为完成。
8. 最终判定与 `evidence/UNFINISHED_CAPABILITIES.md` 不冲突。

未满足时按实际情况标为 `PARTIAL`、`BLOCKED`、`FAIL` 或 `UNVERIFIED`，不得为了提高完成率改写状态语义。
