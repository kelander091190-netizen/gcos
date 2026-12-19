"""
Build the official-site replica template from the reference ZIP.
Pure transformation of static HTML/CSS assets — no business logic migrated.
Output is a template consumed by the Next.js React layer, which rewrites all
navigation links to authoritative GCOS routes and applies compliance-safe copy.
"""
import re, os, json

REF = "<USER_HOME>/Desktop/GCOS-Win11一键启动包/gcos/site"
OUT = "<AUTHORITY_WORKSPACE>/docs/internal-readiness/full-redesign/audit/official-template.html"

html = open(os.path.join(REF, "index.html"), encoding="utf-8").read()

# 1. Asset paths -> /official/ (served from Next.js public/official)
html = html.replace('href="assets/', 'href="/official/')
html = html.replace('src="assets/', 'src="/official/')
html = html.replace('href="style.css', 'href="/official/style.css')

# 2. Compliance-safe copy adaptation.
# The frozen boundary forbids fabricating confirmed Airwallex capability.
# Keep the platform's "does not touch principal / not MoR" semantics, but
# reframe provider statements as planned/subject-to-confirmation.
replacements = {
    "资金由香港持牌金融机构空中云汇清算，平台全程不碰商户本金。":
        "资金清算由持牌支付机构承担（能力以 Sandbox 与合同确认为准），平台全程不碰商户本金。",
    "香港主体合规运营，资金由香港持牌金融机构空中云汇清算，平台全程不碰商户本金。":
        "香港主体合规运营，资金清算由持牌支付机构承担（能力以 Sandbox 与合同确认为准），平台全程不碰商户本金。",
    "买家在空中云汇官方收银台付款，卡片资料不经手平台，货款结算清晰可查。":
        "买家在持牌支付机构官方收银台付款，卡片资料不经手平台，货款结算清晰可查（支付能力逐项确认后启用）。",
    "空中云汇持牌清算": "持牌机构清算（待确认）",
    "全球收款": "全球收款能力",
    "空中云汇官方收银台": "持牌机构官方收银台",
    "空中云汇全球收单引擎": "持牌机构收单引擎",
    "多币种账户 · 空中云汇清算": "多币种账户 · 清算示意",
    "资金由香港持牌金融机构空中云汇清算，平台不碰本金": "资金由持牌机构清算（待确认），平台不碰本金",
    "每笔款项与结算记录可追溯": "每笔款项与结算记录可追溯（演示）",
}
for k, v in replacements.items():
    html = html.replace(k, v)

# 3. Mark all demo figures explicitly (the original mockup uses illustrative numbers).
# Add a machine-readable marker rather than rewriting every number.
html = html.replace('<div class="site theme-light v2-site">',
                    '<div class="site theme-light v2-site" data-gcos-official-replica="true" data-demo="true">')

open(OUT, "w", encoding="utf-8").write(html)
print("template bytes:", len(html.encode("utf-8")))
print("external assets:", sorted(set(re.findall(r'(?:src|href)="(/official/[^"]+)"', html))))
print("anchor count:", len(re.findall(r'<a\s', html)))
print("svg count:", html.count('<svg'))
