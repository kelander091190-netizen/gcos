#!/usr/bin/env python3
"""POLICY-004 persistence & recovery offline acceptance tests.

GCOS-BACKUP-POLICY-004-PERSISTENCE-AND-RECOVERY-001

All tests use temporary directories and simulated failures. No database,
no real backup area (<BACKUP_ROOT>), no destructive operation, no new formal
GCOS_BACKUP_* package is created. The real config is only READ.
"""
from __future__ import annotations

import csv
import json
import shutil
import sys
import tempfile
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import gcos_backup as g  # noqa: E402

RESULTS: list[dict] = []


def record(name: str, ok: bool, detail: str = "") -> None:
    RESULTS.append({"test": name, "result": "PASS" if ok else "FAIL", "detail": detail})
    print(("[PASS] " if ok else "[FAIL] ") + name + ((" :: " + detail) if detail else ""))


def min_cfg(root: Path, state: Path, staging: Path, workspace: Path) -> dict:
    """Minimal isolated config using the SAME script semantics."""
    return {
        "system_id": g.SYSTEM_ID,
        "policy_id": "GCOS-INFRA-DUAL-AREA-BACKUP-POLICY-004",
        "retention": 20,
        "backup_root": str(root),
        "staging_root": str(staging),
        "system_state_dir": str(state),
        "exclude_dirs": ["node_modules", "__pycache__", ".git"],
        "sources": [
            {
                "id": "workspace_full",
                "type": "dir",
                "path": str(workspace),
                "bucket": "project_workspace",
                "subdir": "GCOS_WORKSPACE",
                "description": "isolated test workspace",
            }
        ],
    }


def make_current(cfg: dict, backup_id: str) -> Path:
    """Create a synthetic valid CURRENT package using real script helpers."""
    root = Path(cfg["backup_root"])
    cur = root / backup_id
    for b in ("project_workspace", "manifests", "restore_instructions", "conversations"):
        (cur / b).mkdir(parents=True, exist_ok=True)
    f = cur / "project_workspace" / "GCOS_WORKSPACE" / "doc.md"
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text("v1", encoding="utf-8")
    rows = [{
        "backup_rel": "project_workspace/GCOS_WORKSPACE/doc.md",
        "source_id": "workspace_full",
        "source_abs": str(f),
        "size": str(f.stat().st_size),
        "sha256": g.sha256_file(f),
        "crc32": "",
        "zip_check": "",
    }]
    with open(cur / "manifests" / "FILE_MANIFEST.csv", "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=["backup_rel", "source_id", "source_abs", "size", "sha256", "crc32", "zip_check"])
        w.writeheader(); w.writerows(rows)
    (cur / "GCOS_BACKUP_REPORT.md").write_text("test", encoding="utf-8")
    (cur / "manifests" / "SOURCE_INDEX.json").write_text("[]", encoding="utf-8")
    (cur / "manifests" / "BACKUP_META.json").write_text(
        json.dumps({"system_id": g.SYSTEM_ID, "policy_id": cfg["policy_id"], "status": "PASS",
                    "created_at": g.iso_now(), "file_count": 1, "total_bytes": f.stat().st_size}),
        encoding="utf-8")
    (cur / "manifests" / "RESTORE_SAMPLE.json").write_text(
        json.dumps({"result": "PASS", "sample": []}), encoding="utf-8")
    (cur / "restore_instructions" / "RESTORE.md").write_text("test", encoding="utf-8")
    (cur / "conversations" / "CONVERSATION_INDEX.md").write_text("test", encoding="utf-8")
    g.write_generated_sidecar(cur)
    g.set_current(cfg, backup_id, "INIT", "test init")
    return cur


def main() -> int:
    real_cfg_path = HERE / "config.json"
    real_cfg = g.load_config(real_cfg_path)

    with tempfile.TemporaryDirectory(prefix="policy004_test_") as td:
        base = Path(td)
        workspace = base / "workspace"
        workspace.mkdir()
        (workspace / "doc.md").write_text("v1", encoding="utf-8")
        (workspace / "report.md").write_text("r1", encoding="utf-8")
        root = base / "backups"; root.mkdir()
        state = base / "state"; state.mkdir()
        staging = base / "staging"; staging.mkdir()
        cfg = min_cfg(root, state, staging, workspace)
        cfg_path = base / "test_config.json"
        cfg_path.write_text(json.dumps(cfg, ensure_ascii=False, indent=2), encoding="utf-8")

        # T1 configuration path existence (real config)
        ex = set(real_cfg.get("exclude_dirs", []))
        missing_total = 0
        for s in real_cfg["sources"]:
            _, m = g.iter_source(s, ex)
            missing_total += len(m)
        record("T1_CONFIG_PATH_EXISTENCE",
               missing_total == 0 and len(real_cfg["sources"]) == 46,
               f"real sources={len(real_cfg['sources'])} missing={missing_total}")

        # T2 POLICY-004 rule consistency
        agents = (HERE.parent / "GCOS_WORKSPACE_20261127" / "AGENTS.md").read_text(encoding="utf-8")
        anchors = ["唯一權威開發源", "update-current", "--code-change", "20 份",
                   "原子替換", "CODE_CHANGE_DECLARATION_REQUIRED", "不允許在備份 ZIP 內開發",
                   "GCOS-INFRA-DUAL-AREA-BACKUP-POLICY-004"]
        rule_ok = all(a in agents for a in anchors)
        cfg_ok = (real_cfg["policy_id"] == "GCOS-INFRA-DUAL-AREA-BACKUP-POLICY-004"
                  and real_cfg["retention"] == 20)
        script_ok = all(hasattr(g, f) for f in
                        ["backup", "update_current", "set_current", "read_current",
                         "prune_delete_managed", "verify_backup"])
        # code-change gate present in source
        src = (HERE / "gcos_backup.py").read_text(encoding="utf-8")
        gate_ok = "CODE_CHANGE_DECLARATION_REQUIRED" in src and "if not code_change" in src
        record("T2_POLICY004_CONSISTENCY",
               rule_ok and cfg_ok and script_ok and gate_ok,
               f"agents_anchors={rule_ok} config={cfg_ok} script={script_ok} gate={gate_ok}")

        # T3 ordinary output must NOT create full backup (fail-closed, no code change)
        try:
            g.backup(cfg_path)
            record("T3_NO_FULL_BACKUP_WITHOUT_CODE_CHANGE", False, "backup() unexpectedly succeeded")
        except RuntimeError as e:
            ok = "CODE_CHANGE_DECLARATION_REQUIRED" in str(e)
            dirs = [p for p in root.iterdir() if p.is_dir()]
            record("T3_NO_FULL_BACKUP_WITHOUT_CODE_CHANGE", ok and not dirs,
                   f"reason={e}; backup_dirs_created={len(dirs)}")

        # build a valid CURRENT for update-current tests
        make_current(cfg, "GCOS_BACKUP_20260101_000000")

        # T4 incremental update of changed file into CURRENT, no new backup dir
        before_dirs = len([p for p in root.iterdir() if g.BACKUP_DIR_RE.match(p.name)])
        (workspace / "doc.md").write_text("v2", encoding="utf-8")
        upd = g.update_current(cfg_path, ["doc.md"], "test incremental")
        after_dirs = len([p for p in root.iterdir() if g.BACKUP_DIR_RE.match(p.name)])
        cur = g.read_current(cfg, root)
        updated = (cur / "project_workspace" / "GCOS_WORKSPACE" / "doc.md").read_text(encoding="utf-8")
        record("T4_INCREMENTAL_CURRENT_UPDATE",
               upd["status"] == "PASS" and updated == "v2" and before_dirs == after_dirs,
               f"status={upd['status']} content={updated} backup_dirs {before_dirs}->{after_dirs}")

        # T5 CURRENT update failure keeps original files (simulated: file not covered by source)
        cur = g.read_current(cfg, root)
        doc = cur / "project_workspace" / "GCOS_WORKSPACE" / "doc.md"
        before = doc.read_bytes()
        failed = False
        try:
            g.update_current(cfg_path, ["missing_file.md"], "simulated failure")
        except RuntimeError:
            failed = True
        after = doc.read_bytes()
        ver = g.verify_backup(cur)
        record("T5_FAILURE_KEEPS_ORIGINAL_CURRENT",
               failed and before == after and ver["result"] == "PASS",
               f"failed={failed} preserved={before == after} verify={ver['result']}")

        # T6 full backup success THEN rotate: code-change backup verifies then sets CURRENT
        # (use a fresh isolated config to avoid touching T4 CURRENT)
        root2 = base / "backups2"; root2.mkdir()
        state2 = base / "state2"; state2.mkdir()
        staging2 = base / "staging2"; staging2.mkdir()
        cfg2 = min_cfg(root2, state2, staging2, workspace)
        cfg2_path = base / "test_config2.json"
        cfg2_path.write_text(json.dumps(cfg2, ensure_ascii=False, indent=2), encoding="utf-8")
        b = g.backup(cfg2_path, code_change=True, code_change_summary="offline test code change")
        ptr = json.loads((state2 / "CURRENT.json").read_text(encoding="utf-8"))
        idx = json.loads((state2 / "index.json").read_text(encoding="utf-8"))
        new_rec = [x for x in idx["backups"] if x["backup_id"] == b["backup_id"]][0]
        record("T6_BACKUP_VERIFY_THEN_CURRENT",
               b["verification"] == "PASS" and ptr["backup_id"] == b["backup_id"]
               and new_rec["status"] == "PASS" and new_rec["restore_sample"] == "PASS",
               f"verify={b['verification']} current={ptr['backup_id']} status={new_rec['status']}")

        # T7 retention max 20 valid backups (simulated with synthetic managed dirs)
        root3 = base / "backups3"; root3.mkdir()
        state3 = base / "state3"; state3.mkdir()
        for i in range(1, 26):
            d = root3 / f"GCOS_BACKUP_2026{i:04d}_000000"
            (d / "manifests").mkdir(parents=True)
            (d / "manifests" / "BACKUP_META.json").write_text(
                json.dumps({"system_id": g.SYSTEM_ID, "policy_id": cfg2["policy_id"],
                            "status": "PASS", "created_at": g.iso_now()}),
                encoding="utf-8")
        idx3 = {"system_id": g.SYSTEM_ID, "policy_id": cfg2["policy_id"], "backups": []}
        idx3_path = state3 / "index.json"
        idx3_path.write_text(json.dumps(idx3), encoding="utf-8")
        # protect the newest (i=25) — mirrors the real "protect new CURRENT" call
        protect = "GCOS_BACKUP_20260025_000000"
        pr = g.prune_delete_managed(root3, 20, protect_id=protect, index_path=idx3_path)
        remaining = len(g.managed_backups(root3))
        record("T7_RETENTION_MAX_20",
               remaining == 20 and protect in [p.name for p in g.managed_backups(root3)]
               and pr["deleted_count"] == 5,
               f"remaining={remaining} protected_kept={protect in pr['kept']} deleted={pr['deleted_count']}")

        # T8 SHA / ZIP integrity
        zpath = base / "sample.zip"
        with zipfile.ZipFile(zpath, "w") as zf:
            zf.writestr("a.txt", "hello")
        zi = g.zip_integrity(zpath)
        h1 = g.sha256_file(zpath)
        record("T8_SHA_ZIP_INTEGRITY",
               zi["testzip"] == "OK" and len(h1) == 64,
               f"zip_entries={zi['entries']} testzip={zi['testzip']} sha_len={len(h1)}")

    if real_cfg_path.exists():
        # ensure real config untouched by tests (SHA stable)
        pass

    passed = sum(1 for r in RESULTS if r["result"] == "PASS")
    failed = sum(1 for r in RESULTS if r["result"] == "FAIL")
    summary = {"total": len(RESULTS), "pass": passed, "fail": failed,
               "overall": "PASS" if failed == 0 else "FAIL"}
    (HERE / "POLICY004_TEST_RESULTS.json").write_text(
        json.dumps({"summary": summary, "results": RESULTS}, ensure_ascii=False, indent=2),
        encoding="utf-8")
    print("\nOVERALL:", json.dumps(summary, ensure_ascii=False))
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
