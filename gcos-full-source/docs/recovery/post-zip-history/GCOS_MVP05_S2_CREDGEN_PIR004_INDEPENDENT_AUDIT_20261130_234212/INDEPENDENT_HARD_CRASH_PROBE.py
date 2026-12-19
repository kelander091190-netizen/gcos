"""PIR004 independent audit - exact hard-crash snapshot probe.

Reproduces the precise on-disk state immediately AFTER write_journal(S0.7/PUBLISHED)
and BEFORE rebind_recovery_evidence(), by snapshotting inside the rebind mock at
that call. This models a hard kill (no except/enter_recovery handler executed).
Then resumes from that exact snapshot and observes convergence.
"""
from __future__ import annotations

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
from test_fencing import (  # noqa: E402
    ledger_for, make_argv, make_paths, new_adapter, run_main,
)


def main():
    with tempfile.TemporaryDirectory(prefix="pir_hardcrash_") as td:
        root = pathlib.Path(td)
        paths = make_paths(root)
        adapter = new_adapter()
        snap = root / "snapshot"
        snap.mkdir()
        captured = {"done": False}

        original_rebind = credgen.rebind_recovery_evidence

        def snapshot_then_fail(*args, **kwargs):
            note = kwargs.get("note") or (args[5] if len(args) > 5 else "")
            if "published" in str(note) and not captured["done"]:
                # Precise hard-kill point: journal already S0.7/PUBLISHED, evidence stale.
                for key in ("journal", "recovery"):
                    if paths[key].is_file():
                        shutil.copy2(paths[key], snap / paths[key].name)
                for f in paths["target"].glob("*"):
                    shutil.copy2(f, snap / f.name)
                captured["done"] = True
                raise FencingError("SIM_HARD_KILL")
            return original_rebind(*args, **kwargs)

        with mock.patch.object(credgen, "rebind_recovery_evidence", side_effect=snapshot_then_fail):
            first_code, _, first_err = run_main(make_argv(paths), adapter=adapter)

        print(f"PHASE1 exit={first_code} err={first_err.strip()!r} captured={captured['done']}")
        j_disk = credgen.read_journal(paths["journal"])
        print(f"PHASE1_AFTER_HANDLER phase={j_disk.phase} pstate={j_disk.publish_state}")

        snap_journal = credgen.read_journal(snap / "journal.json")
        ev_text = (snap / "recovery.json").read_text(encoding="utf-8")
        import json
        ev = json.loads(ev_text)
        print(f"SNAPSHOT phase={snap_journal.phase} pstate={snap_journal.publish_state}")
        print(f"SNAPSHOT evidence.publish_state={ev.get('publish_state')} "
              f"evidence.published={ev.get('published')}")

        # Now build a fresh scene from the exact snapshot and resume.
        with tempfile.TemporaryDirectory(prefix="pir_resume_") as td2:
            root2 = pathlib.Path(td2)
            paths2 = make_paths(root2)
            paths2["tmp"].mkdir(parents=True, exist_ok=True)
            paths2["target"].mkdir(parents=True, exist_ok=True)
            shutil.copy2(snap / "journal.json", paths2["journal"])
            shutil.copy2(snap / "recovery.json", paths2["recovery"])
            for f in snap.glob("*"):
                if f.name not in ("journal.json", "recovery.json"):
                    shutil.copy2(f, paths2["target"] / f.name)
            op = snap_journal.op
            adapter2 = new_adapter()
            adapter2.db_state = {"op_db": op, "generation": 11, "role_oid": 1234}
            code, out, err = run_main(make_argv(paths2, "resume", op=op), adapter=adapter2)
            j2 = credgen.read_journal(paths2["journal"])
            print(f"RESUME exit={code} err={err.strip()!r}")
            print(f"RESUME phase={j2.phase} pstate={j2.publish_state} "
                  f"commit_calls={len(adapter2.commit_calls)}")
            verdict = "CONVERGED" if code == 0 else "FAILED_CLOSED"
            print(f"VERDICT={verdict}")


if __name__ == "__main__":
    main()
