"""第三轮 A-06 COMMIT 持久化与崩溃恢复故障注入测试。

全部使用 Fake Adapter、合成凭证与临时目录；不连接 PostgreSQL，不执行真实认证。
"""

from __future__ import annotations

import contextlib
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
from fake_adapter import SYNTHETIC_CREDENTIAL  # noqa: E402
from state import (  # noqa: E402
    FencingError,
    journal_binding_digest,
    read_recovery_evidence,
)
from test_fencing import (  # noqa: E402
    BASE_OP,
    ledger_lines,
    make_argv,
    make_paths,
    new_adapter,
    run_main,
)
from test_recovery_auth_repair import prepare_resume  # noqa: E402


class TestCommitPersistenceRepair(unittest.TestCase):
    def test_committed_outcome_is_persisted_immediately(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            adapter = new_adapter()
            original = credgen.write_journal
            snapshots = []

            def recording(path, journal):
                snapshots.append((journal.phase, journal.commit_status, journal.failed_phase))
                return original(path, journal)

            with mock.patch.object(credgen, "write_journal", side_effect=recording):
                code, out, err = run_main(make_argv(paths), adapter=adapter)

            self.assertEqual(code, 0, err)
            self.assertIn(("S0.5", "COMMITTED", ""), snapshots)
            committed_index = snapshots.index(("S0.5", "COMMITTED", ""))
            ledger_indexes = [i for i, s in enumerate(snapshots) if i > committed_index]
            self.assertTrue(ledger_indexes)
            self.assertEqual(len(adapter.commit_calls), 1)

    def test_committed_journal_write_failure_fails_closed(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            adapter = new_adapter()
            original = credgen.write_journal

            def failing(path, journal):
                if journal.phase == "S0.5" and journal.commit_status == "COMMITTED":
                    raise FencingError("P0001")
                return original(path, journal)

            with mock.patch.object(credgen, "write_journal", side_effect=failing):
                code, out, err = run_main(make_argv(paths), adapter=adapter)

            self.assertEqual(code, 6)
            self.assertEqual(err.strip(), "P0001")
            self.assertEqual(len(adapter.commit_calls), 1)
            journal = credgen.read_journal(paths["journal"])
            self.assertEqual(journal.commit_status, "COMMITTING")
            self.assertEqual(journal.phase, "S6")
            self.assertTrue(paths["recovery"].is_file())
            self.assertEqual(list(paths["target"].glob("*.cred")), [])

    def test_committed_db_with_stale_journal_resumes_without_recommit(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            adapter = new_adapter()
            original = credgen.write_journal

            def failing(path, journal):
                if journal.phase == "S0.5" and journal.commit_status == "COMMITTED":
                    raise FencingError("P0001")
                return original(path, journal)

            with mock.patch.object(credgen, "write_journal", side_effect=failing):
                first_code, _, first_err = run_main(make_argv(paths), adapter=adapter)
            self.assertEqual(first_code, 6)
            self.assertEqual(first_err.strip(), "P0001")

            journal = credgen.read_journal(paths["journal"])
            evidence = read_recovery_evidence(paths["recovery"])
            self.assertEqual(journal_binding_digest(journal), evidence.journal_sha256)
            self.assertEqual(journal.commit_status, "COMMITTING")

            second_code, out, err = run_main(make_argv(paths, "resume", op=journal.op), adapter=adapter)
            self.assertEqual(second_code, 0, err)
            self.assertEqual(len(adapter.commit_calls), 1)
            self.assertEqual(
                adapter.commit_calls, [{"op": journal.op, "generation": 11}]
            )
            converged = credgen.read_journal(paths["journal"])
            self.assertEqual(converged.phase, "S0.7")
            self.assertEqual(converged.publish_state, "PUBLISHED")
            self.assertEqual(converged.commit_status, "COMMITTED")
            self.assertEqual(converged.failed_phase, "")
            self.assertEqual(read_recovery_evidence(paths["recovery"]).journal_sha256,
                             journal_binding_digest(converged))
            self.assertEqual(len(list(paths["target"].glob("*.cred"))), 1)
            self.assertEqual(len(list(paths["tmp"].glob("*.tmp"))), 0)
            lines = ledger_lines(paths, journal.op)
            self.assertEqual(len(lines), 3)
            self.assertEqual(sum(line.startswith("precheck ") for line in lines), 1)
            self.assertEqual(sum(line.startswith("t08_attempt ") for line in lines), 1)
            self.assertEqual(sum(line.startswith("t08_success ") for line in lines), 1)

    def test_resume_after_successful_recovery_fails_closed_without_side_effects(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            adapter = new_adapter()
            original = credgen.write_journal

            def failing(path, journal):
                if journal.phase == "S0.5" and journal.commit_status == "COMMITTED":
                    raise FencingError("P0001")
                return original(path, journal)

            with mock.patch.object(credgen, "write_journal", side_effect=failing):
                code, _, err = run_main(make_argv(paths), adapter=adapter)
            self.assertEqual(code, 6)

            journal = credgen.read_journal(paths["journal"])
            code, out, err = run_main(make_argv(paths, "resume", op=journal.op), adapter=adapter)
            self.assertEqual(code, 0, err)
            before_lines = ledger_lines(paths, journal.op)

            second_code, second_out, second_err = run_main(
                make_argv(paths, "resume", op=journal.op), adapter=adapter
            )
            self.assertEqual(second_code, 6)
            self.assertEqual(second_err.strip(), "P0001")
            self.assertEqual(len(adapter.commit_calls), 1)
            self.assertEqual(len(list(paths["target"].glob("*.cred"))), 1)
            self.assertEqual(ledger_lines(paths, journal.op), before_lines)
            self.assertEqual(sum(c.auth_probes for c in adapter.connection_objects), 1)

    def test_uncommitted_db_with_committed_journal_is_rejected(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            op = "1" * 32
            _, adapter = prepare_resume(
                paths, op, "COMMITTING",
                {"op_db": BASE_OP, "generation": 10, "role_oid": 1234},
                with_evidence=False,
            )
            credgen.write_journal(
                paths["journal"],
                replace(credgen.read_journal(paths["journal"]), commit_status="COMMITTED"),
            )
            code, out, err = run_main(make_argv(paths, "resume", op=op), adapter=adapter)
            self.assertEqual(code, 6)
            self.assertEqual(err.strip(), "P0001")
            self.assertEqual(adapter.commit_calls, [])

    def test_repeated_unknown_preserves_state_and_evidence(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            adapter = new_adapter()
            adapter.db_state = {"op_db": BASE_OP, "generation": 10, "role_oid": 1234}
            adapter.injection["commit_unknown"] = True

            first_code, out, first_err = run_main(make_argv(paths), adapter=adapter)
            self.assertEqual(first_code, 6)
            self.assertEqual(first_err.strip(), "P0001")
            journal = credgen.read_journal(paths["journal"])
            self.assertEqual(journal.commit_status, "UNKNOWN")

            for _ in range(2):
                code, out, err = run_main(make_argv(paths, "resume", op=journal.op), adapter=adapter)
                self.assertEqual(code, 6)
                self.assertEqual(err.strip(), "P0001")

            self.assertEqual(len(adapter.commit_calls), 3)
            journal = credgen.read_journal(paths["journal"])
            self.assertEqual(journal.commit_status, "UNKNOWN")
            self.assertEqual(journal.failed_phase, "COMMIT_RESULT_UNKNOWN")
            self.assertEqual(journal.phase, "S6")
            evidence = read_recovery_evidence(paths["recovery"])
            self.assertEqual(evidence.journal_sha256, journal_binding_digest(journal))
            self.assertEqual(evidence.failed_phase, "COMMIT_RESULT_UNKNOWN")
            self.assertEqual(len(list(paths["target"].glob("*.cred"))), 0)

    def test_unknown_with_committed_db_does_not_retry_commit(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            adapter = new_adapter()
            adapter.injection["commit_disconnect_after_success"] = True
            code, out, err = run_main(make_argv(paths), adapter=adapter)
            self.assertEqual(code, 6)
            self.assertEqual(err.strip(), "08006")

            journal = credgen.read_journal(paths["journal"])
            self.assertEqual(journal.commit_status, "UNKNOWN")
            self.assertEqual(len(adapter.commit_calls), 1)

            code, out, err = run_main(make_argv(paths, "resume", op=journal.op), adapter=adapter)
            self.assertEqual(code, 0, err)
            self.assertEqual(adapter.commit_calls, [{"op": journal.op, "generation": 11}])
            resumed = credgen.read_journal(paths["journal"])
            self.assertEqual(resumed.commit_status, "UNKNOWN")
            self.assertEqual(resumed.failed_phase, "COMMIT_RESULT_UNKNOWN")
            self.assertEqual(read_recovery_evidence(paths["recovery"]).journal_sha256,
                             journal_binding_digest(resumed))

    def test_insufficient_evidence_fails_closed(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            op = "1" * 32
            _, adapter = prepare_resume(
                paths, op, "UNKNOWN",
                {"op_db": op, "generation": 11, "role_oid": 1234},
                with_evidence=False,
            )
            code, out, err = run_main(make_argv(paths, "resume", op=op), adapter=adapter)
            self.assertEqual(code, 6)
            self.assertEqual(err.strip(), "P0001")
            self.assertEqual(adapter.commit_calls, [])
            self.assertEqual(list(paths["target"].glob("*.cred")), [])

    def test_stale_journal_resume_does_not_repeat_publish_or_auth(self):
        with tempfile.TemporaryDirectory() as td:
            paths = make_paths(pathlib.Path(td))
            adapter = new_adapter()
            original = credgen.write_journal

            def failing(path, journal):
                if journal.phase == "S0.5" and journal.commit_status == "COMMITTED":
                    raise FencingError("P0001")
                return original(path, journal)

            with mock.patch.object(credgen, "write_journal", side_effect=failing):
                code, _, err = run_main(make_argv(paths), adapter=adapter)
            self.assertEqual(code, 6)

            journal = credgen.read_journal(paths["journal"])
            code, out, err = run_main(make_argv(paths, "resume", op=journal.op), adapter=adapter)
            self.assertEqual(code, 0, err)
            self.assertEqual(len(list(paths["target"].glob("*.cred"))), 1)
            self.assertEqual(len(ledger_lines(paths, journal.op)), 3)
            self.assertEqual(sum(c.auth_probes for c in adapter.connection_objects), 1)
            self.assertEqual(json.loads(out)["target"], str(paths["target"] / ("src5_" + journal.op + ".cred")))


if __name__ == "__main__":
    unittest.main()
