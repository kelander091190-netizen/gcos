"""Batch 01: 16 official reports (full text) + decision consistency check."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from export_lib import *

REPORTS = [
    "PHASE27_IMPLEMENTATION_REPORT.md",
    "PHASE27_FINAL_READINESS_DECISION.md",
    "PHASE27_CHANGED_FILES.md",
    "PHASE27_BACKUP_RESTORE_REPORT.md",
    "PHASE27_W3_READONLY_ANALYSIS.md",
    "PHASE27_COMPONENT_SYSTEM_REPORT.md",
    "PHASE27_DRAG_DROP_REPORT.md",
    "PHASE27_RESPONSIVE_REPORT.md",
    "PHASE27_PERSISTENCE_AUTOSAVE_REPORT.md",
    "PHASE27_VERSION_RELEASE_REPORT.md",
    "PHASE27_TEMPLATE_CENTER_REPORT.md",
    "PHASE27_ACCESSIBILITY_REPORT.md",
    "PHASE27_BROWSER_ACCEPTANCE.md",
    "PHASE27_TEST_QUALITY_REPORT.md",
    "PHASE27_SECURITY_REGRESSION.md",
    "PHASE27_NEXT_PHASE_HANDOFF.md",
]

out_dir = DESK / "01_BATCH_OFFICIAL_REPORTS"
src_dir = out_dir / "SOURCE_FILES"
src_dir.mkdir(parents=True, exist_ok=True)

header = (
    "================================================================================\n"
    "GCOS PHASE27 CHAT AUDIT — BATCH 01: OFFICIAL REPORTS (FULL TEXT)\n"
    "Task: GCOS-PHASE27-CHAT-AUDIT-MATERIAL-EXPORT-001\n"
    "Source: GCOS_WORKSPACE_20261127/docs/internal-readiness/phase27/\n"
    "Rule: full original text, no summary, no rewriting, PARTIAL/BLOCKED/NOT_IMPLEMENTED kept.\n"
    f"Exported: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}\n"
    "================================================================================\n\n"
)

sections = []
meta_rows = []
found = missing = 0
for i, name in enumerate(REPORTS, 1):
    p = P27 / name
    if not p.exists():
        sections.append(f"### REPORT {i:02d}: {name}\nSTATUS: NOT_FOUND\nFILE_PATH: {p.as_posix()}\n\n")
        meta_rows.append(f"{name}\tNOT_FOUND")
        missing += 1
        continue
    copy(p, src_dir / name)
    sections.append(file_meta_block(p, f"REPORT {i:02d}/16: {name}"))
    meta_rows.append(
        f"{name}\tOK\t{size(p)}\t{mtime(p)}\t{sha256(p)}"
    )
    found += 1

# Decision consistency check across reports
decision = read_text(P27 / "PHASE27_FINAL_READINESS_DECISION.md")
checks = [
    ("PARTIAL present in decision", "PARTIAL" in decision),
    ("NOT_IMPLEMENTED present in decision", "NOT_IMPLEMENTED" in decision),
    ("BLOCKED_EXTERNAL present in decision", "BLOCKED_EXTERNAL" in decision),
    ("COMMERCIAL_READINESS: NOT_READY stated", "NOT_READY" in decision),
    ("ENGINEERING_GATE: PASS stated", "ENGINEERING_GATE: PASS" in decision),
]
consistency = "\n".join(f"  [{'OK' if ok else 'MISSING'}] {label}" for label, ok in checks)

tail = (
    "\n================================================================================\n"
    "BATCH 01 INTEGRITY / CONSISTENCY NOTES\n"
    "================================================================================\n"
    f"Reports found: {found}/16; missing: {missing}\n"
    "Decision-vs-reports consistency check (automated keyword presence in final decision):\n"
    f"{consistency}\n\n"
    "Note: ChatGPT should verify semantic consistency manually. Automated check only\n"
    "confirms that status tokens appear in the final decision file; it does not prove\n"
    "that every individual report agrees. No report conclusion was modified.\n"
    "Metadata table (name\tstatus\tsize\tmtime\tsha256):\n"
    + "\n".join(meta_rows)
    + "\n"
)

parts = write_parts(out_dir, "BATCH_01_REPORTS_FULL", header, sections + [tail])
# remove any stale duplicate TXTs from a previous run
for stale in out_dir.glob("BATCH_01_REPORTS_FULL_*.txt"):
    if stale not in parts:
        stale.unlink()
print("BATCH01 parts:", [p.name for p in parts])
print("reports found:", found, "missing:", missing)
