"""定向修复 A-06/A-16/Journal/RecoveryEvidence 的行为级离线测试。"""

from __future__ import annotations

import contextlib
import hashlib
import io
import json
import multiprocessing as mp
import pathlib
import sys
import tempfile
import traceback
import unittest
from dataclasses import replace
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "credgen"))
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))

import credgen  # noqa: E402
from fake_adapter import SYNTHETIC_CREDENTIAL  # noqa: E402
from state import (  # noqa: E402
    AuthLedger,
    FencingError,
    WindowsNamedMutex,
    build_journal,
    journal_binding_digest,
    make_publish_receipt,
    make_recovery_evidence,
    publish_intent_digest,
    publish_receipt_path,
    read_recovery_evidence,
    safe_error_code,
    write_publish_receipt,
    write_recovery_evidence,
)
from test_fencing import (  # noqa: E402
    BASE_OP,
    NONCE_A,
    NONCE_B,
    ledger_for,
    ledger_lines,
    make_argv,
    make_paths,
    new_adapter,
    run_main,
)


def build_evidence(journal, path, published, target, recovery_id, code="P0001", phase="COMMIT_RESULT_UNKNOWN"):
    evidence = make_recovery_evidence(
        journal.op, phase, code, published, str(target) if published else "",
        journal_binding_digest(journal), recovery_id, "test evidence",
        publish_state=journal.publish_state,
        target_sha256=journal.target_sha256,
        publish_nonce=journal.publish_nonce,
        publish_receipt_path=journal.publish_receipt_path,
        publish_receipt_sha256=journal.publish_receipt_sha256,
        publish_intent_sha256=journal.publish_intent_sha256,
    )
    write_recovery_evidence(path, evidence)
    return replace(journal, recovery_id=recovery_id)


def prepare_resume(
    paths,
    op,
    commit_status,
    db_state,
    with_evidence=False,
    published=False,
    t08_state="precheck",
):
    paths["tmp"].mkdir(parents=True, exist_ok=True)
    paths["target"].mkdir(parents=True, exist_ok=True)
    tmp = paths["tmp"] / ("gcos_credgen_" + op + ".tmp")
    tmp.write_text(SYNTHETIC_CREDENTIAL, encoding="utf-8")
    target = paths["target"] / ("src5_" + op + ".cred")
    if published:
        target.write_text(SYNTHETIC_CREDENTIAL, encoding="utf-8")
    ledger_path = ledger_for(paths, op)
    ledger = AuthLedger(ledger_path, op)
    ledger.record_precheck_once(NONCE_A)
    if t08_state in ("attempt", "success"):
        ledger.record_t08_attempt_once(NONCE_B)
    if t08_state == "success":
        ledger.record_t08_success_once(NONCE_B)
    recovery_id = "c" * 32
    journal = build_journal(
        op, 10, BASE_OP, "S6" if with_evidence else "S3",
        "gcos_credgen_" + op + ".tmp", credgen.GCOS_LOCK_DB, 1234,
        commit_status=commit_status,
        auth_ledger_path=str(ledger_path),
        auth_ledger_sha256=ledger.digest(),
        auth_precheck_nonce=NONCE_A,
        auth_t08_nonce=NONCE_B,
        recovery_id=recovery_id,
    )
    if published:
        target_sha256 = hashlib.sha256(SYNTHETIC_CREDENTIAL.encode("utf-8")).hexdigest()
        intent = replace(
            journal,
            phase="S0.6",
            publish_state="PUBLISH_INTENT",
            target_path=str(target),
            target_name=target.name,
            target_sha256=target_sha256,
            publish_nonce="d" * 32,
            publish_receipt_path="",
            publish_receipt_sha256="",
            publish_intent_sha256="",
        )
        intent = replace(intent, publish_intent_sha256=publish_intent_digest(intent))
        receipt_path = publish_receipt_path(paths["target"], op)
        receipt = make_publish_receipt(
            op, target, target_sha256, intent.publish_nonce,
            intent.publish_intent_sha256, recovery_id,
        )
        write_publish_receipt(receipt_path, receipt)
        journal = replace(
            intent,
            phase="S0.7",
            publish_state="PUBLISHED",
            publish_receipt_path=str(receipt_path),
            publish_receipt_sha256=receipt.content_sha256,
        )
    if with_evidence:
        journal = build_evidence(
            journal, paths["recovery"], published, target, recovery_id
        )
    credgen.write_journal(paths["journal"], journal)
    adapter = new_adapter()
    adapter.db_state = db_state
    return journal, adapter


def _precheck_worker(path, op, nonce, queue):
    try:
        ledger = AuthLedger.open_existing(path, op)
        ledger.record_precheck_once(nonce)
        queue.put("ok")
    except BaseException as exc:
        queue.put(("error", safe_error_code(exc)))


class TestA06CommitRecovery(unittest.TestCase):
    def test_not_started_with_base_state_resumes(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            op = "1" * 32
            _, adapter = prepare_resume(
                paths, op, "NOT_STARTED",
                {"op_db": BASE_OP, "generation": 10, "role_oid": 1234},
            )
            code, out, err = run_main(make_argv(paths, "resume", op=op), adapter=adapter)
            self.assertEqual(code, 0, err)
            self.assertEqual(len(adapter.commit_calls), 1)
            self.assertEqual(json.loads(out)["op"], op)
            self.assertTrue((paths["target"] / ("src5_" + op + ".cred")).is_file())

    def test_not_started_with_mismatched_state_rejected(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            op = "1" * 32
            _, adapter = prepare_resume(
                paths, op, "NOT_STARTED",
                {"op_db": BASE_OP, "generation": 12, "role_oid": 1234},
            )
            code, out, err = run_main(make_argv(paths, "resume", op=op), adapter=adapter)
            self.assertEqual(code, 6)
            self.assertEqual(err.strip(), "P0001")
            self.assertEqual(adapter.commit_calls, [])
            self.assertFalse((paths["target"] / ("src5_" + op + ".cred")).exists())

    def test_unknown_with_committed_db_does_not_recommit(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            op = "1" * 32
            _, adapter = prepare_resume(
                paths, op, "UNKNOWN",
                {"op_db": op, "generation": 11, "role_oid": 1234},
                with_evidence=True, published=True,
            )
            code, out, err = run_main(make_argv(paths, "resume", op=op), adapter=adapter)
            self.assertEqual(code, 0, err)
            self.assertEqual(adapter.commit_calls, [])

    def test_unknown_with_uncommitted_db_resumes(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            op = "1" * 32
            _, adapter = prepare_resume(
                paths, op, "UNKNOWN",
                {"op_db": BASE_OP, "generation": 10, "role_oid": 1234},
                with_evidence=True, published=False,
            )
            code, out, err = run_main(make_argv(paths, "resume", op=op), adapter=adapter)
            self.assertEqual(code, 0, err)
            self.assertEqual(len(adapter.commit_calls), 1)
            self.assertTrue((paths["target"] / ("src5_" + op + ".cred")).is_file())

    def test_unknown_with_indeterminate_state_fails_closed(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            op = "1" * 32
            _, adapter = prepare_resume(
                paths, op, "UNKNOWN",
                {"op_db": "9" * 32, "generation": 11, "role_oid": 1234},
                with_evidence=True, published=False,
            )
            code, out, err = run_main(make_argv(paths, "resume", op=op), adapter=adapter)
            self.assertEqual(code, 6)
            self.assertEqual(err.strip(), "P0001")
            self.assertEqual(adapter.commit_calls, [])

    def test_commit_disconnect_after_success_is_recoverable_without_recommit(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            adapter = new_adapter()
            adapter.injection["commit_disconnect_after_success"] = True
            code, out, err = run_main(make_argv(paths), adapter=adapter)
            self.assertEqual(code, 6)
            self.assertEqual(err.strip(), "08006")
            journal = credgen.read_journal(paths["journal"])
            self.assertEqual(journal.commit_status, "UNKNOWN")
            self.assertEqual(journal.failed_phase, "COMMIT_RESULT_UNKNOWN")
            self.assertEqual(read_recovery_evidence(paths["recovery"]).code, "08006")
            code, out, err = run_main(make_argv(paths, "resume", op=journal.op), adapter=adapter)
            self.assertEqual(code, 0, err)
            self.assertEqual(adapter.commit_calls, [
                {"op": journal.op, "generation": 11}
            ])

    def test_outer_exception_does_not_overwrite_unknown_commit_status(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            adapter = new_adapter()
            adapter.injection["commit_unknown"] = True
            code, out, err = run_main(make_argv(paths), adapter=adapter)
            self.assertEqual(code, 6)
            journal = credgen.read_journal(paths["journal"])
            self.assertEqual(journal.commit_status, "UNKNOWN")
            self.assertEqual(journal.failed_phase, "COMMIT_RESULT_UNKNOWN")
            self.assertEqual(journal.phase, "S6")

    def test_committed_journal_with_uncommitted_db_is_rejected(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            op = "1" * 32
            _, adapter = prepare_resume(
                paths, op, "COMMITTED",
                {"op_db": BASE_OP, "generation": 10, "role_oid": 1234},
            )
            code, out, err = run_main(make_argv(paths, "resume", op=op), adapter=adapter)
            self.assertEqual(code, 6)
            self.assertEqual(err.strip(), "P0001")
            self.assertEqual(adapter.commit_calls, [])


class TestA16AuthLedger(unittest.TestCase):
    def test_rotate_t08_failure_then_resume_has_no_second_precheck_or_t08(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            adapter = new_adapter()
            run_main(make_argv(paths, candidate="SYNTHETIC_T08_FAIL"), adapter=adapter)
            op = credgen.read_journal(paths["journal"]).op
            before = ledger_lines(paths, op)
            code, out, err = run_main(make_argv(paths, "resume", op=op), adapter=adapter)
            self.assertEqual(code, 6)
            self.assertEqual(err.strip(), "P0001")
            self.assertEqual(ledger_lines(paths, op), before)
            self.assertEqual(sum(1 for x in before if x.startswith("precheck ")), 1)
            self.assertEqual(sum(1 for x in before if x.startswith("t08_")), 1)

    def test_replaced_ledger_is_detected(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            op = "1" * 32
            prepare_resume(paths, op, "COMMITTED", {"op_db": op, "generation": 11, "role_oid": 1234})
            ledger_for(paths, op).write_text("precheck " + op + " " + NONCE_B + "\n", encoding="utf-8")
            code, out, err = run_main(make_argv(paths, "resume", op=op), adapter=new_adapter())
            self.assertEqual(code, 6)
            self.assertEqual(err.strip(), "P0001")

    def test_missing_ledger_is_rejected(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            op = "1" * 32
            prepare_resume(paths, op, "COMMITTED", {"op_db": op, "generation": 11, "role_oid": 1234})
            ledger_for(paths, op).unlink()
            code, out, err = run_main(make_argv(paths, "resume", op=op), adapter=new_adapter())
            self.assertEqual(code, 6)
            self.assertEqual(err.strip(), "P0001")

    def test_changed_op_identity_is_rejected(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            op = "1" * 32
            prepare_resume(paths, op, "COMMITTED", {"op_db": op, "generation": 11, "role_oid": 1234})
            code, out, err = run_main(make_argv(paths, "resume", op="2" * 32), adapter=new_adapter())
            self.assertEqual(code, 6)
            self.assertEqual(err.strip(), "P0001")

    def test_corrupted_ledger_is_detected(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            op = "1" * 32
            _, adapter = prepare_resume(
                paths, op, "COMMITTED", {"op_db": op, "generation": 11, "role_oid": 1234}
            )
            ledger_for(paths, op).write_text("not-a-ledger-line\n", encoding="utf-8")
            code, out, err = run_main(make_argv(paths, "resume", op=op), adapter=adapter)
            self.assertEqual(code, 6)
            self.assertEqual(err.strip(), "P0001")

    def test_duplicate_precheck_record_is_detected(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            op = "1" * 32
            journal, adapter = prepare_resume(
                paths, op, "COMMITTED", {"op_db": op, "generation": 11, "role_oid": 1234},
                t08_state="success",
            )
            ledger_path = ledger_for(paths, op)
            ledger = AuthLedger.open_existing(ledger_path, op)
            with ledger_path.open("a", encoding="utf-8") as handle:
                handle.write("precheck " + op + " " + NONCE_A + "\n")
            journal = replace(journal, auth_ledger_sha256=ledger.digest())
            credgen.write_journal(paths["journal"], journal)
            code, out, err = run_main(make_argv(paths, "resume", op=op), adapter=adapter)
            self.assertEqual(code, 6)
            self.assertEqual(err.strip(), "P0001")

    def test_concurrent_precheck_is_blocked(self):
        with tempfile.TemporaryDirectory() as td:
            op = "1" * 32
            path = pathlib.Path(td) / "ledger"
            AuthLedger(path, op)
            ctx = mp.get_context("spawn")
            queue = ctx.Queue()
            with WindowsNamedMutex("Local\\GCOS_credgen_auth_" + op):
                proc = ctx.Process(target=_precheck_worker, args=(str(path), op, NONCE_A, queue))
                proc.start()
                proc.join(10)
            self.assertFalse(proc.is_alive())
            self.assertEqual(queue.get(timeout=2), ("error", "55P03"))
            self.assertEqual(path.read_text(encoding="utf-8"), "")


class TestJournalAndEvidence(unittest.TestCase):
    def test_journal_write_failure_during_recovery_is_not_swallowed(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            adapter = new_adapter()
            adapter.injection["commit_unknown"] = True
            original = credgen.write_journal

            def failing(path, journal):
                if journal.phase == "S6":
                    raise FencingError("P0001")
                return original(path, journal)

            with mock.patch.object(credgen, "write_journal", side_effect=failing):
                code, out, err = run_main(make_argv(paths), adapter=adapter)
            self.assertEqual(code, 6)
            self.assertEqual(err.strip(), "P0001")
            self.assertTrue(paths["recovery"].is_file())
            journal = credgen.read_journal(paths["journal"])
            self.assertNotEqual(journal.phase, "S6")
            self.assertEqual(list(paths["target"].glob("*.cred")), [])

    def test_evidence_write_failure_leaves_journal_unchanged(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            adapter = new_adapter()
            adapter.injection["commit_unknown"] = True

            def failing(path, evidence):
                raise FencingError("P0001")

            with mock.patch.object(credgen, "write_recovery_evidence", side_effect=failing):
                code, out, err = run_main(make_argv(paths), adapter=adapter)
            self.assertEqual(code, 6)
            self.assertEqual(err.strip(), "P0001")
            self.assertFalse(paths["recovery"].exists())
            journal = credgen.read_journal(paths["journal"])
            self.assertNotEqual(journal.phase, "S6")
            self.assertEqual(list(paths["target"].glob("*.cred")), [])

    def test_evidence_is_read_exactly_once_and_later_change_is_ignored(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            op = "1" * 32
            _, adapter = prepare_resume(
                paths, op, "UNKNOWN",
                {"op_db": op, "generation": 11, "role_oid": 1234},
                with_evidence=True, published=True,
            )
            original = credgen.read_recovery_evidence
            calls = []

            def counting(path):
                calls.append(path)
                evidence = original(path)
                pathlib.Path(path).write_text("damaged after first read\n", encoding="utf-8")
                return evidence

            with mock.patch.object(credgen, "read_recovery_evidence", side_effect=counting):
                code, out, err = run_main(make_argv(paths, "resume", op=op), adapter=adapter)
            self.assertEqual(code, 0, err)
            self.assertEqual(len(calls), 1)

    def test_evidence_content_damage_is_rejected(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            op = "1" * 32
            _, adapter = prepare_resume(
                paths, op, "UNKNOWN",
                {"op_db": op, "generation": 11, "role_oid": 1234},
                with_evidence=True, published=True,
            )
            paths["recovery"].write_text("damaged\n", encoding="utf-8")
            code, out, err = run_main(make_argv(paths, "resume", op=op), adapter=adapter)
            self.assertEqual(code, 6)
            self.assertEqual(err.strip(), "P0001")

    def test_evidence_journal_mismatch_is_rejected(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            op = "1" * 32
            journal, adapter = prepare_resume(
                paths, op, "UNKNOWN",
                {"op_db": op, "generation": 11, "role_oid": 1234},
                with_evidence=True, published=True,
            )
            evidence = read_recovery_evidence(paths["recovery"])
            tampered = replace(evidence, journal_sha256="0" * 64)
            tampered = replace(tampered, content_sha256="")
            from state import evidence_binding_digest
            tampered = replace(tampered, content_sha256=evidence_binding_digest(tampered))
            paths["recovery"].write_text(json.dumps(tampered.to_dict(), sort_keys=True) + "\n", encoding="utf-8")
            code, out, err = run_main(make_argv(paths, "resume", op=op), adapter=adapter)
            self.assertEqual(code, 6)
            self.assertEqual(err.strip(), "P0001")

    def test_evidence_operation_mismatch_is_rejected(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            op = "1" * 32
            prepare_resume(
                paths, op, "UNKNOWN",
                {"op_db": op, "generation": 11, "role_oid": 1234},
                with_evidence=True, published=True,
            )
            other = "2" * 32
            journal = credgen.read_journal(paths["journal"])
            evidence = read_recovery_evidence(paths["recovery"])
            from state import evidence_binding_digest
            evidence = replace(evidence, op=other)
            evidence = replace(evidence, content_sha256=evidence_binding_digest(evidence))
            paths["recovery"].write_text(json.dumps(evidence.to_dict(), sort_keys=True) + "\n", encoding="utf-8")
            code, out, err = run_main(make_argv(paths, "resume", op=op), adapter=new_adapter())
            self.assertEqual(code, 6)
            self.assertEqual(err.strip(), "P0001")


if __name__ == "__main__":
    unittest.main()
