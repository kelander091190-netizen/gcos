"""Rev5 源码关闭项的离线单元与负向测试。"""

from __future__ import annotations

import contextlib
import io
import json
import pathlib
import sys
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "credgen"))
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))

import credgen  # noqa: E402
from fake_adapter import Adapter, SYNTHETIC_CREDENTIAL  # noqa: E402
from state import (  # noqa: E402
    FencingError,
    build_journal,
    check_phase_transition,
    emit_safe_pgcode,
    five_way_equal,
    parse_op_from_name,
    safe_delete_tmp,
    validate_op,
)

ADAPTER_PATH = pathlib.Path(__file__).with_name("fake_adapter.py").resolve()
CREDGEN_SOURCE = (ROOT / "scripts" / "credgen" / "credgen.py").read_text(encoding="utf-8")
T08_SOURCE = (ROOT / "scripts" / "credgen" / "t08_auth_gate.py").read_text(encoding="utf-8")
STATE_SOURCE = (ROOT / "scripts" / "credgen" / "state.py").read_text(encoding="utf-8")
BASE_OP = "0" * 32


def make_paths(root: pathlib.Path) -> dict:
    return {
        "tmp": root / "tmp",
        "target": root / "target",
        "journal": root / "journal.json",
        "counter": root / "auth.counter",
    }


def make_argv(paths: dict, command: str = "rotate", op: str | None = None, candidate: str = SYNTHETIC_CREDENTIAL) -> list[str]:
    argv = [
        command,
        "--host", "127.0.0.1",
        "--port", "5432",
        "--role", "role_a",
        "--tmp-dir", str(paths["tmp"]),
        "--target-dir", str(paths["target"]),
        "--journal-path", str(paths["journal"]),
        "--candidate-ref", candidate,
        "--adapter-path", str(ADAPTER_PATH),
        "--counter-path", str(paths["counter"]),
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


class TestStaticSecurity(unittest.TestCase):
    def test_no_secret_output_primitives(self):
        combined = CREDGEN_SOURCE + T08_SOURCE + STATE_SOURCE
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
            credgen.run_t08.__name__,
            "run_t08",
        )


class TestRotateFlow(unittest.TestCase):
    def test_1c_1d_baseline_read_after_lock_and_generation(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            adapter = new_adapter()
            code, out, err = run_main(make_argv(paths), adapter=adapter)
            self.assertEqual(code, 0, err)
            self.assertLess(adapter.events.index("lock_acquire"), adapter.events.index("baseline_read"))
            journal = credgen.read_journal(paths["journal"])
            self.assertEqual(journal.generation, 10)
            self.assertEqual(journal.expected_generation, 11)
            self.assertEqual(journal.base_op, BASE_OP)
            self.assertEqual(json.loads(out)["generation"], 10)

    def test_3a_independent_precheck_connection(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            adapter = new_adapter()
            code, out, err = run_main(make_argv(paths), adapter=adapter)
            self.assertEqual(code, 0, err)
            self.assertEqual(len(adapter.connect_calls), 2)
            self.assertEqual(adapter.connect_calls[0]["application_name"], "gcos-credgen")
            self.assertEqual(adapter.connect_calls[1]["application_name"], "gcos-credgen-precheck")
            self.assertIsNot(adapter.connect_calls[0], adapter.connect_calls[1])

    def test_3b_four_tuple_validation(self):
        for args in (
            ("", 5432, credgen.GCOS_LOCK_DB, "role_a"),
            ("127.0.0.1", 5432, "other", "role_a"),
            ("127.0.0.1", 5432, credgen.GCOS_LOCK_DB, ""),
        ):
            with self.subTest(args=args), self.assertRaises(FencingError):
                credgen.validate_four_tuple(*args)

    def test_3e_precheck_is_mandatory(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            adapter = new_adapter()
            adapter.injection["auth_probe"] = "28P01"
            code, out, err = run_main(make_argv(paths), adapter=adapter)
            self.assertEqual(code, 6)
            self.assertEqual(err.strip(), "28P01")
            self.assertEqual(list(paths["target"].glob("*")), [])

    def test_3f_7f_password_parameter_and_no_secret_output(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            adapter = new_adapter()
            code, out, err = run_main(make_argv(paths), adapter=adapter)
            self.assertEqual(code, 0, err)
            for call in adapter.connect_calls:
                self.assertIn("password", call)
                self.assertNotIn("dsn", call)
                self.assertEqual(call["password"], SYNTHETIC_CREDENTIAL)
            self.assertNotIn(SYNTHETIC_CREDENTIAL, out)
            self.assertNotIn(SYNTHETIC_CREDENTIAL, err)
            self.assertNotIn("repr(conn)", CREDGEN_SOURCE)

    def test_7h_security_14_only_pgcode(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            for candidate, expected in ((SYNTHETIC_CREDENTIAL, "28P01"),):
                adapter = new_adapter()
                adapter.injection["auth_probe"] = "28P01"
                code, out, err = run_main(make_argv(paths, candidate=candidate), adapter=adapter)
                self.assertEqual(code, 6)
                self.assertEqual(err.strip(), expected)
                self.assertNotIn(SYNTHETIC_CREDENTIAL, err)

    def test_7h_t08_failure_path_only_pgcode(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            adapter = new_adapter()
            code, out, err = run_main(make_argv(paths, candidate="SYNTHETIC_T08_FAIL"), adapter=adapter)
            self.assertEqual(code, 6)
            self.assertEqual(err.strip(), "28P01")
            self.assertNotIn("SYNTHETIC_T08_FAIL", err)

    def test_7j_two_auth_and_t08_boundary(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            adapter = new_adapter()
            code, out, err = run_main(make_argv(paths), adapter=adapter)
            self.assertEqual(code, 0, err)
            lines = paths["counter"].read_text(encoding="utf-8").splitlines()
            self.assertEqual(lines, ["precheck", "t08"])
            result = json.loads(out)
            self.assertTrue(result["precheck"]["auth_ok"])
            self.assertTrue(result["t08"]["auth_ok"])
            self.assertEqual(len(list(paths["target"].glob("*.cred"))), 1)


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
        )

    def test_6b_tmp_ownership_rules(self):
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

    def test_6c_6d_6e_five_way_equal_fail_closed(self):
        op = "1" * 32
        cases = [
            ("wrong_op", "2" * 32, None, {"op_db": op, "generation": 11, "role_oid": 1234}),
            ("wrong_tmp", op, "gcos_credgen_" + ("3" * 32) + ".tmp", {"op_db": op, "generation": 11, "role_oid": 1234}),
            ("wrong_db_op", op, None, {"op_db": "4" * 32, "generation": 11, "role_oid": 1234}),
            ("wrong_generation", op, None, {"op_db": op, "generation": 12, "role_oid": 1234}),
            ("wrong_role_oid", op, None, {"op_db": op, "generation": 11, "role_oid": 9999}),
        ]
        for name, requested, tmp_override, db_state in cases:
            with self.subTest(case=name), tempfile.TemporaryDirectory() as td:
                paths = make_paths(pathlib.Path(td))
                journal = self.make_journal(op, tmp_override)
                credgen.write_journal(paths["journal"], journal)
                actual_tmp = paths["tmp"] / ("gcos_credgen_" + op + ".tmp")
                actual_tmp.parent.mkdir(parents=True, exist_ok=True)
                actual_tmp.write_text(SYNTHETIC_CREDENTIAL, encoding="utf-8")
                adapter = new_adapter()
                adapter.db_state = db_state
                code, out, err = run_main(make_argv(paths, command="resume", op=requested), adapter=adapter)
                self.assertEqual(code, 6)
                self.assertEqual(err.strip(), "P0001")
                self.assertEqual(list(paths["target"].glob("*")), [])

    def test_6c_no_op_resume_rejected(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            journal = self.make_journal("1" * 32)
            credgen.write_journal(paths["journal"], journal)
            adapter = new_adapter()
            code, out, err = run_main(make_argv(paths, command="resume"), adapter=adapter)
            self.assertEqual(code, 6)
            self.assertEqual(err.strip(), "P0001")

    def test_6d_no_automatic_continuation(self):
        from state import assert_no_auto_resume

        with self.assertRaises(FencingError):
            assert_no_auto_resume(True, None)

    def test_6e_resume_valid_five_way_equal(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            op = "1" * 32
            journal = self.make_journal(op)
            credgen.write_journal(paths["journal"], journal)
            tmp = paths["tmp"] / ("gcos_credgen_" + op + ".tmp")
            tmp.parent.mkdir(parents=True, exist_ok=True)
            tmp.write_text(SYNTHETIC_CREDENTIAL, encoding="utf-8")
            adapter = new_adapter()
            adapter.db_state = {"op_db": op, "generation": 11, "role_oid": 1234}
            code, out, err = run_main(make_argv(paths, command="resume", op=op), adapter=adapter)
            self.assertEqual(code, 0, err)
            self.assertEqual(len(list(paths["target"].glob("*.cred"))), 1)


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
