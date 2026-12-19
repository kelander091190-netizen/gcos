"""PIR004 independent audit - field-level diagnosis of W6 hard-crash failure."""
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
from state import FencingError, journal_binding_digest, publish_receipt_path  # noqa: E402
from test_fencing import make_argv, make_paths, new_adapter, run_main  # noqa: E402


def main():
    with tempfile.TemporaryDirectory(prefix="pir_diag_") as td:
        root = pathlib.Path(td)
        paths = make_paths(root)
        adapter = new_adapter()
        snap = root / "snapshot"
        snap.mkdir()
        done = {"v": False}
        original = credgen.rebind_recovery_evidence

        def hook(*a, **k):
            note = k.get("note") or (a[5] if len(a) > 5 else "")
            if "published" in str(note) and not done["v"]:
                for key in ("journal", "recovery"):
                    shutil.copy2(paths[key], snap / paths[key].name)
                for f in paths["target"].glob("*"):
                    shutil.copy2(f, snap / f.name)
                done["v"] = True
                raise FencingError("SIM_HARD_KILL")
            return original(*a, **k)

        with mock.patch.object(credgen, "rebind_recovery_evidence", side_effect=hook):
            run_main(make_argv(paths), adapter=adapter)

        j = credgen.read_journal(snap / "journal.json")
        ev = json.loads((snap / "recovery.json").read_text(encoding="utf-8"))
        op = j.op
        print("== SNAPSHOT STATE ==")
        print(f"journal.phase={j.phase} publish_state={j.publish_state}")
        print(f"journal.target_sha256={j.target_sha256[:12]} publish_nonce={j.publish_nonce[:12]}")
        print(f"journal.publish_intent_sha256={j.publish_intent_sha256[:12]}")
        print(f"journal.publish_receipt_sha256={j.publish_receipt_sha256[:12]}")
        print(f"evidence.publish_state={ev['publish_state']} published={ev['published']}")
        print(f"evidence.journal_sha256={ev['journal_sha256'][:12]}")
        print(f"computed journal_binding_digest={journal_binding_digest(j)[:12]}")
        print(f"journal_sha256 MATCH={ev['journal_sha256'] == journal_binding_digest(j)}")
        print(f"evidence.target_sha256={ev['target_sha256'][:12]}")
        print(f"evidence.publish_intent_sha256={ev['publish_intent_sha256'][:12]}")
        print(f"evidence.publish_receipt_sha256={ev['publish_receipt_sha256']!r}")

        # confirm validate_recovery_evidence branch-by-branch manually
        print("== VALIDATE BRANCHES ==")
        print(f"op match: {ev['op'] == j.op}")
        print(f"journal_sha256 match: {ev['journal_sha256'] == journal_binding_digest(j)}")
        print(f"recovery_id match: {ev['recovery_id'] == j.recovery_id}")
        print(f"publish_state match: {ev['publish_state'] == j.publish_state}")
        print(f"target_sha256 match: {ev['target_sha256'] == j.target_sha256}")
        print(f"publish_nonce match: {ev['publish_nonce'] == j.publish_nonce}")
        print(f"publish_intent_sha256 match: {ev['publish_intent_sha256'] == j.publish_intent_sha256}")

        # inspect recover_publish_state decision inputs
        print("== RECOVER INPUTS ==")
        target = snap / ("src5_" + op + ".cred")
        receipt = publish_receipt_path(snap, op)
        print(f"target_exists={target.is_file()} receipt_exists={receipt.is_file()}")
        if receipt.is_file():
            rcpt = credgen.read_publish_receipt(receipt)
            print(f"receipt.journal_sha256={rcpt.journal_sha256[:12]}")
            print(f"receipt.journal_sha256 == journal.publish_intent_sha256: "
                  f"{rcpt.journal_sha256 == j.publish_intent_sha256}")
            print(f"receipt.content_sha256 == journal.publish_receipt_sha256: "
                  f"{rcpt.content_sha256 == j.publish_receipt_sha256}")
            print(f"file_sha256(target) == journal.target_sha256: "
                  f"{credgen.file_sha256(target) == j.target_sha256}")


if __name__ == "__main__":
    main()
