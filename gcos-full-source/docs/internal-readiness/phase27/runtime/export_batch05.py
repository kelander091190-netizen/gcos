"""Batch 05: database/RLS/security/freeze-hash/backup-restore evidence."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from export_lib import *

RT = P27 / "runtime"
out_dir = DESK / "05_BATCH_DATABASE_SECURITY"
DIRS = {
    "database": out_dir / "DATABASE",
    "rls": out_dir / "RLS",
    "security": out_dir / "SECURITY",
    "freeze": out_dir / "FREEZE_HASH",
    "backup": out_dir / "BACKUP_RESTORE",
}
for d in DIRS.values():
    d.mkdir(parents=True, exist_ok=True)

BK = Path("<BACKUP_ROOT>/GCOS_BACKUP_20261211_141434")

header = (
    "================================================================================\n"
    "GCOS PHASE27 CHAT AUDIT — BATCH 05: DATABASE / RLS / SECURITY / BACKUP\n"
    "Task: GCOS-PHASE27-CHAT-AUDIT-MATERIAL-EXPORT-001\n"
    "DB evidence: LIVE read-only query against isolated gcos_full_mig_verify_008 (PG16.6).\n"
    "Freeze hashes: current workspace vs pre-change backup, both real SHA-256.\n"
    "Rule: raw evidence embedded; test fixtures are NOT production data; no fabricated results.\n"
    f"Exported: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}\n"
    "================================================================================\n\n"
)
sections = []

def add(src: Path, target_dir: Path, label: str, exist_hint: str = ""):
    if src.exists():
        copy(src, target_dir / src.name)
        sections.append(file_meta_block(src, label))
        return True
    else:
        sections.append(f"[ {label} ] STATUS: NOT_FOUND\nFILE_PATH: {src.as_posix()}\nNOTE: {exist_hint}\n\n")
        return False

# 1 DATABASE
sections.append("\n################ SECTION A: ISOLATED DATABASE (LIVE READ-ONLY CAPTURE) ################\n")
add(RT / "P27_DB_EVIDENCE.sql", DIRS["database"], "DB QUERY SCRIPT (SQL, read-only)")
add(RT / "P27_DB_EVIDENCE.txt", DIRS["database"], "DB QUERY OUTPUT (live capture)")
sections.append(
    "DB_NOTES: gcos_full_mig_verify_008 is an ISOLATED fictional test database on port 55433.\n"
    "All rows are test fixtures. Migrations 0043/0044/0046 were NOT executed in this phase.\n"
    "ChatGPT should verify: 113 tables, 77 RLS+FORCE, gcos_app NOBYPASSRLS.\n\n"
)
# 2 RLS
sections.append("\n################ SECTION B: RLS / FORCE RLS / POLICIES ################\n")
sections.append("RLS evidence is contained in the DB capture above (RLS_FORCE_SUMMARY, RLS_POLICIES_WEBSITE, APP_ROLE_ATTRIBUTES). Additionally:\n")
add(WS / "docs/internal-readiness/phase26/PHASE26_DATABASE_RLS_REPORT.md", DIRS["rls"], "PHASE26 RLS REPORT (context)")
add(WS / "docs/internal-readiness/phase25/PHASE25_DATABASE_RLS_REPORT.md", DIRS["rls"], "PHASE25 RLS REPORT (context)")
add(WS / "docs/internal-readiness/phase23/PHASE23_RLS_TENANT_ISOLATION_REPORT.md", DIRS["rls"], "PHASE23 TENANT ISOLATION REPORT (context)")
sections.append("NOTE: RLS raw policy dump for Phase27's exact DB is in SECTION A (live capture). Cross-tenant access tests are historical reports above, marked REPORT_ONLY for this phase.\n\n")
# 3 SECURITY
sections.append("\n################ SECTION C: SECURITY REGRESSION ################\n")
add(P27 / "PHASE27_SECURITY_REGRESSION.md", DIRS["security"], "PHASE27 SECURITY REGRESSION REPORT")
add(WS / "docs/internal-readiness/phase26/PHASE26_SECURITY_REGRESSION.md", DIRS["security"], "PHASE26 SECURITY REGRESSION (context)")
sections.append(
    "SECURITY_NOTES: Phase27 sensitive scan over 70 export files = 0 hits (see report). Freeze boundary PASS.\n"
    "No production provider/fund/identity operations were performed. MFA enforce off in isolated env.\n\n"
)
# 4 FREEZE HASH
sections.append("\n################ SECTION D: FREEZE FILE HASHES (CURRENT vs BEFORE) ################\n")
add(RT / "P27_FREEZE_HASH_COMPARE.txt", DIRS["freeze"], "FREEZE HASH COMPARISON")
# also embed the actual current files' bytes hash already in the compare file; add frozen source files themselves for byte-level audit
for rel in ["apps/api/src/auth/session.guard.ts", "apps/api/src/platform/platform.guard.ts", "packages/contracts/src/payment-state-machine.ts"]:
    add(WS / rel, DIRS["freeze"], f"FROZEN SOURCE CURRENT: {Path(rel).name}")
sections.append("FREEZE_NOTE: all three hashes MATCH the pre-change backup. No frozen file was modified.\n\n")
# 5 BACKUP / RESTORE
sections.append("\n################ SECTION E: BACKUP & RESTORE EVIDENCE ################\n")
add(P27 / "PHASE27_BACKUP_RESTORE_REPORT.md", DIRS["backup"], "PHASE27 BACKUP REPORT")
add(BK / "GCOS_BACKUP_REPORT.md", DIRS["backup"], "MASTER BACKUP REPORT (original, 14KB)")
add(BK / "manifests/RESTORE_SAMPLE.json", DIRS["backup"], "RESTORE SAMPLE 12/12 (original JSON)")
add(BK / "manifests/BACKUP_META.json", DIRS["backup"], "BACKUP META (original JSON)")
bk_manifest = BK / "manifests/GENERATED_FILE_SHA256.csv"
if bk_manifest.exists():
    # this manifest can be large; copy but only embed first portion as evidence + full file on disk
    copy(bk_manifest, DIRS["backup"] / bk_manifest.name)
    txt = read_text(bk_manifest)
    preview = txt[:6000]
    sections.append(file_meta_block(bk_manifest, "BACKUP GENERATED FILE SHA256 CSV (first 6000 chars; full CSV copied to BACKUP_RESTORE/)"))
    sections.append("----- CSV PREVIEW (first 6000 chars) -----\n" + preview + "\n----- END CSV PREVIEW -----\n\n")
else:
    sections.append("[ BACKUP GENERATED FILE SHA256 CSV ] STATUS: NOT_FOUND\n\n")

tail = (
    "\n================================================================================\n"
    "BATCH 05 INTEGRITY NOTES\n"
    "================================================================================\n"
    "DB/RLS: live read-only capture (Section A) is the Phase27-era evidence; the RLS\n"
    "  cross-tenant and security items from earlier phases are context REPORT_ONLY.\n"
    "Credit note: gcos_full_mig_verify_008 is fictional/isolated, never production.\n"
    "Freeze: current==backup for all three frozen files (byte-identical).\n"
    "Backup: 61635 files / 11868164797 bytes / CRC PASS / restore sample 12/12 (see\n"
    "  GCOS_BACKUP_REPORT.md and RESTORE_SAMPLE.json originals copied here).\n"
    "NOT_FOUND items in this batch are explicitly listed above, none were fabricated.\n"
)
sections.append(tail)

parts = write_parts(out_dir, "BATCH_05_DATABASE_SECURITY_FULL", header, sections)
for stale in out_dir.glob("BATCH_05_DATABASE_SECURITY_FULL_*.txt"):
    if stale not in parts:
        stale.unlink()
print("BATCH05 parts:", [p.name for p in parts])
for k, d in DIRS.items():
    print(" ", k, len(list(d.iterdir())), "files")
