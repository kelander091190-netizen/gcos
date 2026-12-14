# 07_REMAINING_GAP_AND_REMEDIATION_REGISTER.md

- 任务：GCOS-PLATFORM-INTEGRATION-AND-CAPABILITY-CLOSURE-001
- 基线 HEAD：1d5b58cda493
- 依据：8 板块盘点 + 本轮实施 + 此前独立审计整改（05_AUDIT_REMEDIATION_REPORT.md）

---

## 1. 本轮已修复（真实代码变更，非报告）

| # | 缺口 | 来源 | 处置 | 验证 |
|---|---|---|---|---|
| 1 | TEN-007 资格信任客户端事实 | 审计整改轮 | fail-closed UNVERIFIED / NO_AUTHORITATIVE_SOURCE | HTTP 21/21 |
| 2 | TEN-007 SHA256 冒充已记录申请 | 审计整改轮 | NOT_IMPLEMENTED / persisted:false | HTTP 21/21 |
| 3 | ORD-007 信任客户端订单事实 | 审计整改轮 | 仅 path orderNo，UNVERIFIED / fact.to | HTTP 21/21 |
| 4 | NOT-003 假持久化/假拦截 | 审计整改轮 | IN_MEMORY_PROCESS_LOCAL / NOT_WIRED | HTTP 21/21 |
| 5 | FEE-007 非法输入 500 / store 缺 Injectable / 非法 category 201 / 退订时间戳 | HTTP 实测 | 全部修复 | HTTP 21/21 |
| 6 | 7 项 API 契约错位（前端 404） | B_API §5 | 本轮前端 API_PATHS 改正确 platform 路径 | 本轮前端回归 |
| 7 | 买家店铺 CATALOG 假数据 | C_FRONTEND | 本轮改真实 `/public/stores/:slug/products` | 本轮前端回归 |
| 8 | 商品编辑 mock-data 404 | C_FRONTEND | 本轮改真实商品 API + 错误态 | 本轮前端回归 |
| 9 | FeeSnapshot adapter 未接线 | D_DATABASE §7 | 本轮加 fail-closed mode，默认 memory | 本轮 fees 测试 |
| 10 | W3 robots/sitemap 缺失 | E_W3 | 本轮新增 route handler | 本轮前端回归 |

---

## 2. 仍为 PARTIAL / NOT_IMPLEMENTED（如实保留）

| 项 | 状态 | 原因 | 阻塞类型 |
|---|---|---|---|
| 买家支付页金额硬编码 amount="299.00" | 未修 | 后端权威查询 `/public/orders/:orderNo/query` 需 accessToken，页面只有 orderNo；需凭证传递产品设计 | **设计决策**（列阻塞，不伪造） |
| SimpleTablePageView cfg.stats 静态 | 未修 | 表格行真实但 stats 静态，需后端统计端点 | 内部可补（需真实聚合 API） |
| 死链 support/tickets 列表 → 新建页 | 未修 | 工单详情链路设计未完成 | 内部可补 |
| 8 个孤儿配置定义无页面引用 | 未修 | teamPage/disputesPage/financePage 等，需决定是否暴露入口 | 设计决策 |
| Traffic 全板块 | NOT_IMPLEMENTED | 758 文件 traffic=0；仅"成品导入→资产入库"可复用 | 需真实平台授权（外部） |
| Social 12 项功能 | NOT_IMPLEMENTED | 91 文件全文档，SOC-1 未授权，T1-T10 是契约文档测试非业务代码 | **BLOCKED_AUTH** |
| OPS-005 灾备连续性 | 完全缺失 | 无成文 RTO/RPO 或跨区演练证据 | 需授权定义+演练 |
| 双 GUC 平台侧三套并存 | 技术债 | 0032/0038/0041/0042 旧单值、0024 financial_platform、新式 platform_ops_scope | 需新迁移（禁止本轮执行） |
| buyer_identity_link/product_category_policy/ops_outbox_entry 无 FORCE RLS | 例外 | 0017/0030/0031，部分为平台 intents 例外 | 需审计确认后授权 |

---

## 3. 需授权 cutover（默认 memory 不改）

| 项 | 现状 | 授权要求 |
|---|---|---|
| 8 项默认 memory → postgres | mode 已存在，默认 memory | 创始人明确授权在隔离 PG16 环境切默认 |
| 0052/0053/0054/0055 账本注册与生产执行 | FILE_CREATION_ONLY，未注册 | 授权账本注册 + 隔离环境执行；生产执行另行授权 |
| 0043/0044/0046 Migration | 未执行 | 明确授权 |
| MFA enforce | shadow | 授权启用（当前禁止） |
| 真实 ClamAV/S3/Redis/邮件短信 | NOOP/local | 外部服务授权与凭证 |

---

## 4. 真实资金/Provider/KYB（永久冻结，除非专项授权）

- FEE-006 退款/取消费用冲回、PAY-008 部分/全额退款：真实资金冲回受 Provider 阻断（C 类）。
- USAGE-002/003 真实额度计费/账单：真实计价属资金授权。
- NOT-003 真实 EMAIL/SMS 送达：外部渠道授权。
- KYB/KYC 真实身份验证服务：未接入，merchant_review 仅摘要不保存真实身份文件。
- GCOS 不做 MoR/custody/wallet/商户可提现余额；资金由受监管 Provider 处理，GCOS 只观察状态。

---

## 5. 测试缺口（SKIP 不冒充 PASS）

| 层 | 现状 | 缺口 |
|---|---|---|
| API | 1247 pass / 200 skip | skip 为 PG/MinIO/ClamAV/BullMQ/MFA 环境相关，均有原因 |
| Web | 135/135 | 静态/单元测试，非浏览器 E2E |
| Controller HTTP | 21/21 | guard 被 stub，非生产 Guard |
| PG16 | 8/8（单独开闸凭据跑） | 常规回归仍 8 skip，如实区分 |
| 8 条 E2E | B 基本覆盖；A/C/D/F 部分；E 仅领域/Repository；G/H 未覆盖 | A-F 多数可内部补齐（需下轮实施），G/H BLOCKED_EXTERNAL + BLOCKED_AUTH |

---

## 6. 独立审计历史问题（已闭环）

ChatGPT 历轮审查问题（54/56 分类、8 项验收误判 A、PG 根因误写、EVIDENCE_INDEX 授权状态、七项 VERIFIED 不成立等）已在此前各轮修复。本轮七项 VERIFIED 撤销仍保留在 `F_QA_AUDIT/01_SEVEN_ITEMS_RECLASSIFICATION_AUDIT.md`（112d8670…），不因本轮实施回滚。

---

## 7. 边界声明

- 不会为获得更高完成率降低验收标准。
- 无法安全实现的项（支付页凭证、Traffic 真平台、Social SOC-1）明确标未完成，不伪造业务能力。
- `COMMERCIAL_RELEASE = NOT_READY` 不变。
