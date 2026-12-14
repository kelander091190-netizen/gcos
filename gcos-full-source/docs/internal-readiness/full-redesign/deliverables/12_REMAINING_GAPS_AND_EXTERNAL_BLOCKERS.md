# GCOS 未完成项与外部阻塞登记

- 交付物：12 / 13
- 原则：如实登记，不用 `PARTIAL` / `NOT_VERIFIED` / `BLOCKED_*` 冒充 `DONE`

---

## 1. 外部依赖阻塞（BLOCKED_EXTERNAL）

| 编号 | 项 | 当前事实 | 需要什么 |
|---|---|---|---|
| EXT-FR-01 | Airwallex / 任一 Provider 真实能力 | `PENDING_PROVIDER_CONFIRMATION`、Sandbox `NOT_EXECUTED_NO_CREDENTIALS` | Sandbox 凭据、书面能力矩阵、合同 |
| EXT-FR-02 | 真实支付 / 退款 / 清算 | 全链路 Mock，无真实资金移动 | Provider 合同 + KYB + 法律税务 + 单独授权 |
| EXT-FR-03 | Corridor 与费率 | 未确认 | 持牌机构与通道协议 |
| EXT-FR-04 | 生产邮件 / 通知外发 | 未启用 | 生产邮件服务与授权 |
| EXT-FR-05 | 真实 KYC/KYB / UBO 核验 | 仅内部模拟与状态展示 | 合规服务商与授权 |
| EXT-FR-06 | Webhook / 对账真实文件 | 未接真实源 | Provider webhook 与对账文件授权 |

---

## 2. 授权阻塞（BLOCKED_AUTHORIZATION）

| 编号 | 项 | 状态 |
|---|---|---|
| AUTH-FR-01 | 生产 DB 写入 | 未授权 |
| AUTH-FR-02 | V2 migration control table 回填 | 未授权；本轮只读，未写 |
| AUTH-FR-03 | 生产 cutover（OPS_PERSISTENCE_MODE=postgres 等） | 未授权，默认 memory |
| AUTH-FR-04 | 商业 MFA enforce | 未授权，当前 shadow |
| AUTH-FR-05 | 生产部署 / 线上发布 | 未授权 |
| AUTH-FR-06 | 真实 Provider 接入 | 未授权 |

---

## 3. 本轮内部缺口（PASS_WITH_GAPS 如实披露）

| 编号 | 缺口 | 影响 | 处置 |
|---|---|---|---|
| GAP-FR-01 | 验收使用虚构演示账号，非真实身份用户 | 不等于真实用户验收 | 维持 `AUTHENTICATED_USER_ACCEPTANCE: PASS_ISOLATED_FICTIONAL` |
| GAP-FR-02 | `/platform/users`、`/roles`、`/settings` 演示账号被 RBAC 拒绝 | 这 3 个页面的 UI 细节未在本次浏览器验收中展开 | 保持拒绝行为；不为了提高覆盖率而授予权限 |
| GAP-FR-03 | `/contact` 为重定向页，截图脚本记为 1 项 Uncaught | 61 页捕获 60 成功 | 目标 `/zh/contact` 成功；已在交付物 10 披露 |
| GAP-FR-04 | 136 条 PRD Requirement 矩阵本轮未重算 | 严格完成率仍为 51/136 = 37.5% | 本轮是前端重构，不改变 PRD 状态口径 |
| GAP-FR-05 | W3 高级键盘 tab-order 与部分高级交互仍有历史缺口 | 不影响本轮模板展示 | 沿用 Phase 18 `PASS_WITH_GAPS` 结论 |
| GAP-FR-06 | V2 控制表历史差异（19 项）仍存在 | 只读差异，未写控制表 | 保持既有披露 |
| GAP-FR-07 | 演示退款/争议/工单仍为空态 | 这是真实业务状态，不是 UI 缺陷 | 不伪造数据 |
| GAP-FR-08 | 桌面预览启用 `MOCK_PAYMENT_ENABLED=true` | 仅本机隔离环境；生产未启用 | 页面黄色警示条保留 |

---

## 4. 不冒充完成的项

- 官网 62 个链接已重写到正式路由，但其中 `pricing/about/insights/docs` 统一指向 `/zh/help`，属于**导航可达**，不等于这些独立栏目已实现。
- 商户后台 18 模块与平台后台 17 模块均有真实页面和 API 接线；部分模块在当前演示租户下为空数据，状态为 `READY_BUT_NO_DATA`，不是 `DONE_FOR_BUSINESS`。
- Shadow DOM 中的原版官网是视觉复刻，不含原站业务逻辑、旧数据层或资金模型。

---

`COMMERCIAL_RELEASE: NOT_READY`
`REAL_FUNDS: NOT_AUTHORIZED`
`PRODUCTION_DEPLOYMENT: NOT_AUTHORIZED`
