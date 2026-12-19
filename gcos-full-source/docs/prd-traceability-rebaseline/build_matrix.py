#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
GCOS-PRD-POST-PHASE123-TRACEABILITY-REBASELINE-001
Canonical traceability data builder. Reads the authoritative original-audit
matrix_136.json and produces current_traceability.json with 20 fields per ID.

Read-only with respect to source code. Percentages are recomputed from this
JSON by build_reports.py; no subjective estimation.
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "docs" / "prd-audit" / "matrix_136.json"
OUT = Path(__file__).resolve().parent / "data" / "current_traceability.json"

STATUS_NAME = {
    "A": "COMPLETE_AND_ACCEPTED",
    "B": "IMPLEMENTED_NOT_FULLY_VERIFIED",
    "C": "PARTIALLY_IMPLEMENTED",
    "D": "MOCK_ONLY",
    "E": "NOT_IMPLEMENTED",
    "F": "EXTERNALLY_BLOCKED",
    "G": "DEFERRED",
}

# Current-priority override per v2.2 section 0.3 (P0-A..P0-F / P0.5 / P1 / P2).
def priority_for(rid):
    n = rid.split("-")
    fam, num = n[0], int(n[1])
    table = {
        "AUTH": {1:"P0-A",2:"P0-A",3:"P0-A",4:"P0-A",5:"P0-A",6:"P0-A",7:"P0-A",8:"P1"},
        "TEN": {1:"P0-A",2:"P0-A",3:"P0-A",4:"P0-A",5:"P0-A",6:"P0-A",7:"P1"},
        "ONB": {1:"P0-A",2:"P0-A",3:"P0-A",4:"P0-A",5:"P1"},
        "STORE": {1:"P0-B",2:"P0-B",3:"P0.5",4:"P0-B",5:"P1",6:"P1",7:"P1",8:"P0-B"},
        "CAT": {1:"P0-B",2:"P0-B",3:"P0-B",4:"P0-B",5:"P0-B",6:"P0.5",7:"P0.5",8:"P1(DEC-006不做)",9:"P0-B"},
        "BUY": {1:"P0-C",2:"P0-C",3:"P0-C",4:"P0-C",5:"P0-C",6:"P0-C",7:"P0-C",8:"P0-C",9:"P0-C",10:"P1"},
        "ORD": {1:"P0-E",2:"P0-E",3:"P0-E",4:"P0-E",5:"P0.5",6:"P0-E",7:"P1",8:"P0-E",9:"P0-F",10:"P0-F"},
        "FEE": {1:"P0-D",2:"P0-D",3:"P0-D",4:"P0-D",5:"P0-D",6:"P0-D",7:"P1"},
        "PAY": {1:"P0-D",2:"P0-D",3:"P0-D",4:"P0-D",5:"P0-D",6:"P0-D",7:"P0-D",8:"P0-F",9:"P0-F",10:"P0-D",11:"P0-D",12:"P0-D",13:"P0-D",14:"P0-D"},
        "FIN": {1:"P0-F",2:"P0-F",3:"P0-F",4:"P0-F",5:"P1",6:"P0-F"},
        "SUB": {1:"P0(待澄清0.3)",2:"P0(待澄清0.3)",3:"P1",4:"P0(待澄清0.3)"},
        "USAGE": {1:"P0.5(待澄清)",2:"P1",3:"P1"},
        "FILE": {1:"P0-E",2:"P0-E",3:"P0-E",4:"P0-E",5:"P0-E",6:"P1",7:"P0-E"},
        "NOT": {1:"P0-E",2:"P0-E",3:"P1"},
        "SUP": {1:"P1",2:"P0-F",3:"P1"},
        "CMS": {1:"P0.5",2:"P0.5",3:"P0.5"},
        "ADM": {1:"P0-A",2:"P0-A",3:"P0-A",4:"P0-D",5:"P0-A",6:"P0-A",7:"P0-A"},
        "GEO": {1:"P0(0.5 corridor)",2:"P1",3:"P0(0.5 corridor)",4:"P0(0.5 corridor)",5:"P0(0.5 corridor)",6:"P1"},
        "SEC": {1:"P0",2:"P0",3:"P0",4:"P0",5:"P0",6:"P0",7:"P1"},
        "OPS": {1:"P0",2:"P0",3:"P1",4:"P0",5:"P1",6:"P1"},
        "AN": {1:"P1",2:"P1",3:"P1"},
    }
    return table[fam][num]

# Current-status overrides with evidence-based rationale. Only IDs with new
# Phase1/2/3 evidence are overridden; all others keep the original-audit status.
OVERRIDES = {
    "AUTH-001": ("A", "Phase1", "P1报告§2: 注册单事务建user+tenant+membership+session, scrypt, consent版本/语言/时间, 重复邮箱不枚举; 合并测试与冻结基线PASS。原C→A"),
    "AUTH-002": ("B", "Phase1", "P1报告§2: 一次性令牌(32B摘要存储/30min/单次/FOR UPDATE)+限流+防枚举+审计齐全; 真实邮件投递未接→非A。原E→B"),
    "AUTH-003": ("B", "Phase1", "P1报告§2: 登录/登出/me+rate-limit+Secure/HttpOnly/SameSite+7d绝对寿命+全设备撤销; 但refresh令牌轮换/重用检测、闲置超时未实现→B。【冲突登记: 原审计矩阵=A, P1报告'审计时'=C, P1本轮=B; 本矩阵原审计状态列取A(matrix_136.json权威), 当前取B(严格复核)】"),
    "AUTH-004": ("B", "Phase1", "P1报告§2: RFC6238 TOTP+AES-256-GCM种子加密+8个单次恢复码+确认/校验; 平台强制MFA门禁未接线(platform_user↔app_user映射需决策)→B。P2提交只读调查, 未实施"),
    "AUTH-005": ("B", "Phase1", "P1报告§2: 重置令牌(摘要/30min/单次)+成功后撤销全部会话+审计; 真实邮件未接→B。原E→B"),
    "AUTH-007": ("B", "Phase1", "P1报告§2: 登录失败5次/15min锁定+全设备撤销+平台状态变更+安全事件审计; 限制用户可见状态说明和申诉入口未实现→B。原C→B"),
    "ONB-001": ("B", "Phase1", "P1报告§2: 草稿保存/提交校验(legalName+country必填)+公开/敏感分离(sensitive_ref引用); 0030运行态P2已补, 但真实审核数据链未验证→B。原C→B"),
    "ONB-003": ("B", "Phase1", "P1报告§2: 独立provider状态对象(8态/来源/更新时间)+双闸门能力检查(未approved+enabled一律DENY)+display-only声明; 真实Provider未接→B。原C→B"),
    "ONB-004": ("A", "Phase1+2+3", "P1骨架(B)→P2服务端接线(发布changeStatus前+Quote create插入前双闸门, 14 tests, 报告判A)→P3 HTTP+PG16运行态验收(allowed发布成功, restricted/prohibited/review/缺/未知Forbidden, Quote同类闸门, 表缺失fail-closed)。证据链完整→A。原C→A"),
    "ONB-005": ("B", "Phase1", "P1报告§2: 申诉+审核人分离校验+append-only事件; 运行态PG16未验证→B。原C→B"),
    "FIN-003": ("B", "Phase2+3", "P2: ReconciliationService接write adapter(read接0024只读fail-closed), 源码接线报告判A; P3: Tenant scope开案运行态PASS(OPEN/TENANT/diff=100), 但Platform scope因缺可登录平台财务角色BLOCKED, 真实Provider三方对账未接。按商业闭环严格口径主状态B(实现+部分运行态, 完整三方对账未完成)"),
    "FIN-006": ("B", "Phase2+3", "P2: 差异case只调gcos_financial_open_reconciliation SECURITY DEFINER不改历史账本; P3: Tenant scope开案运行态PASS, 负金额CHECK拒绝, Platform scope BLOCKED。独立升级流程未运营化→B"),
    "NOT-002": ("C", "Phase2+3", "P2: 0031 FILE CREATION ONLY+PG source/relay实现+13 tests; P3: 0031 PG16 Up/Down/Up PASS, Worker跨进程PG16验收(claim/fencing/dead-letter/去重/重启恢复)完整; 但API→PG Outbox enqueue仍未完成(API侧in-memory), ops_outbox_entry未启用RLS/FORCE→明确功能缺口, 主状态C。原B→C"),
}

# Phase mapping for the 20 Phase-1 requirements + Phase2/3 touched items.
PHASE1_IDS = {
    "AUTH-001":"P1: C→A(注册单事务+consent+防枚举)","AUTH-002":"P1: E→B(邮件验证令牌, 真实投递未接)",
    "AUTH-003":"P1: →B(rate-limit+全设备撤销; refresh轮换/闲置超时缺)","AUTH-004":"P1: E→B(TOTP+恢复码, 强制MFA待决策)",
    "AUTH-005":"P1: E→B(重置令牌, 真实邮件未接)","AUTH-006":"P1: C→C(profile可改, 邮箱变更验证未实现)",
    "AUTH-007":"P1: C→B(锁定+全设备撤销+安全审计)","AUTH-008":"P1: E→E(P1, 法务保留规则待决策)",
    "ONB-001":"P1: C→B(草稿/提交校验+公开敏感分离)","ONB-002":"P1: B→B(8态状态机+append-only, 运行态未验)",
    "ONB-003":"P1: C→B(provider状态对象+双闸门, 真实Provider未接)","ONB-004":"P1: C→B(类别策略4态+fail-closed单测, 未接publish/checkout)",
    "ONB-005":"P1: C→B(申诉+审核人分离, 运行态未验)",
    "SEC-001":"P1: B→B(缺陷登记册+静态门禁)","SEC-002":"P1: B→B(double-submit CSRF+部分force-MFA, 既有写路径未覆盖)",
    "SEC-003":"P1: B→B(安全头+静态测试, SSRF/DAST未做)","SEC-004":"P1: B→B(数据目录+禁记断言, 密钥轮换未落地)",
    "SEC-005":"P1: B→B(审计字段完整性+append-only, SIEM未接)","SEC-006":"P1: B→B(数据目录骨架, 导出NOT_SUPPORTED)",
    "SEC-007":"P1: B→B(锁定+滥用骨架, 无独立评分引擎)",
}
PHASE2_IDS = {
    "ONB-004":"P2: B→A(服务端双闸门接线+14 tests; 运行态留P3)",
    "FIN-003":"P2: ReconciliationService+read/write adapter接线; 差异工作台前端B",
    "FIN-006":"P2: 开案只走SECURITY DEFINER, 不改历史账本",
    "NOT-002":"P2: 0031 FILE CREATION ONLY+PG source/relay+13 tests",
    "ADM-004":"P2: capability registry仍无(grep=0), 保持D",
    "AUTH-004":"P2: 仅只读调查(AUTH004_PLATFORM_MFA_IDENTITY_MAPPING_INVESTIGATION.md), 未实施",
}
PHASE3_IDS = {
    "BUY-004":"P3: HTTP+PG16运行态(Quote零费用→Checkout 200→order GC-20261206-00A807B2→履约桥接; 幂等重放不重复建单)",
    "BUY-005":"P3: 同上Checkout D-7冻结路径运行态验收","BUY-006":"P3: 同上 requestHashV2/resultDigest 冻结语义运行态确认",
    "BUY-007":"P3: 同上","BUY-008":"P3: 同上",
    "ORD-001":"P3: 订单→履约桥接/quote_order_binding PG16直查; 历史97订单权益97/97",
    "STORE-001":"P3: HTTP store创建/发布(is_public=true)运行态","STORE-002":"P3: 浏览器E2E公开店铺/s/[slug] API 200展示商品",
    "CAT-001":"P3: 商品发布类别闸门HTTP验收(allowed成功/禁止类Forbidden)","CAT-002":"P3: 同上",
    "ONB-004":"P3: A确认(发布+Quote双闸门HTTP+PG16运行态, 表缺失fail-closed)",
    "FIN-003":"P3: Tenant scope开案运行态PASS; Platform scope BLOCKED(隔离集群缺可登录财务角色)",
    "FIN-006":"P3: 负金额CHECK拒绝+Tenant开案; Platform scope BLOCKED",
    "NOT-002":"P3: 0031 PG16 Up/Down/Up+Worker跨进程PG16验收; API→PG入队未完成→C",
    "PAY-008":"P3: Refund→Ledger新数据端到端未验证(历史14单14/14关联订单但journal 0/14为R2前mock)→保持B",
    "FEE-006":"P3: 退款费用冲回新数据端到端未做→保持B",
    "TEN-006":"P3: 跨租户负向(商户B读商户A商品→PRODUCT_NOT_FOUND)运行态; 核心表RLS FORCE true/true",
    "SEC-002":"P3: rate-limit冷启动修复(lazyConnect false), 平台后台商户session 401边界浏览器E2E",
}
E2E_IDS = {
    "AUTH-003":"P3浏览器E2E: 商户登录API 201→跳转/dashboard(业务断言非500/未停留login)",
    "STORE-002":"P3浏览器E2E: 公开店铺/s/phase3-runtime-store API 200展示在售商品",
    "BUY-001":"P3浏览器E2E: 公开浏览/商品展示路径200",
    "ADM-001":"P3浏览器E2E: 平台后台与商户后台独立cookie域, 商户访问平台API 401隔离",
}

FOUNDER_DECISION_IDS = {
    "AUTH-004":"是(平台强制MFA: platform_user↔app_user是否共享因子, 强制范围)",
    "AUTH-008":"是(P1数据导出/账户关闭的法定保留规则)",
    "ONB-004":"是(restricted类别存量交易政策需创始人裁决; 本矩阵不改现有fail-closed)",
    "NOT-002":"是(API→PG Outbox enqueue接线需单独授权, 本任务禁止擅自接线)",
    "SUB-001":"是(PRD 0.3按量计费降级口径澄清)","SUB-002":"是(同上)","SUB-004":"是(同上)",
    "USAGE-001":"是(PRD 0.3计量降级口径澄清)",
    "GEO-001":"是(首发corridor决策, PRD 0.5)","GEO-003":"是(同上)","GEO-004":"是(同上)","GEO-005":"是(同上)",
    "PAY-006":"是(Provider合同/签名文档/密钥轮换)","PAY-013":"是(Provider合同+书面批准+corridor)",
    "FEE-001":"否(零费用冻结语义, 解禁需产品决策)",
}

def migration_of(code):
    import re
    return ", ".join(sorted(set(re.findall(r"00\d{2}_[a-z0-9_]+\.sql", code or "")))) or "见原审计(无显式00xx标注)"

def build():
    rows = json.loads(SRC.read_text(encoding="utf-8"))
    out = []
    for r in rows:
        rid = r["id"]
        orig = r["status"][0]
        cur, src, rationale = OVERRIDES.get(rid, (orig, "未变", "原审计判定; Phase1/2/3无改变该需求状态的新证据, 保持原状态。"))
        mig = migration_of(r.get("code"))
        out.append({
            "requirement_id": rid,
            "prd_section": f"PRD v2.2 L{r['line']} / {r['title']}",
            "current_priority": priority_for(rid),
            "original_status": orig,
            "current_status": cur,
            "phase1_mapping": PHASE1_IDS.get(rid, "—(Phase1未涉及)"),
            "phase2_mapping": PHASE2_IDS.get(rid, "—(Phase2未涉及)"),
            "phase3_mapping": PHASE3_IDS.get(rid, "—(Phase3未涉及)"),
            "code_path": r.get("code", ""),
            "migration": mig,
            "unit_test": r.get("test", ""),
            "integration_test": ("Phase3 HTTP+PG16运行态链; " if rid in PHASE3_IDS else "") + r.get("accept", ""),
            "runtime_evidence": ("P3: 专用隔离库gcos_phase3_runtime_integration_001, PG16; " if rid in PHASE3_IDS else "") + r.get("accept", ""),
            "browser_e2e": E2E_IDS.get(rid, "—(无该需求的浏览器E2E证据)"),
            "security_acceptance": ("P1/P2/P3安全静态与边界测试; " if rid in PHASE1_IDS or rid in PHASE2_IDS else "") + ("冻结语义保持" if "冻结" in (r.get("reason") or "") else "见验收证据"),
            "external_dependency": ("Provider合同/资金/合规" if r["status"][0] in ("F",) else "无硬外部依赖(内部可推进)"),
            "remaining_gap": rationale if rid in OVERRIDES else r.get("reason", ""),
            "next_action": r.get("next", ""),
            "founder_decision": FOUNDER_DECISION_IDS.get(rid, "否"),
            "evidence_path": "docs/prd-traceability-rebaseline/data/current_traceability.json; docs/internal-platform-completion/GCOS_PHASE1_AUTH_ONB_SEC_FINAL_REPORT.md, GCOS_PHASE2_FINAL_REPORT.md, GCOS_PHASE3_RUNTIME_INTEGRATION_FINAL_REPORT.md",
            "_status_source": src,
            "_status_rationale": rationale,
        })
    return out

if __name__ == "__main__":
    data = build()
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    import collections
    c = collections.Counter(x["current_status"] for x in data)
    print("WROTE", OUT, "records", len(data))
    print("CURRENT", dict(sorted(c.items())))
