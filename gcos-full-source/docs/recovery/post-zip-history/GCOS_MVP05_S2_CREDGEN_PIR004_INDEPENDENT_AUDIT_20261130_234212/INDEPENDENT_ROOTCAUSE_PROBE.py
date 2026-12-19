"""PIR004 independent audit - root cause confirmation for the hard-crash window.

Question: with journal=S0.7/PUBLISHED and evidence=PUBLISH_INTENT (stale), does
cmd_resume fail at validate_recovery_evidence BEFORE the compensating rebind
branch inside recover_publish_state can run? If yes, that branch is unreachable
for the exact window repair-004 claims to close.
"""
from __future__ import annotations

import json
import pathlib
import shutil
import sys
import tempfile
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[4]
sys.path.insert(0, str(ROOT / "scripts" / "credgen"))
sys.path.insert(0, str(ROOT / "tests" / "credgen"))

import credgen  # noqa: E402
from state import FencingError  # noqa: E402
from test_fencing import make_argv, make_paths, new_adapter, run_main  # noqa: E402


def make_snapshot(root):
    paths = make_paths(root)
    adapter = new_adapter()
    snap = root / "snapshot"
    snap.mkdir()
    captured = {"done": False}
    original = credgen.rebind_recovery_evidence

    def hook(*args, **kwargs):
        note = kwargs.get("note") or (args[5] if len(args) > 5 else "")
        if "published" in str(note) and not captured["done"]:
            for key in ("journal", "recovery"):
                shutil.copy2(paths[key], snap / paths[key].name)
            for f in paths["target"].glob("*"):
                shutil.copy2(f, snap / f.name)
            captured["done"] = True
            raise FencingError("SIM_HARD_KILL")
        return original(*args, **kwargs)

    with mock.patch.object(credgen, "rebind_recovery_evidence", side_effect=hook):
        run_main(make_argv(paths), adapter=adapter)
    return snap


def restore(snap, dest_root):
    paths = make_paths(dest_root)
    paths["tmp"].mkdir(parents=True, exist_ok=True)
    paths["target"].mkdir(parents=True, exist_ok=True)
    shutil.copy2(snap / "journal.json", paths["journal"])
    shutil.copy2(snap / "recovery.json", paths["recovery"])
    for f in snap.glob("*"):
        if f.name not in ("journal.json", "recovery.json"):
            shutil.copy2(f, paths["target"] / f.name)
    return paths


def main():
    with tempfile.TemporaryDirectory(prefix="pir_rc_") as td:
        root = pathlib.Path(td)
        snap = make_snapshot(root)
        j_snap = credgen.read_journal(snap / "journal.json")
        ev_snap = json.loads((snap / "recovery.json").read_text(encoding="utf-8"))
        op = j_snap.op

        # Test A: normal resume (full validation path)
        with tempfile.TemporaryDirectory(prefix="pir_rc_a_") as td2:
            paths = restore(snap, pathlib.Path(td2))
            adapter = new_adapter()
            adapter.db_state = {"op_db": op, "generation": 11, "role_oid": 1234}
            code, out, err = run_main(make_argv(paths, "resume", op=op), adapter=adapter)
            print(f"A_normal_resume exit={code} err={err.strip()!r}")

        # Test B: call validate_recovery_evidence directly to see where it fails
        with tempfile.TemporaryDirectory(prefix="pir_rc_b_") as td3:
            paths = restore(snap, pathlib.Path(td3))
            journal = credgen.read_journal(paths["journal"])
            evidence = credgen.read_recovery_evidence(paths["recovery"])
            target = paths["target"] / ("src5_" + op + ".cred")
            receipt = credgen.publish_receipt_path(paths["target"], op)
            try:
                credgen.validate_recovery_evidence(
                    journal, evidence, target, target.is_file(), receipt.is_file()
                )
                print("B_validate PASS")
            except FencingError as exc:
                print(f"B_validate FAIL code={exc}")

        # Test C: bypass validation, call recover_publish_state directly
        with tempfile.TemporaryDirectory(prefix="pir_rc_c_") as td4:
            paths = restore(snap, pathlib.Path(td4))
            journal = credgen.read_journal(paths["journal"])
            evidence = credgen.read_recovery_evidence(paths["recovery"])
            target = paths["target"] / ("src5_" + op + ".cred")
            tmp = paths["tmp"] / ("gcos_credgen_" + op + ".tmp")
            receipt = credgen.publish_receipt_path(paths["target"], op)
            try:
                j2, e2, t2 = credgen.recover_publish_state(
                    paths["journal"], journal, tmp, target, evidence,
                    paths["recovery"], receipt, "audit direct",
                )
                print(f"C_recover_direct PASS phase={j2.phase} pstate={j2.publish_state} "
                      f"ev_state={e2.publish_state if e2 else None}")
            except FencingError as exc:
                print(f"C_recover_direct FAIL code={exc}")

        print(f"SNAPSHOT journal phase={j_snap.phase} pstate={j_snap.publish_state} "
              f"recovery_id={j_snap.recovery_id}")
        print(f"SNAPSHOT evidence pstate={ev_snap.get('publish_state')} "
              f"published={ev_snap.get('published')}")


if __name__ == "__main__":
    main()
