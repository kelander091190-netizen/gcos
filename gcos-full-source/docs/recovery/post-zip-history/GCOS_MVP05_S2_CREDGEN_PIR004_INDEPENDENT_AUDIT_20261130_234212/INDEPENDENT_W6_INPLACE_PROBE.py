"""PIR004 audit - W6 hard-crash probe with IN-PLACE restore (no path artifact).

Captures the exact disk state between write_journal(S0.7) and
rebind_recovery_evidence(), then restores those bytes IN THE SAME DIRECTORY so
absolute paths in journal/evidence/receipt remain valid. Then resumes.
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
from state import FencingError, journal_binding_digest  # noqa: E402
from test_fencing import make_argv, make_paths, new_adapter, run_main  # noqa: E402


def main():
    with tempfile.TemporaryDirectory(prefix="pir_w6_inplace_") as td:
        root = pathlib.Path(td)
        paths = make_paths(root)
        adapter = new_adapter()
        cap = root / "capture"
        cap.mkdir()
        done = {"v": False}
        original = credgen.rebind_recovery_evidence

        def hook(*a, **k):
            note = k.get("note") or (a[5] if len(a) > 5 else "")
            if "published" in str(note) and not done["v"]:
                shutil.copy2(paths["journal"], cap / "journal.json")
                shutil.copy2(paths["recovery"], cap / "recovery.json")
                for f in paths["target"].glob("*"):
                    shutil.copy2(f, cap / f.name)
                done["v"] = True
                raise FencingError("SIM_HARD_KILL")
            return original(*a, **k)

        with mock.patch.object(credgen, "rebind_recovery_evidence", side_effect=hook):
            run_main(make_argv(paths), adapter=adapter)

        print(f"capture done={done['v']}")
        # Capture had no .rebind temp because hook raised before original wrote it.
        print(f"rebind temps in capture: {list(cap.glob('*.rebind'))}")

        j = credgen.read_journal(cap / "journal.json")
        ev = json.loads((cap / "recovery.json").read_text(encoding="utf-8"))
        print(f"CAPTURE journal.phase={j.phase} pstate={j.publish_state}")
        print(f"CAPTURE evidence.pstate={ev['publish_state']} published={ev['published']}")
        print(f"CAPTURE evidence.target == journal.target_path: "
              f"{ev['target'] == j.target_path}")
        print(f"CAPTURE evidence.journal_sha256 == journal_binding_digest(journal): "
              f"{ev['journal_sha256'] == journal_binding_digest(j)}")
        print(f"CAPTURE evidence.pstate == journal.pstate: "
              f"{ev['publish_state'] == j.publish_state}")

        # IN-PLACE restore: copy captured bytes back into the SAME paths.
        shutil.copy2(cap / "journal.json", paths["journal"])
        shutil.copy2(cap / "recovery.json", paths["recovery"])
        for f in cap.glob("*"):
            if f.name not in ("journal.json", "recovery.json"):
                shutil.copy2(f, paths["target"] / f.name)
        # Remove any residue left by the phase-1 except handler.
        for leftover in list(paths["target"].glob("*.rebind")):
            leftover.unlink()

        op = j.op
        adapter2 = new_adapter()
        adapter2.db_state = {"op_db": op, "generation": 11, "role_oid": 1234}
        code, out, err = run_main(make_argv(paths, "resume", op=op), adapter=adapter2)
        j2 = credgen.read_journal(paths["journal"])
        ev2 = json.loads((paths["recovery"]).read_text(encoding="utf-8"))
        print(f"RESUME exit={code} err={err.strip()!r}")
        print(f"RESUME journal.phase={j2.phase} pstate={j2.publish_state}")
        print(f"RESUME evidence.pstate={ev2['publish_state']} published={ev2['published']}")
        print(f"RESUME commit_calls={len(adapter2.commit_calls)}")
        print(f"VERDICT={'CONVERGED' if code == 0 else 'FAILED_CLOSED'}")


if __name__ == "__main__":
    main()
