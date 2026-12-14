# GCOS 最终剩余工作路线图（GCOS-FINAL-REMAINING-ROADMAP）

任务：`GCOS-PRD-FULL-SCOPE-TRACEABILITY-AND-REMAINING-WORK-AUDIT-001`　基线：`GCOS_BACKUP_20261206_015053`

## 路线原则

1. **最短路径**：可安全并行的工作合并为同一批次，减少重复授权、备份与验收轮次。
2. **边界优先**：每批次开始前按 POLICY-004 完成一次正式完整代码备份（同一连续任务原则上只建一份）。
3. **冻结不动**：PAY-SM / PAY-EI / Ledger v1 / Refund R2 / Buyer Checkout / Phase 3.1 E / P0-A 语义不改；新能力走独立 bounded context + 新 Migration。
4. **外部硬 Gate 不冒进**：真实 Provider、资金、KYC/KYB、生产部署仅在创始人授权 + 合同闭合后启动。
5. **证据驱动**：每批次以"源码→测试→隔离 PG16→构建"闭环验收，不把 Mock/内存态当真实能力。

## 批次 0：创始人决策前置（不写代码，可与批次 1 并行论证）

- D-A：确认 SUB/USAGE 的 P0 与 PRD 0.3"按量计费降级"的口径冲突（P0-07/08）。
- D-B：确认首发 corridor（GCOS/Provider 签约主体、商户国、买家国、垂直品类、四币种、费用模型）（P0-10，PRD 0.5 空白）。
- D-C：授权 F-35/F-36 权威 registry 与 DEFINER 基线对账（P0-02/03）。
- D-D：授权重建 `GCOS_M0_BASELINE_MANIFEST.md`（P0-09）。
- D-E：Provider 合同/API/Webhook 签名/KYB 合规的法律与安全审查启动（P0-04/05）。

## 批次 1：账户安全 + 治理基线（内部，可立即授权；无外部依赖）

合并 P0-01、P0-09：邮箱验证/MFA/密码重置 + 基线 manifest 重建。
- 验收：auth 三件套 API + 测试；verify:baseline PASS；全量测试/构建 PASS。
- 与批次 2/3 完全并行（不同 bounded context）。

## 批次 2：内部运营闭环补强（内部，可与批次 1/3 并行）

合并 P1-01~05、P1-10、P1-13、P2-01~05、P2-07~10：
- C 类升 B：ONB 审核运行态、ORD-005 履约 PG16、FIN-004 审批流。
- 通知 outbox PG 持久化、工单 SLA、KYB 平台桥接、风控 case 骨架。
- 官网/模板市场/sitemap/robots、交易链路 i18n、账户设置、身份导出、分析报表。
- Health ready 真探针。
- 新 Migration 统一在一批次内设计，减少迁移轮次。
- 验收：隔离 PG16 生命周期 + 全量测试 + 构建 + 浏览器冒烟。

## 批次 3：权威控制面对账（内部治理，可与批次 1/2 并行；需 D-C 授权）

合并 P0-02、P0-03、P3-01（仅证据归档，不删历史）：
- 0023–0027 独立扩展 registry 对账；DEFINER 新验收脚本；过时构建产物只做引用核对。
- 验收：状态可表达、权限矩阵不再是 NEEDS_VERIFICATION（在不改冻结脚本前提下）。

## 批次 4：测试与 CI 门禁补强（内部，依赖批次 1–3 产物；需 D-D 与运行环境授权）

合并 P1-11、P1-12：Web 页面/组件测试、Worker 行为测试、scan-core 包测试、CI 分层 job（PG16/Worker/E2E）。
- 与批次 2 部分重叠，放在其后以复用已补齐页面。

## 批次 5：外部条件闭合（硬 Gate，全部需创始人授权 + Provider 合同）

按依赖顺序：
1. Provider 合同/API/资质映射（PMF-001~006、SEC-03/06） → 解 P0-04/05。
2. Webhook 验签 + P0-A 权威回查 → 关闭 P0-A 无保留 PASS 前置。
3. 真实支付/退款/结算（PAY-013/008、FEE-006） → 需 corridor（D-B）。
4. 真实 KYC/KYB Provider（ONB-003、GEO-003）。
5. 邮件/短信 transport（NOT-001/002）、ClamAV Worker 运行态（FILE-003）。
6. LTP 首笔真实交易 + Commercial Pilot Exit（PRD 附录 M）。
7. 生产迁移/部署 + M8 Go/No-Go。

## 最短路径估计

- 批次 0（决策）：可与批次 1 并行，不占用工程时间。
- 批次 1/2/3（内部）：三组可安全并行，一次授权、一次备份、一次统一回归。
- 批次 4：依赖 1–3 产物，单独一轮。
- 批次 5：完全受外部合同/授权节奏支配，不与内部批次并行承诺时间。

**结论**：内部可独立完成并验收的 A 类提升约集中在批次 1–4；真正的商业化上线差距在批次 5 的外部硬 Gate，不能以内部代码完成推导为 READY。
