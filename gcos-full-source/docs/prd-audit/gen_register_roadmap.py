"""Generate remaining-work register (P0-P3) and final roadmap."""
import json
from collections import Counter
from pathlib import Path

ROOT = Path(r"<AUTHORITY_WORKSPACE>")
OUT = ROOT / "docs/prd-audit"
matrix = json.loads((OUT / "matrix_136.json").read_text(encoding="utf-8"))

# Remaining work register. Each: (id, item, priority, category, dependency, evidence, note)
R = []
def add(i, item, pri, cat, dep, ev, note=""):
    R.append(dict(id=i,item=item,pri=pri,cat=cat,dep=dep,ev=ev,note=note))

# --- P0: core transaction / security / data reliability ---
add("P0-01","AUTH-002/004/005 邮箱验证、MFA、密码重置账户安全三件套","P0","内部可直接完成","无外部服务；新任务授权","源码 grep=0；functional audit F-01 类","账户安全硬缺口")
add("P0-02","F-35 0023–0027 入权威 V2 migration registry 对账","P0","需创始人决策","执行授权；不改冻结控制 SQL","POST_E/functional audit F-35","权威控制面无法表达真实状态")
add("P0-03","F-36 DEFINER 基线刷新（27/30 → 覆盖 0023–0027）","P0","需创始人决策","授权；不改冻结验收脚本","verify-definer-baseline.log","当前权限矩阵 NEEDS_VERIFICATION")
add("P0-04","PAY-006 Webhook 验签与密钥轮换","P0","外部条件阻断","Provider 合同/API/签名文档","POST_E SEC-07 FAIL；payment-internal.controller.ts:10-13","真实事件不可信，P0-A 无法无保留关闭")
add("P0-05","PAY-013 Provider Retrieve 权威证据链（P0-A 完整关闭前置）","P0","外部条件阻断","Provider 合同/API","POST_E SEC-02 PARTIAL；fail-closed adapter","BLOCKED_BY_PROVIDER_CONTRACT")
add("P0-06","FIN-003 ReconciliationService 注册 + adapter + 三方对账运行态","P0","内部可直接完成 + 部分外部","调度授权；Provider settlement 报告（外部）","financial-ledger.module.ts 未注册；SEC-08 PARTIAL","内部骨架可先做，真实对账待 Provider")
add("P0-07","SUB-001~004 SaaS 订阅与 entitlement 域","P0","需创始人决策（PRD 0.3 降级澄清）","订阅定价/账单规则；新 Migration","SUB 模块 grep=0","P0 但 0.3 称按量计费降级，需澄清口径")
add("P0-08","USAGE-001~003 资源事件计量","P0","需创始人决策（P0.5 降级澄清）","计量规则/额度；新 Migration","USAGE grep=0","同上")
add("P0-09","GCOS_M0_BASELINE_MANIFEST.md 缺失导致 verify:baseline 失败","P0","需创始人决策","授权重建基线资产","ci.yml + verify-baseline.mjs","CI 门禁不可信")
add("P0-10","GEO-001/003/004/005 首发 corridor 决策 + 国家准入政策域","P0","需创始人决策 + 外部条件","创始人 corridor 决策 + 法务/税务意见","geoPolicy grep=0；PRD 0.5 表空白","未决策则 Live fail-closed")

# --- P1: main business loops ---
add("P1-01","C/D 类部分功能补齐：ONB-002 审核运行态、ORD-005 履约 PG16、FIN-004 审批流","P1","内部可直接完成","隔离 PG16 验证授权","各 B 类测试证据","把已实现提升到可验证")
add("P1-02","NOT-001/002 通知持久化 outbox（替代内存态）","P1","内部可直接完成","新 Migration 授权","ops.notification.ts 内存 outbox","重启丢失")
add("P1-03","SUP-003 工单 SLA 升级 + NOT-002 送达日志","P1","内部可直接完成","无","ticket 状态机存在","内部运营闭环")
add("P1-04","ADM-002 KYB 资料与平台复核桥接（商户写内存/平台读 PG 脱节）","P1","内部可直接完成","依赖身份持久化已落地","0028 identity 表；functional audit F-05","状态不一致")
add("P1-05","ADM-005 独立风控 case/rule/score 骨架","P1","内部可直接完成","产品规则","platform/risk 只读","当前仅组合索引")
add("P1-06","GEO-006 FX Quote 与币种 registry（FX-001~007）","P1","需创始人决策","汇率来源/价差治理；新 Migration","fxQuote grep=0","四币种 PRD 详细规格未实现")
add("P1-07","PAY-008/FEE-006 真实退款与费用冲回","P1","外部条件阻断","Provider 退款 API + 资金授权","R2 REFUND 隔离 PASS","源码就绪，真实资金待授权")
add("P1-08","PAY-009 拒付真实事件接入","P1","外部条件阻断","Provider dispute 事件","内部 dispute 状态机存在","—")
add("P1-09","FILE-003 ClamAV 最终扫描 Worker 运行态核实","P1","外部条件阻断","ClamAV/MinIO/Redis 运行环境","scan-queue.test；F-16","文件永久 quarantine 风险")
add("P1-10","BUY-010 交易链路本地化扩展","P1","内部可直接完成","无","官网五语言已 PASS","交易链路未本地化")
add("P1-11","Web 页面/组件 E2E、Worker 行为测试、scan-core 测试缺口","P1","内部可直接完成","浏览器自动化环境","functional audit F-30/31/32；本轮仅 Edge CDP 冒烟","E2E BLOCKED 于环境")
add("P1-12","CI 门禁补 PG16/Worker/E2E 分层 job","P1","需创始人决策","运行环境授权","ci.yml 覆盖不足；F-34","—")
add("P1-13","Health ready 真实依赖探针（消除假阳性）","P1","内部可直接完成","无","health.service.ts:22-29 恒 skipped","编排器误判")

# --- P2: product completeness / UX ---
add("P2-01","CMS-001~003 官方内容管理高级工作流","P2","需创始人决策","PRD 0.3 已降级 P0.5","PRD 0.3；DEC-006","有正式延期决策")
add("P2-02","STORE-003 自定义域名","P2","需创始人决策","PRD 0.3 降级 P0.5","PRD 0.3 + v2.1 C2","有正式延期决策")
add("P2-03","CAT-006/007 委托套餐/库存、CAT-008 优惠码","P2","需创始人决策","PRD 0.3 + DEC-006","PRD 0.3；DEC-006","有正式延期决策")
add("P2-04","模板市场 UI（2 套 starter 已有，无市场浏览/发布）","P2","内部可直接完成","无","website-remediation §2 未完成 1","—")
add("P2-05","公开站点 sitemap.ts / robots.ts","P2","内部可直接完成","无","website-remediation §2 未完成 2","SEO P1 增强")
add("P2-06","PC-001~007 Creator Payout Center 展示场景","P2","外部条件阻断","Provider payout/settlement 状态","payout 仅文案/类型","无真实 payout")
add("P2-07","NOT-003 通知偏好退订、FILE-006 容量滥用保护","P2","内部可直接完成","无","无 API 证据","—")
add("P2-08","登录邮箱/密码修改、账户导出/关闭（AUTH-006/008）","P2","内部可直接完成","无","functional audit F-14 类","—")
add("P2-09","SEC-006 身份资料受控导出（当前 NOT_SUPPORTED）","P2","内部可直接完成","对象存储权限+合规确认","identity.repository.ts:444-461","—")
add("P2-10","AN 分析报表（商户经营/平台运营口径）","P2","内部可直接完成","无","merchant overview F-19 整改后","—")

# --- P3: optimization ---
add("P3-01","过时构建产物归档（约 460MB dist_pre_*/.next_pre_*）","P3","需创始人决策","POLICY-004 不删历史备份","F-37；du 统计","只确保启动入口引用正式 dist")
add("P3-02","SEC 编号冲突治理（治理语义 SEC-* vs 扫描规则 SEC-*）","P3","内部可直接完成","无","POST_E 审计发现","拆分 SCAN-SEC-* / GOV-SEC-*")
add("P3-03","Swagger 描述陈旧、merchant overview 静态清单","P3","内部可直接完成","无","functional audit F-19/21","部分已整改")
add("P3-04","Quote Access A4 未实现（设计由原子创建替代）","P3","内部可直接完成","不改冻结语义","F-22","仅登记")

# Register document
lines = ["# GCOS 剩余工作清单（GCOS-REMAINING-WORK-REGISTER）","",
         "任务：`GCOS-PRD-FULL-SCOPE-TRACEABILITY-AND-REMAINING-WORK-AUDIT-001`　基线：`GCOS_BACKUP_20261206_015053`　只读","",
         "类别说明：**内部可直接完成**（无需外部条件，仅需新任务授权+POLICY-004 备份）/ **需创始人决策**（涉及优先级澄清、corridor、基线资产、调度环境）/ **外部条件阻断**（Provider/合同/资金/法务/运行环境）。","",
         "## P0 — 影响核心交易、安全或数据可靠性","",
         "| ID | 工作项 | 类别 | 前置依赖 | 证据 | 备注 |","|---|---|---|---|---|---|"]
for pri,title in [("P0","P0 — 影响核心交易、安全或数据可靠性"),("P1","P1 — 影响主要业务闭环"),("P2","P2 — 影响产品完整性和用户体验"),("P3","P3 — 优化和后续增强")]:
    if pri!="P0":
        lines += ["", f"## {title}", "", "| ID | 工作项 | 类别 | 前置依赖 | 证据 | 备注 |","|---|---|---|---|---|---|"]
    for r in R:
        if r["pri"]==pri:
            lines.append("| "+" | ".join([r["id"],r["item"],r["cat"],r["dep"],r["ev"],r["note"]])+" |")
lines += ["", "## 统计汇总","", "| 优先级 | 项数 | 内部可直接完成 | 需创始人决策 | 外部条件阻断 |","|---|---:|---:|---:|---:|"]
for pri in "P0P1P2P3":
    rs=[r for r in R if r["pri"]==pri]
    cc=Counter("内部" if "内部" in r["cat"] else ("创始人" if "创始人" in r["cat"] else "外部") for r in rs)
    lines.append(f"| {pri} | {len(rs)} | {cc['内部']} | {cc['创始人']} | {cc['外部']} |")
lines.append(f"| **合计** | **{len(R)}** | | | |")
(OUT/"GCOS-REMAINING-WORK-REGISTER.md").write_text("\n".join(lines),encoding="utf-8")
print("REGISTER written",len(R),"items")

# Roadmap
road = """# GCOS 最终剩余工作路线图（GCOS-FINAL-REMAINING-ROADMAP）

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
"""
(OUT/"GCOS-FINAL-REMAINING-ROADMAP.md").write_text(road,encoding="utf-8")
print("ROADMAP written",len(road.splitlines()),"lines")
