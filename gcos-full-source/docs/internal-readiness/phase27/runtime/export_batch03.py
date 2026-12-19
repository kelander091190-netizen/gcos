"""Batch 03: W3 core capability source, API, DB model, tests + honest capability status."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from export_lib import *

out_dir = DESK / "03_BATCH_W3_CORE"
CAP_DIRS = {
    "components": out_dir / "COMPONENTS",
    "drag_drop": out_dir / "DRAG_DROP",
    "responsive": out_dir / "RESPONSIVE",
    "autosave": out_dir / "AUTOSAVE",
    "version_release": out_dir / "VERSION_RELEASE",
    "template": out_dir / "TEMPLATE_CENTER",
    "accessibility": out_dir / "ACCESSIBILITY",
}
for d in CAP_DIRS.values():
    d.mkdir(parents=True, exist_ok=True)

# capability -> (label, [source rel paths], status note)
CAPS = [
    ("components", "1. COMPONENT SYSTEM (54 components, registry, renderer, inspector)", [
        "apps/web/src/lib/w3/registry.ts",
        "apps/web/src/lib/w3/render.tsx",
        "apps/web/src/lib/w3/types.ts",
        "apps/web/src/components/w3/Inspector.tsx",
        "apps/web/src/components/w3/LeftPanels.tsx",
    ], "VERIFIED_PRESENT: BLOCK_SCHEMAS has 54 entries; RENDERED_BLOCK_TYPES gate test asserts all renderable."),
    ("drag_drop", "2. DRAG & DROP / NESTING / MULTI-SELECT / GROUP / ALIGN GUIDES", [
        "apps/web/src/lib/w3/tree.ts",
        "apps/web/src/components/w3/Canvas.tsx",
        "apps/web/src/lib/w3/session.ts",
    ], "VERIFIED_PRESENT: insertNode/moveNode with container/depth/cycle guards; selection:string[]; groupNodes/ungroupNode; AlignGuideOverlay (data-align-guide). FREE POSITIONING (absolute x/y) = NOT_FOUND (flow layout only). TREE RANGE SELECT = NOT_FOUND (explicit multi-select only)."),
    ("responsive", "3. RESPONSIVE (desktop/tablet/mobile)", [
        "apps/web/src/lib/w3/responsive.ts",
        "apps/web/src/components/w3/PublicSiteResponsive.tsx",
        "apps/web/src/components/w3/PublicSite.tsx",
        "apps/web/src/lib/w3/render.tsx",
    ], "VERIFIED_PRESENT: deviceFromViewportWidth + PublicSiteResponsive wraps the SAME SiteRenderer; preview/public share renderer."),
    ("autosave", "4. AUTOSAVE / PERSISTENCE / SAVE STATE / DIRTY", [
        "apps/web/src/lib/w3/session.ts",
        "apps/web/src/lib/w3/api.ts",
        "apps/web/src/lib/api-client.ts",
        "apps/web/src/components/w3/TopBar.tsx",
        "apps/web/src/components/w3/Chrome.tsx",
    ], "VERIFIED_PRESENT: autoSave flag, save(reason manual|auto), 1.8s debounce, live-only, 2xx success, beforeunload guard. CONCURRENT EDITING PROTECTION (version/ETag/lock) = NOT_FOUND. Page refresh recovery = via draft reload from API (verified in code)."),
    ("version_release", "5. VERSION / RELEASE / PUBLISH / ROLLBACK", [
        "apps/web/src/lib/w3/release-view.ts",
        "apps/web/src/app/dashboard/website/editor/[pageId]/publish/page.tsx",
        "apps/api/src/website/website.service.ts",
        "apps/api/src/website/website.controller.ts",
        "apps/api/src/website/public-website.service.ts",
    ], "PARTIAL: publish creates immutable version+release; rollback swaps current/previous ONLY (confirmed no target-version param). HISTORICAL SNAPSHOT BY release_id = NOT_FOUND (no API endpoint; reported as NOT_IMPLEMENTED, not fabricated)."),
    ("template", "6. TEMPLATE CENTER (gallery/detail/import/export/save)", [
        "apps/web/src/app/dashboard/website/templates/page.tsx",
        "apps/web/src/lib/w3/api.ts",
        "apps/api/src/website/template.service.ts",
        "apps/api/src/website/template-gallery.ts",
    ], "VERIFIED_PRESENT: gallery + import + export + save via real tenant-scoped API. Hardcoded demo templates removed."),
    ("accessibility", "7. KEYBOARD ACCESSIBILITY", [
        "apps/web/src/lib/w3/session.ts",
        "apps/web/src/components/w3/EditorApp.tsx",
        "apps/web/src/components/w3/TopBar.tsx",
        "apps/web/src/lib/w3/__tests__/phase27-productization.test.ts",
    ], "VERIFIED_PRESENT: role=button/tabIndex in Canvas, Alt+Up/Down sibling sort, shortcut help dialog."),
]

# add the test file to components section too (54-component gate)
test_src = WS / "apps/web/src/lib/w3/__tests__/phase27-productization.test.ts"

header = (
    "================================================================================\n"
    "GCOS PHASE27 CHAT AUDIT — BATCH 03: W3 CREATOR BUILDER CORE\n"
    "Task: GCOS-PHASE27-CHAT-AUDIT-MATERIAL-EXPORT-001\n"
    "Source: current authoritative workspace apps/web/src + apps/api/src/website\n"
    "Rule: real source + honest status. NOT_FOUND/NOT_IMPLEMENTED items are flagged,\n"
    "never filled with invented code. No frozen file included.\n"
    f"Exported: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}\n"
    "================================================================================\n\n"
)

sections = []
cap_rows = []
for cap_key, label, paths, note in CAPS:
    sections.append(f"\n################ {label} ################\n")
    sections.append(f"CAPABILITY_STATUS_NOTE: {note}\n")
    for rel in paths:
        src = WS / rel
        dstdir = CAP_DIRS[cap_key]
        if src.exists():
            copy(src, dstdir / Path(rel).name)
            sections.append(source_block(src, "AFTER(current workspace)"))
            sections.append(f"COPIED_TO: {dstdir.as_posix()}/{Path(rel).name}\n\n")
        else:
            sections.append(f"FILE_PATH: {src.as_posix()}\nSTATUS: NOT_FOUND\n\n")
    cap_rows.append(f"{cap_key}\t{len([p for p in paths if (WS/p).exists()])}/{len(paths)} files\t{note}")

# explicitly document NOT_FOUND / NOT_IMPLEMENTED capabilities claimed in the task brief
gaps = (
    "\n================================================================================\n"
    "CAPABILITY GAP DECLARATIONS (task-brief items without real evidence)\n"
    "================================================================================\n"
    "FREE POSITIONING (absolute x/y drag): NOT_FOUND — blocks use flow/grid layout only.\n"
    "TREE RANGE SELECT (shift-range): NOT_FOUND — explicit multi-select via selection[] only.\n"
    "CONCURRENT EDITING PROTECTION (ETag/version/lock): NOT_FOUND — no such field in draft PATCH contract.\n"
    "HISTORICAL SNAPSHOT READ BY release_id: NOT_FOUND — website.service has no endpoint to read\n"
    "  historical blocks; rollback only swaps current/previous release pointers. Reported as\n"
    "  NOT_IMPLEMENTED in PHASE27_FINAL_READINESS_DECISION.md; no snapshot preview was fabricated.\n"
    "These declarations are consistency-checked against the reports; ChatGPT should verify in source.\n\n"
    "Capability file coverage:\n" + "\n".join(cap_rows) + "\n"
)
sections.append(gaps)

parts = write_parts(out_dir, "BATCH_03_W3_CORE_FULL", header, sections)
for stale in out_dir.glob("BATCH_03_W3_CORE_FULL_*.txt"):
    if stale not in parts:
        stale.unlink()
print("BATCH03 parts:", [p.name for p in parts])
for k, d in CAP_DIRS.items():
    print(" ", k, len(list(d.iterdir())), "files")
