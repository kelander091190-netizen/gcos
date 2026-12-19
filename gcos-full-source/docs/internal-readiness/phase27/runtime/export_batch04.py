"""Batch 04: runtime logs, browser scripts/JSON, 17 original PNG screenshots, two fixes."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from export_lib import *

out_dir = DESK / "04_BATCH_RUNTIME_TESTS"
logs = out_dir / "LOGS"
bjson = out_dir / "BROWSER_JSON"
shots = out_dir / "SCREENSHOTS"
for d in (logs, bjson, shots):
    d.mkdir(parents=True, exist_ok=True)

RT = P27 / "runtime"
BR = RT / "browser"
LOGS = ["P27_API_SERVER.log", "P27_WEB_SERVER.log", "P27_API_TESTS.log", "P27_API_BUILD.log", "P27_WEB_BUILD.log"]
SCRIPTS = ["P27_BROWSER.mjs", "P27_BROWSER_FOLLOWUP.mjs", "P27_SEED.py", "P27_DIAG.py"]
JSONS = ["P27_BROWSER_RESULTS.json", "P27_BROWSER_REQUESTS.json", "P27_BROWSER_ERRORS.json",
         "P27_BROWSER_FOLLOWUP_RESULTS.json", "P27_BROWSER_FOLLOWUP_REQUESTS.json", "P27_BROWSER_FOLLOWUP_ERRORS.json",
         "P27_SEED.json"]
PNGS = sorted(BR.glob("*.png"))

header = (
    "================================================================================\n"
    "GCOS PHASE27 CHAT AUDIT — BATCH 04: RUNTIME / TESTS / BROWSER EVIDENCE\n"
    "Task: GCOS-PHASE27-CHAT-AUDIT-MATERIAL-EXPORT-001\n"
    "Source: docs/internal-readiness/phase27/runtime/\n"
    "Rule: raw logs + scripts + JSON embedded in full text; PNG screenshots are kept\n"
    "as ORIGINAL files in SCREENSHOTS/ (not embedded, not compressed) and must be\n"
    "uploaded separately to ChatGPT as instructed in HOW_TO_SEND_TO_CHATGPT.txt.\n"
    f"Exported: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}\n"
    "================================================================================\n\n"
)

sections = []
# logs
sections.append("\n################ SECTION A: RUN LOGS (FULL TEXT) ################\n")
for n in LOGS:
    p = RT / n
    if p.exists():
        copy(p, logs / n)
        sections.append(file_meta_block(p, f"LOG: {n}"))
    else:
        sections.append(f"[ LOG: {n} ] STATUS: NOT_FOUND\nFILE_PATH: {(RT/n).as_posix()}\n\n")
# scripts
sections.append("\n################ SECTION B: BROWSER/SEED SCRIPTS (FULL TEXT) ################\n")
for n in SCRIPTS:
    p = RT / n
    if p.exists():
        copy(p, logs / n)
        sections.append(file_meta_block(p, f"SCRIPT: {n}"))
    else:
        sections.append(f"[ SCRIPT: {n} ] STATUS: NOT_FOUND\n\n")
# JSONs
sections.append("\n################ SECTION C: BROWSER RESULT / REQUEST JSON (FULL TEXT) ################\n")
for n in JSONS:
    p = BR / n
    if p.exists():
        copy(p, bjson / n)
        sections.append(file_meta_block(p, f"JSON: {n}"))
    else:
        sections.append(f"[ JSON: {n} ] STATUS: NOT_FOUND\n\n")
# request summary derived from the real JSON
req_summary = ""
rq = BR / "P27_BROWSER_REQUESTS.json"
rq2 = BR / "P27_BROWSER_FOLLOWUP_REQUESTS.json"
for label, p in [("MAIN", rq), ("FOLLOWUP", rq2)]:
    if p.exists():
        import json as _json
        try:
            data = _json.loads(read_text(p))
            from collections import Counter
            statuses = Counter(x.get("status") for x in data)
            paths = sorted(set(x.get("path") for x in data))
            req_summary += (f"{label} requests: total={len(data)} statuses={dict(statuses)}\n"
                            f"{label} unique API paths ({len(paths)}):\n  " + "\n  ".join(paths) + "\n")
        except Exception as e:
            req_summary += f"{label}: PARSE_ERROR {e}\n"
sections.append("\n################ SECTION C2: DERIVED REQUEST SUMMARY (from the JSON above) ################\n" + req_summary + "\n")
# screenshots: copy originals + manifest only (binary, not embedded)
sections.append("\n################ SECTION D: SCREENSHOT MANIFEST (ORIGINAL PNGs KEPT SEPARATELY) ################\n")
shot_rows = []
for p in PNGS:
    copy(p, shots / p.name)
    shot_rows.append(f"{p.name}\t{size(p)}\t{sha256(p)}")
sections.append(
    f"SCREENSHOT_COUNT: {len(PNGS)}\n"
    "LOCATION: 04_BATCH_RUNTIME_TESTS/SCREENSHOTS/ (original PNG, no recompression)\n"
    "NOTE: PNG binary is not embedded in this TXT. Upload the PNG files directly per the README.\n"
    "name\tsize_bytes\tsha256\n" + "\n".join(shot_rows) + "\n"
)

# two fixes: point to batch02 diffs + batch01 tests + browser evidence, with inline key code
sections.append("\n################ SECTION E: TWO IN-RUN FIXES (P27-FIX-01 / P27-FIX-02) ################\n")
fix = (
    "P27-FIX-01 — GET /website (getMine) returns a SINGLE site object; listSites parsed it as empty array.\n"
    "  Diff: 02_BATCH_SOURCE_DIFF/DIFF/apps_web_src_lib_w3_api.ts.diff (search P27-FIX-01).\n"
    "  Before source: BATCH_02 SOURCE_BEFORE_AFTER/BEFORE__api.ts\n"
    "  After source : BATCH_02 SOURCE_BEFORE_AFTER/AFTER__api.ts\n"
    "  Unit test: 03_BATCH_W3_CORE FULL text, phase27-productization.test.ts (P27-FIX-01 case).\n"
    "  Browser response: P27_BROWSER_RESULTS.json editor_loaded.liveBanner=true, demoBanner=false.\n"
    "  Screenshot: 03_desktop_editor.png (real P27 site loaded in live session).\n\n"
    "P27-FIX-02 — public site RSC used relative fetch -> NETWORK_ERROR in Node; resolveApiBase added.\n"
    "  Diff: 02_BATCH_SOURCE_DIFF/DIFF/apps_web_src_lib_api-client.ts.diff (search resolveApiBase).\n"
    "  Before source: BATCH_02 SOURCE_BEFORE_AFTER/BEFORE__api-client.ts\n"
    "  After source : BATCH_02 SOURCE_BEFORE_AFTER/AFTER__api-client.ts\n"
    "  Unit test: phase27-productization.test.ts P27-FIX-02 case (fail-closed when no upstream).\n"
    "  Browser: P27_BROWSER_FOLLOWUP_RESULTS.json public_device_desktop/tablet/mobile deviceMatches=true.\n"
    "  Screenshots: 15_public_desktop.png, 15_public_tablet.png, 15_public_mobile.png.\n"
    "  Public SSR probe: GET /w/p27-site-1796982016 returned data-w3-device=desktop, content rendered.\n"
)
sections.append(fix)

# Browser acceptance per-item table (honest, from real JSON)
sections.append("\n################ SECTION F: BROWSER ACCEPTANCE PER-ITEM (from real JSON) ################\n")
acc = (
    "Test account type: FICTIONAL isolated merchant (email in P27_SEED.json; password is a test-only\n"
    "  placeholder defined in scripts — no production credential is disclosed in this export).\n"
    "Pages: /login, /dashboard/website, /dashboard/website/editor/{pageId}, .../publish, .../versions,\n"
    "  /dashboard/website/templates, /w/{slug} (desktop/tablet/mobile).\n"
    "Results: see P27_BROWSER_RESULTS.json and P27_BROWSER_FOLLOWUP_RESULTS.json (embedded in full above).\n"
    "PASS items: login, site_home, editor_loaded(live), autosave_toggle, shortcuts_dialog opened,\n"
    "  component_select_and_sort, publish_page(real release meta), versions redirect, templates(gallery),\n"
    "  public_device_desktop/tablet/mobile (deviceMatches=true), editor_save_roundtrip.\n"
    "PARTIAL/NOT_TESTED items honestly stated: save_draft first attempt timed out on a DISABLED button\n"
    "  (no dirty state) — not a product failure; re-verified via Ctrl+S + draft write request in follow-up.\n"
    "  Full W3 D2 matrix and every new-UI button click: NOT_TESTED in this phase (see decision report).\n"
    "Note: these labels are derived from the raw JSON; ChatGPT should re-judge from the raw data.\n"
)
sections.append(acc)

parts = write_parts(out_dir, "BATCH_04_RUNTIME_TESTS_FULL", header, sections)
for stale in out_dir.glob("BATCH_04_RUNTIME_TESTS_FULL_*.txt"):
    if stale not in parts:
        stale.unlink()
print("BATCH04 parts:", [p.name for p in parts])
print("screenshots:", len(PNGS), "logs:", len(LOGS), "json:", len(JSONS))
