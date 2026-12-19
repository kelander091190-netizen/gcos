"""第四轮 PIR（Publish Intent + Publish Receipt）行为级离线故障注入测试。

全部使用 Fake Adapter、合成凭证与临时目录；不连接 PostgreSQL，不执行真实认证。
"""

from __future__ import annotations

import contextlib
import hashlib
import io
import json
import pathlib
import sys
import tempfile
import unittest
from dataclasses import replace
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "credgen"))
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))

import credgen  # noqa: E402
from fake_adapter import FakePgError, SYNTHETIC_CREDENTIAL  # noqa: E402
from state import (  # noqa: E402
    AuthLedger,
    FencingError,
    build_journal,
    canonical_digest,
    evidence_binding_digest,
    journal_binding_digest,
    make_publish_receipt,
    make_recovery_evidence,
    publish_intent_digest,
    publish_receipt_path,
    read_publish_receipt,
    read_recovery_evidence,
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

OP = "1" * 32
FOREIGN_OP = "2" * 32
RECOVERY_ID = "c" * 32
PUBLISH_NONCE = "d" * 32
TARGET_SHA = hashlib.sha256(SYNTHETIC_CREDENTIAL.encode("utf-8")).hexdigest()


def target_path(paths: dict, op: str = OP) -> pathlib.Path:
    return paths["target"] / ("src5_" + op + ".cred")


def receipt_path(paths: dict, op: str = OP) -> pathlib.Path:
    return publish_receipt_path(paths["target"], op)


def make_ledger(paths: dict, op: str, t08_state: str = "precheck") -> AuthLedger:
    ledger = AuthLedger(ledger_for(paths, op), op)
    ledger.record_precheck_once(NONCE_A)
    if t08_state in ("attempt", "success"):
        ledger.record_t08_attempt_once(NONCE_B)
    if t08_state == "success":
        ledger.record_t08_success_once(NONCE_B)
    return ledger


def build_pir_state(
    paths: dict,
    op: str = OP,
    *,
    phase: str = "S0.6",
    publish_state: str = "PUBLISH_INTENT",
    target_exists: bool = False,
    receipt_exists: bool = False,
    evidence_state: str = "PUBLISH_INTENT",
    evidence_published: bool = False,
    t08_state: str = "precheck",
    target_content: str = SYNTHETIC_CREDENTIAL,
    with_evidence: bool = True,
):
    paths["tmp"].mkdir(parents=True, exist_ok=True)
    paths["target"].mkdir(parents=True, exist_ok=True)
    tmp = paths["tmp"] / ("gcos_credgen_" + op + ".tmp")
    tmp.write_text(SYNTHETIC_CREDENTIAL, encoding="utf-8")
    target = target_path(paths, op)
    if target_exists:
        target.write_text(target_content, encoding="utf-8")
    ledger = make_ledger(paths, op, t08_state)
    journal = build_journal(
        op, 10, BASE_OP, phase, "gcos_credgen_" + op + ".tmp",
        credgen.GCOS_LOCK_DB, 1234,
        commit_status="COMMITTED",
        auth_ledger_path=str(ledger_for(paths, op)),
        auth_ledger_sha256=ledger.digest(),
        auth_precheck_nonce=NONCE_A,
        auth_t08_nonce=NONCE_B,
        recovery_id=RECOVERY_ID,
        target_path=str(target),
        target_name=target.name,
        target_sha256=TARGET_SHA,
        publish_nonce=PUBLISH_NONCE,
        publish_state=publish_state,
    )
    intent_digest = publish_intent_digest(journal)
    journal = replace(journal, publish_intent_sha256=intent_digest)
    receipt = make_publish_receipt(
        op, target, TARGET_SHA, PUBLISH_NONCE, intent_digest, RECOVERY_ID
    )
    if receipt_exists or publish_state == "PUBLISHED":
        write_publish_receipt(receipt_path(paths, op), receipt)
    if publish_state == "PUBLISHED":
        journal = replace(
            journal,
            phase="S0.7",
            publish_receipt_path=str(receipt_path(paths, op)),
            publish_receipt_sha256=receipt.content_sha256,
        )
    if with_evidence:
        evidence = make_recovery_evidence(
            op, "", "00000", evidence_published,
            str(target) if target_exists or evidence_published else "",
            journal_binding_digest(journal), RECOVERY_ID, "pir fixture",
            publish_state=evidence_state,
            target_sha256=TARGET_SHA,
            publish_nonce=PUBLISH_NONCE,
            publish_receipt_path=journal.publish_receipt_path,
            publish_receipt_sha256=journal.publish_receipt_sha256,
            publish_intent_sha256=intent_digest,
        )
        write_recovery_evidence(paths["recovery"], evidence)
    credgen.write_journal(paths["journal"], journal)
    adapter = new_adapter()
    adapter.db_state = {"op_db": op, "generation": 11, "role_oid": 1234}
    return journal, receipt, adapter, target, receipt_path(paths, op)


def build_legacy_state(paths: dict, op: str = OP, published: bool = False):
    paths["tmp"].mkdir(parents=True, exist_ok=True)
    paths["target"].mkdir(parents=True, exist_ok=True)
    (paths["tmp"] / ("gcos_credgen_" + op + ".tmp")).write_text(
        SYNTHETIC_CREDENTIAL, encoding="utf-8"
    )
    target = target_path(paths, op)
    if published:
        target.write_text(SYNTHETIC_CREDENTIAL, encoding="utf-8")
    ledger = make_ledger(paths, op)
    journal = build_journal(
        op, 10, BASE_OP, "S0.5", "gcos_credgen_" + op + ".tmp",
        credgen.GCOS_LOCK_DB, 1234,
        commit_status="COMMITTED",
        auth_ledger_path=str(ledger_for(paths, op)),
        auth_ledger_sha256=ledger.digest(),
        auth_precheck_nonce=NONCE_A,
        auth_t08_nonce=NONCE_B,
        recovery_id=RECOVERY_ID,
    )
    evidence = make_recovery_evidence(
        op, "", "00000", published,
        str(target) if published else "",
        journal_binding_digest(journal), RECOVERY_ID, "legacy fixture",
    )
    write_recovery_evidence(paths["recovery"], evidence)
    credgen.write_journal(paths["journal"], journal)
    adapter = new_adapter()
    adapter.db_state = {"op_db": op, "generation": 11, "role_oid": 1234}
    return journal, adapter, target


def tamper_receipt(path: pathlib.Path, field: str, value: str) -> None:
    data = json.loads(path.read_text(encoding="utf-8"))
    data[field] = value
    data["content_sha256"] = canonical_digest(
        {key: val for key, val in data.items() if key != "content_sha256"}
    )
    path.write_text(json.dumps(data, sort_keys=True) + "\n", encoding="utf-8")


def tamper_evidence(path: pathlib.Path, field: str, value: str) -> None:
    data = json.loads(path.read_text(encoding="utf-8"))
    data[field] = value
    data["content_sha256"] = canonical_digest(
        {key: val for key, val in data.items() if key != "content_sha256"}
    )
    path.write_text(json.dumps(data, sort_keys=True) + "\n", encoding="utf-8")


def side_effect_snapshot(paths: dict) -> dict:
    return {
        "target": sorted((p.name, p.read_bytes()) for p in paths["target"].iterdir() if p.is_file()),
        "ledger": ledger_lines(paths, OP),
    }


def snapshot(paths: dict) -> dict:
    result = {}
    for key in ("journal", "recovery"):
        path = paths[key]
        result[key] = path.read_bytes() if path.is_file() else None
    for name in ("target", "receipt"):
        result[name] = sorted(
            (p.name, p.read_bytes()) for p in paths["target"].iterdir() if p.is_file()
        )
    result["ledger"] = ledger_lines(paths, OP)
    return result


class TestPublishReceiptRepair(unittest.TestCase):
    def test_01_intent_write_failure_prevents_publish(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            adapter = new_adapter()
            original = credgen.write_journal

            def failing(path, journal):
                if journal.phase == "S0.6":
                    raise FencingError("P0001")
                return original(path, journal)

            with mock.patch.object(credgen, "write_journal", side_effect=failing):
                code, out, err = run_main(make_argv(paths), adapter=adapter)
            self.assertEqual(code, 6)
            self.assertEqual(err.strip(), "P0001")
            self.assertEqual(len(adapter.commit_calls), 1)
            self.assertEqual(list(paths["target"].glob("*.cred")), [])
            self.assertFalse(receipt_path(paths).exists())

    def test_02_intent_persisted_before_publish(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            adapter = new_adapter()
            original = credgen.publish_candidate
            observed = []

            def recording(*args, **kwargs):
                j = credgen.read_journal(paths["journal"])
                e = read_recovery_evidence(paths["recovery"])
                observed.append((j.phase, j.publish_state, e.publish_state))
                return original(*args, **kwargs)

            with mock.patch.object(credgen, "publish_candidate", side_effect=recording):
                code, out, err = run_main(make_argv(paths), adapter=adapter)
            self.assertEqual(code, 0, err)
            self.assertEqual(observed[0], ("S0.6", "PUBLISH_INTENT", "PUBLISH_INTENT"))

    def test_03_intent_success_prepublish_crash_resumes(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            adapter = new_adapter()
            original = credgen.publish_candidate
            fail_first = [True]
            successes = []

            def controlled(*args, **kwargs):
                if fail_first[0]:
                    fail_first[0] = False
                    raise FencingError("P0001")
                result = original(*args, **kwargs)
                successes.append(result)
                return result

            with mock.patch.object(credgen, "publish_candidate", side_effect=controlled):
                first_code, _, first_err = run_main(make_argv(paths), adapter=adapter)
                self.assertEqual(first_code, 6)
                self.assertEqual(first_err.strip(), "P0001")
                journal = credgen.read_journal(paths["journal"])
                code, out, err = run_main(make_argv(paths, "resume", op=journal.op), adapter=adapter)
            self.assertEqual(code, 0, err)
            self.assertEqual(len(successes), 1)
            self.assertTrue(target_path(paths, journal.op).is_file())
            self.assertTrue(receipt_path(paths, journal.op).is_file())

    def test_04_publish_success_receipt_write_before_crash_resumes(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            adapter = new_adapter()
            original_publish = credgen.publish_candidate
            successes = []

            def counting_publish(*args, **kwargs):
                result = original_publish(*args, **kwargs)
                successes.append(result)
                return result

            with mock.patch.object(credgen, "publish_candidate", side_effect=counting_publish):
                with mock.patch.object(
                    credgen, "write_publish_receipt", side_effect=FencingError("P0001")
                ):
                    first_code, _, first_err = run_main(make_argv(paths), adapter=adapter)
            self.assertEqual(first_code, 6)
            self.assertEqual(first_err.strip(), "P0001")
            journal = credgen.read_journal(paths["journal"])
            self.assertTrue(target_path(paths, journal.op).is_file())
            self.assertFalse(receipt_path(paths, journal.op).exists())
            with mock.patch.object(credgen, "publish_candidate", side_effect=counting_publish):
                code, out, err = run_main(make_argv(paths, "resume", op=journal.op), adapter=adapter)
            self.assertEqual(code, 0, err)
            self.assertEqual(len(successes), 1)
            self.assertTrue(receipt_path(paths, journal.op).is_file())

    def test_05_receipt_temp_write_failure_fails_closed(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            adapter = new_adapter()

            def partial_write(path, receipt):
                temp = pathlib.Path(path).with_name(pathlib.Path(path).name + ".tmp")
                temp.write_text("partial", encoding="utf-8")
                raise FencingError("P0001")

            with mock.patch.object(credgen, "write_publish_receipt", side_effect=partial_write):
                first_code, _, first_err = run_main(make_argv(paths), adapter=adapter)
            self.assertEqual(first_code, 6)
            self.assertEqual(first_err.strip(), "P0001")
            journal = credgen.read_journal(paths["journal"])
            receipt = receipt_path(paths, journal.op)
            self.assertTrue(receipt.with_name(receipt.name + ".tmp").exists())
            target_before = target_path(paths, journal.op).read_bytes()
            code, out, err = run_main(make_argv(paths, "resume", op=journal.op), adapter=adapter)
            self.assertEqual(code, 6)
            self.assertEqual(err.strip(), "P0001")
            self.assertEqual(target_path(paths, journal.op).read_bytes(), target_before)

    def test_06_receipt_replace_success_journal_update_crash_resumes(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            adapter = new_adapter()
            original = credgen.write_journal

            def failing(path, journal):
                if journal.phase == "S0.7":
                    raise FencingError("P0001")
                return original(path, journal)

            with mock.patch.object(credgen, "write_journal", side_effect=failing):
                first_code, _, first_err = run_main(make_argv(paths), adapter=adapter)
            self.assertEqual(first_code, 6)
            self.assertEqual(first_err.strip(), "P0001")
            journal = credgen.read_journal(paths["journal"])
            self.assertEqual(journal.publish_state, "PUBLISH_INTENT")
            self.assertTrue(receipt_path(paths, journal.op).is_file())
            receipt_before = receipt_path(paths, journal.op).read_bytes()
            code, out, err = run_main(make_argv(paths, "resume", op=journal.op), adapter=adapter)
            self.assertEqual(code, 0, err)
            self.assertEqual(credgen.read_journal(paths["journal"]).phase, "S0.7")
            self.assertEqual(receipt_path(paths, journal.op).read_bytes(), receipt_before)

    def test_07_journal_published_evidence_rebind_crash_resumes(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            adapter = new_adapter()
            original = credgen.rebind_recovery_evidence

            def failing(*args, **kwargs):
                note_value = kwargs.get("note") or (args[5] if len(args) > 5 else "")
                if "published" in str(note_value):
                    raise FencingError("P0001")
                return original(*args, **kwargs)

            with mock.patch.object(credgen, "rebind_recovery_evidence", side_effect=failing):
                first_code, _, first_err = run_main(make_argv(paths), adapter=adapter)
            self.assertEqual(first_code, 6)
            self.assertEqual(first_err.strip(), "P0001")
            journal = credgen.read_journal(paths["journal"])
            self.assertEqual(journal.publish_state, "PUBLISHED")
            code, out, err = run_main(make_argv(paths, "resume", op=journal.op), adapter=adapter)
            self.assertEqual(code, 0, err)
            self.assertEqual(len(ledger_lines(paths, journal.op)), 3)

    def test_08_p4_legacy_false_evidence_fails_closed(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            _, adapter, target = build_legacy_state(paths, OP, published=True)
            before = snapshot(paths)
            code, out, err = run_main(make_argv(paths, "resume", op=OP), adapter=adapter)
            self.assertEqual(code, 6)
            self.assertEqual(err.strip(), "P0001")
            self.assertEqual(snapshot(paths), before)
            self.assertEqual(adapter.commit_calls, [])
            self.assertTrue(target.is_file())

    def test_09_two_consecutive_resumes_are_idempotent(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            adapter = new_adapter()
            original = credgen.write_journal

            def failing(path, journal):
                if journal.phase == "S0.7":
                    raise FencingError("P0001")
                return original(path, journal)

            with mock.patch.object(credgen, "write_journal", side_effect=failing):
                run_main(make_argv(paths), adapter=adapter)
            journal = credgen.read_journal(paths["journal"])
            code, out, err = run_main(make_argv(paths, "resume", op=journal.op), adapter=adapter)
            self.assertEqual(code, 0, err)
            before = side_effect_snapshot(paths)
            second_code, second_out, second_err = run_main(
                make_argv(paths, "resume", op=journal.op), adapter=adapter
            )
            self.assertEqual(second_code, 6)
            self.assertEqual(second_err.strip(), "P0001")
            self.assertEqual(side_effect_snapshot(paths), before)

    def test_10_wrong_target_sha_rejected(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            _, _, adapter, _, _ = build_pir_state(
                paths, OP, target_exists=True, target_content="WRONG"
            )
            code, out, err = run_main(make_argv(paths, "resume", op=OP), adapter=adapter)
            self.assertEqual(code, 6)
            self.assertEqual(err.strip(), "P0001")
            self.assertFalse(receipt_path(paths).exists())

    def test_11_external_target_replacement_rejected(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            _, _, adapter, _, _ = build_pir_state(
                paths, OP, phase="S0.7", publish_state="PUBLISHED",
                target_exists=True, receipt_exists=True,
                evidence_state="PUBLISHED", evidence_published=True,
            )
            receipt_before = receipt_path(paths).read_bytes()
            target_path(paths).write_text("REPLACED", encoding="utf-8")
            code, out, err = run_main(make_argv(paths, "resume", op=OP), adapter=adapter)
            self.assertEqual(code, 6)
            self.assertEqual(err.strip(), "P0001")
            self.assertEqual(receipt_path(paths).read_bytes(), receipt_before)

    def test_12_receipt_missing_with_intent_is_recovered(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            _, _, adapter, _, _ = build_pir_state(
                paths, OP, target_exists=True, receipt_exists=False
            )
            code, out, err = run_main(make_argv(paths, "resume", op=OP), adapter=adapter)
            self.assertEqual(code, 0, err)
            self.assertTrue(receipt_path(paths).is_file())
            self.assertEqual(credgen.read_journal(paths["journal"]).phase, "S0.7")

    def test_13_receipt_content_corruption_rejected(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            _, _, adapter, _, receipt = build_pir_state(
                paths, OP, phase="S0.7", publish_state="PUBLISHED",
                target_exists=True, receipt_exists=True,
                evidence_state="PUBLISHED", evidence_published=True,
            )
            receipt.write_text("damaged", encoding="utf-8")
            code, out, err = run_main(make_argv(paths, "resume", op=OP), adapter=adapter)
            self.assertEqual(code, 6)
            self.assertEqual(err.strip(), "P0001")

    def test_14_receipt_journal_mismatch_rejected(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            _, _, adapter, _, receipt = build_pir_state(
                paths, OP, phase="S0.7", publish_state="PUBLISHED",
                target_exists=True, receipt_exists=True,
                evidence_state="PUBLISHED", evidence_published=True,
            )
            tamper_receipt(receipt, "journal_sha256", "0" * 64)
            code, out, err = run_main(make_argv(paths, "resume", op=OP), adapter=adapter)
            self.assertEqual(code, 6)
            self.assertEqual(err.strip(), "P0001")

    def test_15_receipt_evidence_mismatch_rejected(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            _, _, adapter, _, _ = build_pir_state(
                paths, OP, phase="S0.7", publish_state="PUBLISHED",
                target_exists=True, receipt_exists=True,
                evidence_state="PUBLISHED", evidence_published=True,
            )
            tamper_evidence(paths["recovery"], "publish_nonce", "e" * 32)
            code, out, err = run_main(make_argv(paths, "resume", op=OP), adapter=adapter)
            self.assertEqual(code, 6)
            self.assertEqual(err.strip(), "P0001")

    def test_16_publish_nonce_mismatch_rejected(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            journal, _, adapter, _, _ = build_pir_state(
                paths, OP, target_exists=True
            )
            data = journal.to_dict()
            data["publish_nonce"] = "e" * 32
            paths["journal"].write_text(json.dumps(data, sort_keys=True), encoding="utf-8")
            code, out, err = run_main(make_argv(paths, "resume", op=OP), adapter=adapter)
            self.assertEqual(code, 6)
            self.assertEqual(err.strip(), "P0001")
            self.assertFalse(receipt_path(paths).exists())

    def test_17_foreign_op_file_mixed_rejected(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            journal, _, adapter, _, _ = build_pir_state(paths, OP, target_exists=True)
            foreign_target = target_path(paths, FOREIGN_OP)
            foreign_target.write_text(SYNTHETIC_CREDENTIAL, encoding="utf-8")
            data = journal.to_dict()
            data["target_name"] = foreign_target.name
            data["target_path"] = str(foreign_target)
            paths["journal"].write_text(json.dumps(data, sort_keys=True), encoding="utf-8")
            code, out, err = run_main(make_argv(paths, "resume", op=OP), adapter=adapter)
            self.assertEqual(code, 6)
            self.assertEqual(err.strip(), "P0001")
            self.assertEqual(foreign_target.read_text(encoding="utf-8"), SYNTHETIC_CREDENTIAL)

    def test_18_resume_does_not_repeat_commit(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            adapter = new_adapter()
            original = credgen.write_journal

            def failing(path, journal):
                if journal.phase == "S0.7":
                    raise FencingError("P0001")
                return original(path, journal)

            with mock.patch.object(credgen, "write_journal", side_effect=failing):
                run_main(make_argv(paths), adapter=adapter)
            journal = credgen.read_journal(paths["journal"])
            code, out, err = run_main(make_argv(paths, "resume", op=journal.op), adapter=adapter)
            self.assertEqual(code, 0, err)
            self.assertEqual(adapter.commit_calls, [{"op": journal.op, "generation": 11}])

    def test_19_resume_does_not_repeat_publish(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            adapter = new_adapter()
            original_publish = credgen.publish_candidate
            successes = []

            def counting_publish(*args, **kwargs):
                result = original_publish(*args, **kwargs)
                successes.append(result)
                return result

            with mock.patch.object(credgen, "publish_candidate", side_effect=counting_publish):
                with mock.patch.object(
                    credgen, "write_publish_receipt", side_effect=FencingError("P0001")
                ):
                    run_main(make_argv(paths), adapter=adapter)
                journal = credgen.read_journal(paths["journal"])
                code, out, err = run_main(make_argv(paths, "resume", op=journal.op), adapter=adapter)
            self.assertEqual(code, 0, err)
            self.assertEqual(len(successes), 1)

    def test_20_resume_does_not_repeat_precheck(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            adapter = new_adapter()
            with mock.patch.object(
                credgen, "write_publish_receipt", side_effect=FencingError("P0001")
            ):
                run_main(make_argv(paths), adapter=adapter)
            journal = credgen.read_journal(paths["journal"])
            code, out, err = run_main(make_argv(paths, "resume", op=journal.op), adapter=adapter)
            self.assertEqual(code, 0, err)
            self.assertEqual(sum(c.auth_probes for c in adapter.connection_objects), 1)
            lines = ledger_lines(paths, journal.op)
            self.assertEqual(sum(line.startswith("precheck ") for line in lines), 1)

    def test_21_resume_does_not_repeat_t08(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            adapter = new_adapter()
            with mock.patch.object(
                credgen, "write_publish_receipt", side_effect=FencingError("P0001")
            ):
                run_main(make_argv(paths), adapter=adapter)
            journal = credgen.read_journal(paths["journal"])
            code, out, err = run_main(make_argv(paths, "resume", op=journal.op), adapter=adapter)
            self.assertEqual(code, 0, err)
            before = ledger_lines(paths, journal.op)
            second_code, second_out, second_err = run_main(
                make_argv(paths, "resume", op=journal.op), adapter=adapter
            )
            self.assertEqual(second_code, 6)
            self.assertEqual(second_err.strip(), "P0001")
            self.assertEqual(ledger_lines(paths, journal.op), before)
            self.assertEqual(sum(line.startswith("t08_success ") for line in before), 1)

    def test_22_a16_attempt_state_fails_closed(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            _, _, adapter, _, _ = build_pir_state(
                paths, OP, phase="S0.7", publish_state="PUBLISHED",
                target_exists=True, receipt_exists=True,
                evidence_state="PUBLISHED", evidence_published=True,
                t08_state="attempt",
            )
            before = ledger_lines(paths, OP)
            code, out, err = run_main(make_argv(paths, "resume", op=OP), adapter=adapter)
            self.assertEqual(code, 6)
            self.assertEqual(err.strip(), "P0001")
            self.assertEqual(ledger_lines(paths, OP), before)

    def test_23_sec14_no_secret_leak_on_receipt_failure(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            adapter = new_adapter()

            def leaking_failure(path, receipt):
                raise FakePgError("LEAK-LIKE-STRING-12345")

            with mock.patch.object(credgen, "write_publish_receipt", side_effect=leaking_failure):
                code, out, err = run_main(make_argv(paths), adapter=adapter)
            self.assertEqual(code, 6)
            self.assertEqual(err.strip(), "P0001")
            self.assertNotIn("LEAK-LIKE-STRING", out + err)
            self.assertNotIn(SYNTHETIC_CREDENTIAL, out + err)

    def test_24_legacy_true_evidence_without_pir_fails_closed(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            _, adapter, target = build_legacy_state(paths, OP, published=True)
            before = snapshot(paths)
            code, out, err = run_main(make_argv(paths, "resume", op=OP), adapter=adapter)
            self.assertEqual(code, 6)
            self.assertEqual(err.strip(), "P0001")
            self.assertEqual(snapshot(paths), before)
            self.assertEqual(adapter.commit_calls, [])
            self.assertTrue(target.is_file())


if __name__ == "__main__":
    unittest.main()
