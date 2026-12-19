"""Batch 02: full unified diffs + new sources + before/after sources with required headers."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from export_lib import *

# 12 modified files: (workspace-rel-path, diff-filename-in-phase27-diff-dir)
MODIFIED = [
    ("apps/web/src/lib/w3/render.tsx", "apps_web_src_lib_w3_render.tsx.diff"),
    ("apps/web/src/lib/w3/session.ts", "apps_web_src_lib_w3_session.ts.diff"),
    ("apps/web/src/lib/w3/api.ts", "apps_web_src_lib_w3_api.ts.diff"),
    ("apps/web/src/lib/api-client.ts", "apps_web_src_lib_api-client.ts.diff"),
    ("apps/web/src/components/w3/EditorApp.tsx", "apps_web_src_components_w3_EditorApp.tsx.diff"),
    ("apps/web/src/components/w3/TopBar.tsx", "apps_web_src_components_w3_TopBar.tsx.diff"),
    ("apps/web/src/components/w3/Chrome.tsx", "apps_web_src_components_w3_Chrome.tsx.diff"),
    ("apps/web/src/components/w3/PublicSite.tsx", "apps_web_src_components_w3_PublicSite.tsx.diff"),
    ("apps/web/src/app/(buyer)/w/[slug]/page.tsx", "apps_web_src_app_(buyer)_w_[slug]_page.tsx.diff"),
    ("apps/web/src/app/(buyer)/w/[slug]/[pageSlug]/page.tsx", "apps_web_src_app_(buyer)_w_[slug]_[pageSlug]_page.tsx.diff"),
    ("apps/web/src/app/dashboard/website/editor/[pageId]/publish/page.tsx", "apps_web_src_app_dashboard_website_editor_[pageId]_publish_page.tsx.diff"),
    ("apps/web/src/app/dashboard/website/templates/page.tsx", "apps_web_src_app_dashboard_website_templates_page.tsx.diff"),
]
NEW_FILES = [
    "apps/web/src/lib/w3/responsive.ts",
    "apps/web/src/lib/w3/release-view.ts",
    "apps/web/src/components/w3/PublicSiteResponsive.tsx",
    "apps/web/src/lib/w3/__tests__/phase27-productization.test.ts",
    "apps/web/vitest.config.ts",
]

out_dir = DESK / "02_BATCH_SOURCE_DIFF"
d_dir = out_dir / "DIFF"
n_dir = out_dir / "NEW_SOURCE"
ba_dir = out_dir / "SOURCE_BEFORE_AFTER"
for d in (d_dir, n_dir, ba_dir):
    d.mkdir(parents=True, exist_ok=True)

header = (
    "================================================================================\n"
    "GCOS PHASE27 CHAT AUDIT — BATCH 02: SOURCE & FULL DIFF (BEFORE/AFTER)\n"
    "Task: GCOS-PHASE27-CHAT-AUDIT-MATERIAL-EXPORT-001\n"
    "BEFORE source: <BACKUP_ROOT>/GCOS_BACKUP_20261211_141434/source_code/\n"
    "AFTER source : GCOS_WORKSPACE_20261127 (current authoritative workspace)\n"
    "Rule: full diff originals + full source, no summaries. Each file carries\n"
    "FILE_PATH / SOURCE_VERSION / SHA256 / TOTAL_LINES / PART_NUMBER / TOTAL_PARTS.\n"
    "READ-ONLY export; sources untouched.\n"
    f"Exported: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}\n"
    "================================================================================\n\n"
)

def source_block(p: Path, version: str, part_no=1, total_parts=1) -> str:
    if not p.exists():
        return (f"FILE_PATH: {p.as_posix()}\nSOURCE_VERSION: {version}\nSTATUS: NOT_FOUND\n\n")
    content = read_text(p)
    nlines = content.count("\n") + (0 if content.endswith("\n") or content == "" else 1)
    head = (
        f"FILE_PATH: {p.as_posix()}\n"
        f"SOURCE_VERSION: {version}\n"
        f"SHA256: {sha256(p)}\n"
        f"TOTAL_LINES: {nlines}\n"
        f"PART_NUMBER: {part_no}\n"
        f"TOTAL_PARTS: {total_parts}\n"
        "----- BEGIN SOURCE -----\n"
    )
    return head + content + "\n----- END SOURCE -----\n"

sections = []
integrity = []
# Part A: new files (no before state)
sections.append("\n################ SECTION A: NEW SOURCE FILES (ADDED IN PHASE27) ################\n")
secA = []
for rel in NEW_FILES:
    after = WS / rel
    ok = copy(after, n_dir / Path(rel).name)
    secA.append(f"\n===== NEW FILE: {rel} =====\n" + source_block(after, "AFTER(NEW)"))
    integrity.append(f"NEW\t{rel}\t{'OK' if ok else 'NOT_FOUND'}\t{size(after)}\t{sha256(after) if after.exists() else '-'}")
sections.extend(secA)

# Part B: modified files with diff + before + after
sections.append("\n################ SECTION B: MODIFIED FILES (DIFF + BEFORE + AFTER) ################\n")
secB = []
mod_ok = 0
for rel, diffname in MODIFIED:
    after = WS / rel
    before = BK / "source_code" / rel
    diffp = P27 / "diff" / diffname
    before_dst = ba_dir / ("BEFORE__" + Path(rel).name)
    after_dst = ba_dir / ("AFTER__" + Path(rel).name)
    b_ok = copy(before, before_dst)
    a_ok = copy(after, after_dst)
    copy(diffp, d_dir / diffname)
    if b_ok and a_ok and diffp.exists():
        mod_ok += 1
    blk = f"\n===== MODIFIED FILE: {rel} =====\n"
    blk += f"DIFF_FILE_PATH: {(P27/'diff'/diffname).as_posix()}\nDIFF_SHA256: {sha256(diffp) if diffp.exists() else 'NOT_FOUND'}\n"
    blk += "----- BEGIN FULL UNIFIED DIFF -----\n"
    blk += (read_text(diffp) if diffp.exists() else "[ DIFF NOT_FOUND ]")
    blk += "\n----- END FULL UNIFIED DIFF -----\n\n"
    blk += "--- BEFORE SOURCE ---\n" + source_block(before, "BEFORE(backup 20261211_141434)")
    blk += "--- AFTER SOURCE ---\n" + source_block(after, "AFTER(current workspace)")
    secB.append(blk)
    integrity.append(f"MOD\t{rel}\tbefore={'OK' if b_ok else 'NOT_FOUND'}\tafter={'OK' if a_ok else 'NOT_FOUND'}\tdiff={'OK' if diffp.exists() else 'NOT_FOUND'}")

sections.extend(secB)

tail = (
    "\n================================================================================\n"
    "BATCH 02 INTEGRITY NOTES\n"
    "================================================================================\n"
    f"Modified files with before+after+diff present: {mod_ok}/{len(MODIFIED)}\n"
    f"New files present: {len([r for r in NEW_FILES if (WS/r).exists()])}/{len(NEW_FILES)}\n"
    "Checks for ChatGPT: (1) does each diff apply to the BEFORE source to yield AFTER?\n"
    "(2) any AFTER code with no corresponding diff? (3) unrelated files modified?\n"
    "(4) any safety/permission logic removed? This export does NOT assert those checks;\n"
    "it only supplies the complete raw material. No frozen file appears in this batch.\n"
    "Integrity table:\n" + "\n".join(integrity) + "\n"
)

parts = write_parts(out_dir, "BATCH_02_SOURCE_DIFF_FULL", header, sections + [tail])
for stale in out_dir.glob("BATCH_02_SOURCE_DIFF_FULL_*.txt"):
    if stale not in parts:
        stale.unlink()
print("BATCH02 parts:", [p.name for p in parts])
print("modified ok:", mod_ok, "new files:", len(NEW_FILES))
