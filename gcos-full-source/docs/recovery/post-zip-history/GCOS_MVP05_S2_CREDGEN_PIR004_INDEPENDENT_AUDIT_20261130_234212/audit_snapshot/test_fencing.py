"""Rev5 源码关闭项与恢复/认证定向修复的离线单元、负向测试。"""

from __future__ import annotations

import contextlib
import io
import json
import pathlib
import re
import subprocess
import sys
import tempfile
import unittest
from dataclasses import replace
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "credgen"))
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))

import credgen  # noqa: E402
import production_adapter  # noqa: E402
import t08_auth_gate  # noqa: E402
from fake_adapter import Adapter, SYNTHETIC_CREDENTIAL  # noqa: E402
from state import (  # noqa: E402
    AuthLedger,
    FencingError,
    build_journal,
    check_phase_transition,
    emit_safe_pgcode,
    five_way_equal,
    parse_op_from_name,
    read_recovery_evidence,
    safe_delete_tmp,
    validate_op,
)

ADAPTER_PATH = pathlib.Path(__file__).with_name("fake_adapter.py").resolve()
CREDGEN_SOURCE = (ROOT / "scripts" / "credgen" / "credgen.py").read_text(encoding="utf-8")
T08_SOURCE = (ROOT / "scripts" / "credgen" / "t08_auth_gate.py").read_text(encoding="utf-8")
STATE_SOURCE = (ROOT / "scripts" / "credgen" / "state.py").read_text(encoding="utf-8")
PRODUCTION_SOURCE = (ROOT / "scripts" / "credgen" / "production_adapter.py").read_text(encoding="utf-8")
BASE_OP = "0" * 32
NONCE_A = "a" * 32
NONCE_B = "b" * 32


def make_paths(root: pathlib.Path) -> dict:
    return {
        "tmp": root / "tmp",
        "target": root / "target",
        "journal": root / "journal.json",
        "recovery": root / "recovery.json",
    }


def ledger_for(paths: dict, op: str) -> pathlib.Path:
    return paths["target"] / ("gcos_auth_" + op + ".ledger")


def ledger_lines(paths: dict, op: str) -> list[str]:
    path = ledger_for(paths, op)
    return path.read_text(encoding="utf-8").splitlines() if path.is_file() else []


def make_argv(
    paths: dict,
    command: str = "rotate",
    op: str | None = None,
    candidate: str = SYNTHETIC_CREDENTIAL,
) -> list[str]:
    argv = [
        command,
        "--host", "127.0.0.1",
        "--port", "5432",
        "--role", "role_a",
        "--tmp-dir", str(paths["tmp"]),
        "--target-dir", str(paths["target"]),
        "--journal-path", str(paths["journal"]),
        "--candidate-ref", candidate,
        "--recovery-path", str(paths["recovery"]),
        "--timeout", "1.0",
    ]
    if op is not None:
        argv.extend(["--op", op])
    return argv


def run_main(argv: list[str], adapter=None):
    out, err = io.StringIO(), io.StringIO()
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        code = credgen.main(argv, adapter=adapter)
    return code, out.getvalue(), err.getvalue()


def new_adapter():
    adapter = Adapter()
    adapter.baseline = (10, BASE_OP, 1234)
    adapter.db_state = {"op_db": BASE_OP, "generation": 11, "role_oid": 1234}
    return adapter


def make_resume_journal(
    paths: dict,
    op: str,
    commit_status: str = "COMMITTED",
    phase: str = "S3",
) -> credgen.Journal:
    ledger_path = ledger_for(paths, op)
    ledger_path.parent.mkdir(parents=True, exist_ok=True)
    ledger = AuthLedger.open_existing(ledger_path, op) if ledger_path.exists() else AuthLedger(ledger_path, op)
    if ledger.t08_state() == "NO_PRECHECK":
        ledger.record_precheck_once(NONCE_A)
    return build_journal(
        op, 10, BASE_OP, phase, "gcos_credgen_" + op + ".tmp", credgen.GCOS_LOCK_DB, 1234,
        commit_status=commit_status,
        auth_ledger_path=str(ledger_path),
        auth_ledger_sha256=ledger.digest(),
        auth_precheck_nonce=NONCE_A,
        auth_t08_nonce=NONCE_B,
    )


class TestStaticSecurity(unittest.TestCase):
    def test_no_secret_output_primitives(self):
        combined = CREDGEN_SOURCE + T08_SOURCE + STATE_SOURCE + PRODUCTION_SOURCE
        for token in (
            "str(exc)",
            "repr(exc)",
            "repr(conn)",
            "traceback",
            "os.environ",
            "print(",
        ):
            with self.subTest(token=token):
                self.assertNotIn(token, combined)

    def test_t08_is_independent_process(self):
        self.assertNotIn("import t08_auth_gate", CREDGEN_SOURCE)
        self.assertNotIn("from t08_auth_gate", CREDGEN_SOURCE)
        self.assertIn("subprocess.run", CREDGEN_SOURCE)
        self.assertIn('if __name__ == "__main__":', T08_SOURCE)
        self.assertIn("auth_ok", T08_SOURCE)
        self.assertIn("transaction_read_only", T08_SOURCE)

    def test_no_auto_recovery_or_takeover(self):
        for token in ("auto_retry", "auto_recovery", "auto_resume"):
            self.assertNotIn(token, CREDGEN_SOURCE)
        self.assertIn("--op", CREDGEN_SOURCE)

    def test_only_safe_output_fields(self):
        self.assertEqual(
            credgen.SAFE_OUTPUT_FIELDS,
            ("auth_ok", "pgcode", "current_user", "transaction_read_only"),
        )
        self.assertEqual(
            t08_auth_gate.SAFE_OUTPUT_FIELDS,
            ("auth_ok", "pgcode", "current_user", "transaction_read_only"),
        )

    def test_cli_adapter_injection_rejected(self):
        for flag in ("--adapter-path", "--counter-path", "--test-adapter", "--auth-ledger"):
            with self.subTest(flag=flag):
                self.assertIn(flag, credgen.FORBIDDEN_CLI_PREFIXES)
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            argv = make_argv(paths) + ["--auth-ledger", "C:/evil.ledger"]
            code, out, err = run_main(argv, adapter=new_adapter())
            self.assertEqual(code, 6)
            self.assertEqual(err.strip(), "P0001")
            self.assertEqual(out, "")

    def test_production_adapter_source_and_wrong_db_fail_before_import(self):
        self.assertIn("import psycopg2", PRODUCTION_SOURCE)
        self.assertIsNone(re.search(r"^import psycopg2", PRODUCTION_SOURCE, re.M))
        self.assertIn("psycopg2.connect(", PRODUCTION_SOURCE)
        self.assertIn("password=password", PRODUCTION_SOURCE)
        self.assertIn("commit_generation", PRODUCTION_SOURCE)
        with self.assertRaises(RuntimeError):
            production_adapter.Adapter().connect(
                host="127.0.0.1", port=5432, database="other",
                user="role_a", password="x", application_name="x",
            )


class TestSec14(unittest.TestCase):
    def test_pgcode_whitelist_maps_arbitrary_text(self):
        err = FencingError("LEAK-LIKE-STRING-12345")
        self.assertEqual(err.safe_output(), "P0001")
        stream = io.StringIO()
        emit_safe_pgcode("LEAK-LIKE-STRING-12345", stream)
        self.assertEqual(stream.getvalue(), "P0001\n")
        err2 = FencingError("28P01")
        self.assertEqual(err2.safe_output(), "28P01")

    def test_t08_argparse_failure_has_no_usage_output(self):
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = t08_auth_gate.main(["--role", "role_a"])
        self.assertEqual(code, 6)
        self.assertEqual(err.getvalue(), "P0001\n")
        self.assertNotIn("usage", err.getvalue().lower())
        self.assertEqual(out.getvalue(), "")

    def test_subprocess_stderr_arbitrary_text_mapped_to_p0001(self):
        completed = subprocess.CompletedProcess(
            args=[], returncode=6,
            stdout="",
            stderr="usage: t08_auth_gate LEAK-LIKE-STRING-12345\n",
        )
        with mock.patch.object(credgen.subprocess, "run", return_value=completed):
            with self.assertRaises(FencingError) as ctx:
                credgen.run_t08(
                    "127.0.0.1", 5432, "role_a",
                    pathlib.Path("unused"), pathlib.Path("ledger"), NONCE_B, BASE_OP,
                )
        self.assertEqual(ctx.exception.pgcode, "P0001")

    def test_t08_rejects_non_whitelisted_adapter_path(self):
        with self.assertRaises(t08_auth_gate.GateError):
            t08_auth_gate.load_adapter(str(pathlib.Path("C:/nonexistent/evil_adapter.py")))


class TestRotateFlow(unittest.TestCase):
    def test_full_rotate_writes_db_target_generation_and_ledger(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            adapter = new_adapter()
            code, out, err = run_main(make_argv(paths), adapter=adapter)
            self.assertEqual(code, 0, err)
            result = json.loads(out)
            op = result["op"]
            self.assertEqual(adapter.commit_calls, [{"op": op, "generation": 11}])
            journal = credgen.read_journal(paths["journal"])
            self.assertEqual(journal.phase, "S0.7")
            self.assertEqual(journal.publish_state, "PUBLISHED")
            self.assertEqual(journal.commit_status, "COMMITTED")
            self.assertEqual(journal.expected_generation, 11)
            lines = ledger_lines(paths, op)
            self.assertEqual(len(lines), 3)
            self.assertRegex(lines[0], r"^precheck " + op + r" [0-9a-f]{32}$")
            self.assertRegex(lines[1], r"^t08_attempt " + op + r" [0-9a-f]{32}$")
            self.assertRegex(lines[2], r"^t08_success " + op + r" [0-9a-f]{32}$")
            self.assertEqual(len(list(paths["target"].glob("*.cred"))), 1)
            self.assertTrue(paths["recovery"].exists())
            self.assertEqual(read_recovery_evidence(paths["recovery"]).publish_state, "PUBLISHED")
            self.assertTrue((paths["target"] / ("gcos_publish_" + op + ".receipt")).is_file())

    def test_baseline_read_after_lock_and_generation(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            adapter = new_adapter()
            code, out, err = run_main(make_argv(paths), adapter=adapter)
            self.assertEqual(code, 0, err)
            self.assertLess(adapter.events.index("lock_acquire"), adapter.events.index("baseline_read"))
            self.assertLess(adapter.events.index("baseline_read"), adapter.events.index("commit_generation"))
            self.assertLess(adapter.events.index("commit_generation"), adapter.events.index("auth_probe"))
            journal = credgen.read_journal(paths["journal"])
            self.assertEqual(journal.generation, 10)
            self.assertEqual(journal.base_op, BASE_OP)
            self.assertEqual(json.loads(out)["generation"], 10)

    def test_precheck_connection_objects_are_independent(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            adapter = new_adapter()
            code, out, err = run_main(make_argv(paths), adapter=adapter)
            self.assertEqual(code, 0, err)
            self.assertEqual(len(adapter.connection_objects), 2)
            self.assertIsNot(adapter.connection_objects[0], adapter.connection_objects[1])
            self.assertEqual(adapter.connect_calls[0]["application_name"], "gcos-credgen")
            self.assertEqual(adapter.connect_calls[1]["application_name"], "gcos-credgen-precheck")

    def test_password_parameter_and_no_secret_output(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            adapter = new_adapter()
            code, out, err = run_main(make_argv(paths), adapter=adapter)
            self.assertEqual(code, 0, err)
            for call in adapter.connect_calls:
                self.assertIn("password", call)
                self.assertNotIn("dsn", call)
                self.assertEqual(call["password"], SYNTHETIC_CREDENTIAL)
            self.assertNotIn(SYNTHETIC_CREDENTIAL, out + err)

    def test_precheck_failure_does_not_publish(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            adapter = new_adapter()
            adapter.injection["auth_probe"] = "28P01"
            code, out, err = run_main(make_argv(paths), adapter=adapter)
            self.assertEqual(code, 6)
            self.assertEqual(err.strip(), "28P01")
            self.assertEqual(list(paths["target"].glob("*.cred")), [])
            op = credgen.read_journal(paths["journal"]).op
            self.assertEqual(ledger_lines(paths, op), [])

    def test_t08_failure_enters_manual_recovery_after_publish(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            adapter = new_adapter()
            code, out, err = run_main(make_argv(paths, candidate="SYNTHETIC_T08_FAIL"), adapter=adapter)
            self.assertEqual(code, 6)
            self.assertEqual(err.strip(), "28P01")
            journal = credgen.read_journal(paths["journal"])
            self.assertEqual(journal.phase, "S6")
            self.assertEqual(journal.failed_phase, "T08")
            evidence = read_recovery_evidence(paths["recovery"])
            self.assertEqual(evidence.code, "28P01")
            self.assertTrue(evidence.published)
            self.assertEqual(len(list(paths["target"].glob("*.cred"))), 1)
            lines = ledger_lines(paths, journal.op)
            self.assertEqual(len(lines), 2)
            self.assertTrue(lines[0].startswith("precheck "))
            self.assertTrue(lines[1].startswith("t08_attempt "))

    def test_resume_after_published_t08_failure_refuses_second_t08(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            adapter = new_adapter()
            code, out, err = run_main(make_argv(paths, candidate="SYNTHETIC_T08_FAIL"), adapter=adapter)
            self.assertEqual(code, 6, err)
            op = credgen.read_journal(paths["journal"]).op
            before = ledger_lines(paths, op)
            code, out, err = run_main(make_argv(paths, command="resume", op=op), adapter=adapter)
            self.assertEqual(code, 6)
            self.assertEqual(err.strip(), "P0001")
            self.assertEqual(ledger_lines(paths, op), before)
            self.assertEqual(len(list(paths["target"].glob("*.cred"))), 1)

    def test_commit_failures_map_to_recovery_state(self):
        cases = (
            ("commit_failed", "P0001", "FAILED", "COMMIT_PENDING"),
            ("commit_unknown", "P0001", "UNKNOWN", "COMMIT_RESULT_UNKNOWN"),
            ("commit_disconnect_after_success", "08006", "UNKNOWN", "COMMIT_RESULT_UNKNOWN"),
        )
        for injection, expected_code, expected_status, expected_phase in cases:
            with self.subTest(injection=injection), tempfile.TemporaryDirectory() as td:
                paths = make_paths(pathlib.Path(td))
                adapter = new_adapter()
                adapter.injection[injection] = True
                code, out, err = run_main(make_argv(paths), adapter=adapter)
                self.assertEqual(code, 6)
                self.assertEqual(err.strip(), expected_code)
                journal = credgen.read_journal(paths["journal"])
                self.assertEqual(journal.phase, "S6")
                self.assertEqual(journal.commit_status, expected_status)
                evidence = read_recovery_evidence(paths["recovery"])
                self.assertEqual(evidence.failed_phase, expected_phase)
                self.assertEqual(evidence.code, expected_code)
                self.assertFalse(evidence.published)
                self.assertEqual(list(paths["target"].glob("*.cred")), [])


class TestRecoveryFlow(unittest.TestCase):
    def make_journal(self, op: str, tmp_name: str | None = None) -> credgen.Journal:
        return credgen.Journal(
            op=op,
            generation=10,
            base_op=BASE_OP,
            phase="S3",
            tmp_name=tmp_name or ("gcos_credgen_" + op + ".tmp"),
            op_db=credgen.GCOS_LOCK_DB,
            role_oid=1234,
            expected_generation=11,
            commit_status="COMMITTED",
        )

    def test_five_way_equal_wrong_journal_db(self):
        op = "1" * 32
        journal = self.make_journal(op)
        wrong = replace(journal, op_db="other_db")
        with self.assertRaises(FencingError):
            five_way_equal(op, wrong, "gcos_credgen_" + op + ".tmp", op, 11, 1234)

    def test_journal_is_read_exactly_once_during_resume(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            op = "1" * 32
            journal = make_resume_journal(paths, op)
            credgen.write_journal(paths["journal"], journal)
            tmp = paths["tmp"] / ("gcos_credgen_" + op + ".tmp")
            tmp.parent.mkdir(parents=True, exist_ok=True)
            tmp.write_text(SYNTHETIC_CREDENTIAL, encoding="utf-8")
            adapter = new_adapter()
            adapter.db_state = {"op_db": op, "generation": 11, "role_oid": 1234}
            original = credgen.read_journal
            calls = []

            def counting(path):
                calls.append(path)
                return original(path)

            with mock.patch.object(credgen, "read_journal", side_effect=counting):
                code, out, err = run_main(
                    make_argv(paths, command="resume", op=op), adapter=adapter
                )
            self.assertEqual(code, 0, err)
            self.assertEqual(len(calls), 1)

    def test_target_exists_without_recovery_evidence_rejected(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            op = "1" * 32
            credgen.write_journal(paths["journal"], make_resume_journal(paths, op))
            paths["target"].mkdir(parents=True, exist_ok=True)
            (paths["target"] / ("src5_" + op + ".cred")).write_text(SYNTHETIC_CREDENTIAL, encoding="utf-8")
            code, out, err = run_main(make_argv(paths, command="resume", op=op), adapter=new_adapter())
            self.assertEqual(code, 6)
            self.assertEqual(err.strip(), "P0001")

    def test_tmp_ownership_rules(self):
        with tempfile.TemporaryDirectory() as td:
            root = pathlib.Path(td)
            op = "1" * 32
            other = "2" * 32
            journal = self.make_journal(op)
            own = root / ("gcos_credgen_" + op + ".tmp")
            foreign = root / ("gcos_credgen_" + other + ".tmp")
            own.write_text(SYNTHETIC_CREDENTIAL, encoding="utf-8")
            foreign.write_text(SYNTHETIC_CREDENTIAL, encoding="utf-8")
            safe_delete_tmp(own, journal, op)
            with self.assertRaises(FencingError):
                safe_delete_tmp(foreign, journal, op)
            self.assertFalse(own.exists())
            self.assertTrue(foreign.exists())
            self.assertNotIn(".unlink(", CREDGEN_SOURCE)

    def test_five_way_equal_fail_closed_cases(self):
        op = "1" * 32
        journal = self.make_journal(op)
        cases = [
            ("wrong_op", "2" * 32, None, {"op_db": op, "generation": 11, "role_oid": 1234}),
            ("wrong_tmp", op, "gcos_credgen_" + ("3" * 32) + ".tmp", {"op_db": op, "generation": 11, "role_oid": 1234}),
            ("wrong_db_op", op, None, {"op_db": "4" * 32, "generation": 11, "role_oid": 1234}),
            ("wrong_generation", op, None, {"op_db": op, "generation": 12, "role_oid": 1234}),
            ("wrong_role_oid", op, None, {"op_db": op, "generation": 11, "role_oid": 9999}),
        ]
        for name, requested, tmp_override, db_state in cases:
            with self.subTest(case=name):
                journal_case = replace(journal, tmp_name=tmp_override or journal.tmp_name)
                with self.assertRaises(FencingError):
                    five_way_equal(
                        requested, journal_case, "gcos_credgen_" + requested + ".tmp",
                        db_state["op_db"], db_state["generation"], db_state["role_oid"],
                    )

    def test_no_op_resume_rejected(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            credgen.write_journal(paths["journal"], make_resume_journal(paths, "1" * 32))
            code, out, err = run_main(make_argv(paths, command="resume"), adapter=new_adapter())
            self.assertEqual(code, 6)
            self.assertEqual(err.strip(), "P0001")

    def test_auth_ledger_exact_counts_and_order(self):
        with tempfile.TemporaryDirectory() as td:
            op = "1" * 32
            ledger = AuthLedger(pathlib.Path(td) / "ledger", op)
            ledger.record_precheck_once(NONCE_A)
            self.assertTrue(ledger.assert_precheck_once(NONCE_A))
            with self.assertRaises(FencingError):
                ledger.assert_exactly(NONCE_A, NONCE_B)
            self.assertEqual(ledger.pending_precheck_nonce(), NONCE_A)
            ledger.record_t08_attempt_once(NONCE_B)
            with self.assertRaises(FencingError):
                ledger.assert_exactly(NONCE_A, NONCE_B)
            ledger.record_t08_success_once(NONCE_B)
            self.assertTrue(ledger.assert_exactly(NONCE_A, NONCE_B))
            with self.assertRaises(FencingError):
                ledger.record_t08_attempt_once(NONCE_B)

        with tempfile.TemporaryDirectory() as td:
            op = "1" * 32
            ledger = AuthLedger(pathlib.Path(td) / "ledger", op)
            ledger.record_precheck_once(NONCE_A)
            with self.assertRaises(FencingError):
                ledger.record_t08_success_once(NONCE_B)


class TestKCases(unittest.TestCase):
    def test_6a_k01_to_k12_offline_equivalents(self):
        op = "1" * 32
        journal = build_journal(op, 10, BASE_OP, "S3", "gcos_credgen_" + op + ".tmp", credgen.GCOS_LOCK_DB, 1234)
        cases = []

        def add(name, fn, want_error=False):
            cases.append((name, fn, want_error))

        add("K-01", lambda: validate_op(op))
        add("K-02", lambda: validate_op("xyz"), True)
        add("K-03", lambda: check_phase_transition("S3", "S4"))
        add("K-04", lambda: check_phase_transition("S6", "S3"), True)
        add("K-05", lambda: five_way_equal(op, journal, "gcos_credgen_" + op + ".tmp", op, 11, 1234))
        add("K-06", lambda: five_way_equal(op, journal, "gcos_credgen_" + op + ".tmp", "2" * 32, 11, 1234), True)
        add("K-07", lambda: parse_op_from_name("gcos_credgen_" + op + ".tmp") == op)
        add("K-08", lambda: parse_op_from_name("no_op.tmp"), True)
        add("K-09", lambda: journal.expected_generation == 11)
        add("K-10", lambda: journal.op_db == credgen.GCOS_LOCK_DB)
        add("K-11", lambda: credgen.Journal.from_dict({"op": "bad"}), True)
        add("K-12", lambda: emit_safe_pgcode("P0001", io.StringIO()))

        for name, fn, want_error in cases:
            with self.subTest(case=name):
                raised = False
                try:
                    fn()
                except FencingError:
                    raised = True
                self.assertEqual(raised, want_error)


if __name__ == "__main__":
    unittest.main()
