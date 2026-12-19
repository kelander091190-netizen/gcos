"""Read-only evidence scanner for PRD traceability audit.
For each PRD requirement, collect candidate code/test/report evidence paths.
Does NOT judge status — only gathers paths for human/agent verification.
"""
import json, os, re
from pathlib import Path

ROOT = Path(r"<AUTHORITY_WORKSPACE>")
reqs = json.loads((ROOT / "docs/prd-audit/prd_requirements.json").read_text(encoding="utf-8"))

# Build file index (source + tests only, exclude build artifacts and node_modules)
SKIP = {"node_modules", ".next", ".next_pre_final_20261204", "dist",
        "dist_pre_final_20261204", "dist_pre_consolidated_20261205",
        "dist_pre_consolidated_2_20261205", "dist_pre_consolidated_3_20261205",
        "dist_pre_p0a_r1_20261205"}
files = []
for dirpath, dirnames, filenames in os.walk(ROOT):
    dirnames[:] = [d for d in dirnames if d not in SKIP]
    for fn in filenames:
        if fn.endswith((".ts", ".tsx", ".sql", ".md")):
            p = Path(dirpath) / fn
            rel = str(p.relative_to(ROOT)).replace("\\", "/")
            files.append(rel)

# keyword map: prefix -> likely module dirs / name tokens
PREFIX_MODULES = {
    "AUTH": ["auth", "identity", "platform"],
    "TEN": ["auth", "tenant", "platform", "db"],
    "ONB": ["identity", "merchant", "platform", "ops"],
    "STORE": ["store", "website", "merchant"],
    "CAT": ["product", "files"],
    "BUY": ["buyer", "cart", "quote", "order", "product"],
    "ORD": ["order", "fulfillment", "files", "refund"],
    "FEE": ["quote", "financial-ledger", "order"],
    "PAY": ["payment-intake", "refund", "webhook", "platform"],
    "FIN": ["financial-ledger", "recon", "platform"],
    "SUB": ["subscription", "platform", "entitlement"],
    "USAGE": ["usage", "metering", "platform"],
    "FILE": ["files", "scan-core", "worker"],
    "NOT": ["ops", "notification", "worker"],
    "SUP": ["ops", "support", "ticket"],
    "CMS": ["website", "cms", "platform"],
    "ADM": ["platform", "ops", "admin"],
    "GEO": ["platform", "geo", "policy"],
    "SEC": ["common", "auth", "db", "files", "middleware"],
    "OPS": ["infrastructure", "scripts", "health"],
    "AN": ["ops", "platform", "report"],
}

def title_tokens(title):
    # keep meaningful ascii tokens + Chinese chunks
    toks = re.findall(r"[A-Za-z][A-Za-z0-9_-]{2,}", title)
    return [t.lower() for t in toks if t.lower() not in {"and","the","for","with","api","sso"}]

out = []
for r in reqs:
    rid = r["id"]; prefix = rid.split("-")[0]
    mods = PREFIX_MODULES.get(prefix, [])
    toks = title_tokens(r["title"])
    src_hits, test_hits = [], []
    for rel in files:
        low = rel.lower()
        mod_match = any(("/" + m + "/") in low or low.startswith(m + "/") for m in mods)
        tok_match = any(t in low for t in toks)
        is_test = ".test." in rel or "/tests/" in rel or rel.startswith("tests/")
        if mod_match and (tok_match or prefix.lower() in low):
            (test_hits if is_test else src_hits).append(rel)
    out.append({**r, "src": sorted(set(src_hits))[:12], "test": sorted(set(test_hits))[:12]})

(ROOT / "docs/prd-audit/evidence_map.json").write_text(
    json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
print("SCANNED", len(files), "files;", len(out), "requirements")
for r in out:
    print(f"{r['id']:10} {r['priority']:4} src={len(r['src']):2} test={len(r['test']):2}  {r['title']}")
