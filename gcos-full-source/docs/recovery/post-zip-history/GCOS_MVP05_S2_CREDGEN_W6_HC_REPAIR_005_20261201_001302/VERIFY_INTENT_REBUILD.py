"""Verify: evidence.journal_sha256 in hard-crash state binds to the intent journal.

If reconstructing the intent journal from the published journal yields the same
binding digest, we can validate the lag state WITHOUT weakening checks.
"""
from __future__ import annotations

import json
import pathlib
import shutil
import sys
import tempfile
from dataclasses import replace
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[4]
sys.path.insert(0, str(ROOT / "scripts" / "credgen"))
sys.path.insert(0, str(ROOT / "tests" / "credgen"))

import credgen  # noqa: E402
from state import FencingError, journal_binding_digest  # noqa: E402
from test_fencing import make_argv, make_paths, new_adapter, run_main  # noqa: E402


def main():
    with tempfile.TemporaryDirectory(prefix="verify_intent_") as td:
        root = pathlib.Path(td)
        paths = make_paths(root)
        adapter = new_adapter()
        cap = root / "cap"
        cap.mkdir()
        done = {"v": False}
        original = credgen.rebind_recovery_evidence

        def hook(*a, **k):
            note = k.get("note") or (a[5] if len(a) > 5 else "")
            if "published" in str(note) and not done["v"]:
                shutil.copy2(paths["journal"], cap / "journal.json")
                shutil.copy2(paths["recovery"], cap / "recovery.json")
                done["v"] = True
                raise FencingError("SIM_HARD_KILL")
            return original(*a, **k)

        with mock.patch.object(credgen, "rebind_recovery_evidence", side_effect=hook):
            run_main(make_argv(paths), adapter=adapter)

        j = credgen.read_journal(cap / "journal.json")
        ev = json.loads((cap / "recovery.json").read_text(encoding="utf-8"))
        print(f"journal phase={j.phase} pstate={j.publish_state}")
        print(f"evidence.journal_sha256={ev['journal_sha256'][:16]}")
        print(f"journal_binding_digest(published)={journal_binding_digest(j)[:16]}")

        # Reconstruct intent journal from published journal
        intent = replace(
            j,
            phase="S0.6",
            publish_state="PUBLISH_INTENT",
            publish_receipt_path="",
            publish_receipt_sha256="",
        )
        rebuilt = journal_binding_digest(intent)
        print(f"journal_binding_digest(rebuilt_intent)={rebuilt[:16]}")
        print(f"MATCH evidence binds rebuilt intent: {ev['journal_sha256'] == rebuilt}")

        # Also verify publish_intent_digest is identical between published and rebuilt
        from state import publish_intent_digest
        print(f"publish_intent_digest(published)={publish_intent_digest(j)[:16]}")
        print(f"publish_intent_digest(intent)={publish_intent_digest(intent)[:16]}")
        print(f"intent digest stable: {publish_intent_digest(j) == publish_intent_digest(intent)}")


if __name__ == "__main__":
    main()
