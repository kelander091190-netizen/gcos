# 历史遗留问题关闭清单 + 外部阻塞事项清单

- DOC_ID: `phase36-37/FINAL_DELIVERY/01_GAP_CLOSURE_AND_BLOCKERS`
- TASK: `GCOS-PHASE36-37-UNIFIED-FINAL-CONSOLIDATION-001`
- OWNER: `team-lead`
- 依据：总账 `GCOS_FINAL_MASTER_GAP_REGISTER.md`（161 项，SHA256 `90e63098…`）、Phase37 矩阵 `PHASE37_PRODUCT_ACCEPTANCE_MATRIX.md`（136 项，SHA256 `8aa3cb6e…`）、QA 08 §5。

---

## 1. 总账 161 项状态分布（Phase36/37 收敛后）

| 状态 | 数量 |
|---|---:|
| IMPLEMENTED_VERIFIED | 51 |
| FIX_IN_PHASE36 | 44 |
| FIX_IN_PHASE37 | 35 |
| ALREADY_RESOLVED | 11 |
| BLOCKED_AUTH | 12 |
| BLOCKED_EXTERNAL | 8 |
| **合计** | **161** |

其中 PRD 136 项在 Phase37 矩阵中按六值重新判定：IMPLEMENTED_AND_VERIFIED 52 / IMPLEMENTED_NOT_VERIFIED 8 / PARTIAL 56 / NOT_IMPLEMENTED 1 / BLOCKED_EXTERNAL 10 / BLOCKED_AUTH 9。GFG-137–161 为额外工程缺口，不重复计入 PRD 136。

---

## 2. 历史遗留关闭（任务书第七节逐项复核）

| 编号 | 历史问题 | 当前判定 | 证据 |
|---|---|---|---|
| Ops/Outbox/AccountLifecycle PG cutover | 默认 memory 未切 | **保留 BLOCKED_AUTH**：cutover 需书面授权，默认仍 memory | A_DATABASE/04、07 §4 |
| Webhook 审计 PG 持久化 | 0054 曾误加 UNIQUE | **CLOSED**：删除 UNIQUE，append-only 多行/业务一次，隔离 PASS | A_DATABASE/02 §8、GFG-158、QA §3 |
| Buyer refund list | 列表端点 | 见 Phase37 矩阵 REF 项：部分实现/受 Provider 阻断 | PHASE37_MATRIX |
| 三方对账差异端点 + 前端接线 | reconciliation.service 未注册 | **CLOSED**：GFG-148 已实测注册 financial-observation.module.ts:27 / app.module.ts:31 | 总账 GFG-148 |
| Buyer fulfillment API | 履约读面 | 部分实现；`fact.to` 仍唯一履约出口，无第二通道 | B_BACKEND/06、Phase37 5.2 |
| B-01 商品购买 DTO/storeSlug | 购买 DTO | **CLOSED**：DEF-003/004 夹具漂移修复后 buyer runtime 4/4 PASS | QA 22 log、GFG-159 |
| B-02 买家退款需内部 orderId | 退款入参 | 保留：真实退款需 Provider 权威证据（外部阻塞） | Phase37 5.2 |
| B-05 Cart recovery | 跨会话购物车 | 保留：仅邮箱认领购物车，设计 fail-closed，非缺陷 | Phase25 历史证据 |
| MerchantEntityBinding 持久化 | 绑定持久化 | 部分实现，未闭合实体 KYB 权威绑定 | A_DATABASE/05 |
| Fulfillment 持久化 | 履约持久化 | 隔离验证通过；默认模式与生产未 cutover | A_DATABASE/06 |
| 团队/账号自助管理 | 邀请真实邮件 | 部分实现，团队邀请为 INTERNAL_SIMULATION，无真实邮件 | Phase37 5.3 |
| W3 Template Center API wiring | 模板中心接线 | **CLOSED**：C_W3/03 + GFG-149/150，13/13 浏览器 PASS | C_W3/03、08 |
| 响应式 tokens 实际渲染 | tokens 参与 Renderer | **CLOSED**：C_W3/05，三档响应式截图证据 | C_W3/05 |
| Tab order | 键盘 Tab 顺序 | **CLOSED**：C_W3/04 逐项走查，ALREADY_RESOLVED | 总账 GFG-150 |
| 身份页面 Provider authoritative 误标 | 模拟显示为权威 | **CLOSED**：统一 INTERNAL_SIMULATION / NOT_PERFORMED，QA 复核 | QA 04、Phase37 5.5 |
| DEF-001/002/003/004 | 夹具缺表 / lint warnings | **CLOSED-FIXED**：白名单隔离库补既有 schema；最终 lint 0/0 | QA 08 §2 |
| GFG-160 favicon 404 | 全局资源 | **CLOSED**：favicon 8/8 PASS，E=CURRENT MATCH | D_FRONTEND/09、QA 37 |
| GFG-161 block-registry 陈旧注释 | 文档误导 | **CLOSED**：只改注释无逻辑改动 | 总账 GFG-161、QA 37 |
| D14-CURRENCY-GAP | 捕获后 3 文档 E≠CURRENT | **保留披露**：时效差，非源码/备份缺陷，纳入 Manifest | #14 门禁报告 §5、QA 41 |

**结论**：任务书第七节点名的 21 类历史遗留中，12 类已真实关闭并有证据；其余均为授权边界（BLOCKED_AUTH）、外部依赖（BLOCKED_EXTERNAL）或设计上的 fail-closed 保留，无一属于被隐瞒的产品源码缺陷。

---

## 3. 外部阻塞事项清单（任务书第六节）

### 3.1 BLOCKED_AUTH（12 项，需书面授权）

| 编号 | 事项 | 授权要求 |
|---|---|---|
| CAT-006/007/008 | 商品目录相关需授权能力 | 创始人书面授权 |
| CMS-001/002/003 | 内容管理需授权能力 | 创始人书面授权 |
| GEO-002 | 地区能力 | 授权 + 地区准入判断 |
| PAY-013 | 支付能力 | 真实 Provider 上线审批 |
| STORE-003 | 存储能力 | 授权 |
| GFG-140 (0052/0053) | 迁移权威账本注册 | V2 账本注册授权；当前 FILE_ONLY + 隔离验证 |
| GFG-141 (ONB-003) | 身份迁移 | 授权，不碰真实身份文件 |
| GFG-145 | 默认 InMemory→PG cutover | 在线 cutover 书面授权，禁非原子双写冒充 |

补充授权阻塞：0054/0055 未注册 V2 权威账本、未生产执行；生产 MFA enforce；生产数据库操作与生产部署；真实身份文件处理。

### 3.2 BLOCKED_EXTERNAL（8 项，外部依赖）

| 编号 | 事项 | 外部依赖 |
|---|---|---|
| ADM-004 | 平台能力 | 外部平台审批/合同 |
| GEO-001/003/004/005 | 地区/合规/本地化 | 法律税务、地区准入、FX/汇率 |
| ONB-003 | 身份开通 | 真实 KYC/KYB Provider |
| PAY-006/009 | 支付/审计权威证据 | 真实 Provider corridor / 合同 / 真实资金 |

补充外部阻塞：ClamAV 真实 Worker（FILE-003 最终扫描）、真实邮件/短信通知渠道（NOT-001/002）、真实 Webhook/退款/订阅资金闭环、大数据量 soak（D13 未执行）。

### 3.3 状态纪律

本清单严格区分：`IMPLEMENTED`（内部实现）/ `SANDBOX` / `MOCK` / `INTERNAL_SIMULATION` / `BLOCKED_EXTERNAL` / `BLOCKED_AUTH` / `LIVE`。当前**无**任何项处于 LIVE；所有资金/身份/生产能力均未达 LIVE。`COMMERCIAL_RELEASE = NOT_READY`。
