#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Offline tests for the authoritative successor Migration Ledger."""

from __future__ import annotations

import hashlib
import importlib.util
import os
import re
import subprocess
import sys
import tempfile
import unittest
from dataclasses import replace
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parent
ROOT = SCRIPTS.parent
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))

from migration_ledger_successor import (  # noqa: E402
    LedgerError,
    LedgerState,
    Registry,
    SUCCESSOR_SQL,
    LEGACY_SQL,
    ROOT as MODULE_ROOT,
    apply_direction,
    audit_registry_file_sha,
    sha256_file,
)
import migration_ledger_executor_v2 as executor  # noqa: E402
from migration_ledger_executor_v2 import (  # noqa: E402
    APPROVAL_FILE,
    BASELINE_EXTENSION_SQL,
    HISTORICAL_DECISION_FILE,
    HISTORICAL_FROZEN_STATE,
    HISTORICAL_STRUCTURE_REPORT,
    MANUAL_0013_FILE,
    MANUAL_0015_FILE,
    PHASE_B_AUTHORIZED,
    SELECTED_TARGET_DB,
    assert_0013_manual_path,
    assert_0015_manual_path,
    assert_historical_baseline_gate,
    manual_0013_down_sql,
    assert_phase_b_gate,
)

EXECUTOR = SCRIPTS / "migration_ledger_executor_v2.py"
LEGACY_SHA = "f2bab4253e85d3d018147bfa5ba44b0bbdc1525bd0a75d938747e64ba3d28621"
EVIDENCE = "TEST-EVIDENCE-0001"
EVIDENCE_SHA = "0" * 64


class SuccessorLedgerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.registry = Registry.from_successor_sql(SUCCESSOR_SQL, MODULE_ROOT)

    def test_registry_completeness(self) -> None:
        self.assertEqual(len(self.registry.rows), 48)
        self.assertEqual(len({r.migration_id for r in self.registry.rows}), 24)
        self.assertEqual(len(self.registry.by_key), 48)

    def test_up_step_order(self) -> None:
        self.assertEqual(
            [r.step_order for r in self.registry.ordered("UP")],
            list(range(1, 25)),
        )

    def test_down_is_exact_reverse(self) -> None:
        up = [r.migration_id for r in self.registry.ordered("UP")]
        down = [r.migration_id for r in self.registry.ordered("DOWN")]
        self.assertEqual(down, list(reversed(up)))

    def test_file_sha_integrity(self) -> None:
        for row in self.registry.rows:
            self.assertEqual(sha256_file(MODULE_ROOT / row.file_rel), row.expected_sha256)

    def test_full_roundtrip_up_down_up(self) -> None:
        state = LedgerState(self.registry)
        first_up = apply_direction(state, "UP", "ROUNDTRIP-1")
        down = apply_direction(state, "DOWN", "ROUNDTRIP-2")
        second_up = apply_direction(state, "UP", "ROUNDTRIP-3")
        self.assertEqual((len(first_up), len(down), len(second_up)), (24, 24, 24))
        self.assertEqual(state.snapshot()["history_count"], 72)
        self.assertEqual(len(state.snapshot()["attempts"]), 72)
        first = self.registry.ordered("UP")[0].migration_id
        self.assertEqual(state.current[first].generation, 3)
        self.assertEqual(state.current[first].direction, "UP")

    def test_same_direction_replay_blocked(self) -> None:
        state = LedgerState(self.registry)
        row = self.registry.ordered("UP")[0]
        attempt = state.begin(row.migration_id, "UP", row.expected_sha256, EVIDENCE)
        state.mark_applied(attempt, row.expected_sha256, EVIDENCE)
        state.finish(attempt, "SUCCEEDED", evidence_ref=EVIDENCE)
        with self.assertRaisesRegex(LedgerError, "SAME_DIRECTION_REPLAY"):
            state.begin(row.migration_id, "UP", row.expected_sha256, EVIDENCE)

    def test_down_without_up_blocked(self) -> None:
        state = LedgerState(self.registry)
        row = self.registry.ordered("DOWN")[0]
        with self.assertRaisesRegex(LedgerError, "DOWN_PRECONDITION_FAILED"):
            state.begin(row.migration_id, "DOWN", row.expected_sha256, EVIDENCE)

    def test_unknown_cannot_be_rewritten_by_finish(self) -> None:
        state = LedgerState(self.registry)
        row = self.registry.ordered("UP")[0]
        attempt = state.begin(row.migration_id, "UP", row.expected_sha256, EVIDENCE)
        state.mark_applied(attempt, row.expected_sha256, EVIDENCE)
        state.finish(attempt, "UNKNOWN")
        with self.assertRaisesRegex(LedgerError, "ATTEMPT_NOT_OPEN"):
            state.finish(attempt, "SUCCEEDED")

    def test_global_unknown_blocks_new_attempt(self) -> None:
        state = LedgerState(self.registry)
        first = self.registry.ordered("UP")[0]
        second = self.registry.ordered("UP")[1]
        attempt = state.begin(first.migration_id, "UP", first.expected_sha256, EVIDENCE)
        state.finish(attempt, "UNKNOWN")
        with self.assertRaisesRegex(LedgerError, "UNKNOWN_GLOBAL_BLOCK"):
            state.begin(second.migration_id, "UP", second.expected_sha256, EVIDENCE)

    def test_resolve_unknown_with_evidence(self) -> None:
        state = LedgerState(self.registry)
        row = self.registry.ordered("UP")[0]
        attempt = state.begin(row.migration_id, "UP", row.expected_sha256, EVIDENCE)
        state.mark_applied(attempt, row.expected_sha256, EVIDENCE)
        state.finish(attempt, "UNKNOWN")
        state.resolve(attempt, "SUCCEEDED", EVIDENCE, EVIDENCE_SHA)
        self.assertEqual(state.attempts[attempt].status, "SUCCEEDED")
        self.assertEqual(state.attempts[attempt].evidence_sha256, EVIDENCE_SHA)

    def test_resolve_requires_verifiable_evidence(self) -> None:
        state = LedgerState(self.registry)
        row = self.registry.ordered("UP")[0]
        attempt = state.begin(row.migration_id, "UP", row.expected_sha256, EVIDENCE)
        state.finish(attempt, "UNKNOWN")
        with self.assertRaisesRegex(LedgerError, "EVIDENCE_REQUIRED"):
            state.resolve(attempt, "FAILED", "short", EVIDENCE_SHA)
        with self.assertRaisesRegex(LedgerError, "EVIDENCE_SHA_INVALID"):
            state.resolve(attempt, "FAILED", EVIDENCE, "not-a-sha")

    def test_legacy_import_is_explicit_and_fail_closed(self) -> None:
        state = LedgerState(self.registry)
        rows = [
            {
                "migration_id": row.migration_id,
                "direction": "UP",
                "file_sha256": row.expected_sha256,
            }
            for row in self.registry.ordered("UP")
        ]
        self.assertEqual(state.import_legacy_applied(rows, EVIDENCE), 24)
        with self.assertRaisesRegex(LedgerError, "LEGACY_STATE_CONFLICT"):
            state.import_legacy_applied(rows, EVIDENCE)

    def test_successor_sql_has_no_security_definer_or_unversioned_functions(self) -> None:
        text = SUCCESSOR_SQL.read_text(encoding="utf-8")
        self.assertNotRegex(text, re.compile(r"SECURITY\s+DEFINER", re.IGNORECASE))
        names = set(re.findall(r"gcos_migration_[a-z_0-9]+\(", text))
        unversioned = sorted(name for name in names if not name.endswith("_v2("))
        self.assertEqual(unversioned, [])

    def test_executor_does_not_reference_legacy_control(self) -> None:
        text = EXECUTOR.read_text(encoding="utf-8")
        self.assertNotIn("postgres_migration_ledger_control.sql", text)
        self.assertIn("SUCCESSOR_V2", text)

    def test_phase_b_gate_is_evidence_driven(self) -> None:
        self.assertTrue(PHASE_B_AUTHORIZED)
        self.assertEqual(SELECTED_TARGET_DB, "gcos_mvp05_rt_down_test")
        self.assertTrue(APPROVAL_FILE.exists())
        self.assertTrue(MANUAL_0015_FILE.exists())

        old = os.environ.get("GCOS_PHASE_B_AUTHORIZED")
        os.environ.pop("GCOS_PHASE_B_AUTHORIZED", None)
        try:
            with self.assertRaisesRegex(SystemExit, "PHASE_B_NOT_AUTHORIZED"):
                assert_phase_b_gate("gcos_mvp05_rt_down_test")
            os.environ["GCOS_PHASE_B_AUTHORIZED"] = "1"
            with self.assertRaisesRegex(SystemExit, "TARGET_DATABASE_MISMATCH"):
                assert_phase_b_gate("gcos_mvp05_s2_test")

            with tempfile.TemporaryDirectory() as tmp:
                original = executor.PRECHECK_CLOSURE_FILE
                blocked_closure = Path(tmp) / "PHASE_B_PRECHECK_CLOSURE_BLOCKED.md"
                blocked_closure.write_text(
                    "PHASE_B_PRECHECK_CLOSURE: BLOCKED\n", encoding="utf-8"
                )
                pass_closure = Path(tmp) / "PHASE_B_PRECHECK_CLOSURE.md"
                pass_closure.write_text(
                    "PHASE_B_PRECHECK_CLOSURE: PASS\n"
                    "C1: PASS\nC3: PASS\nC4: PASS\nC5: PASS\nC7: PASS\n",
                    encoding="utf-8",
                )
                try:
                    executor.PRECHECK_CLOSURE_FILE = blocked_closure
                    with self.assertRaisesRegex(SystemExit, "PHASE_B_PRECHECK_CLOSURE_MISSING"):
                        assert_phase_b_gate("gcos_mvp05_rt_down_test")
                    executor.PRECHECK_CLOSURE_FILE = pass_closure
                    assert_phase_b_gate("gcos_mvp05_rt_down_test")
                finally:
                    executor.PRECHECK_CLOSURE_FILE = original
        finally:
            if old is None:
                os.environ.pop("GCOS_PHASE_B_AUTHORIZED", None)
            else:
                os.environ["GCOS_PHASE_B_AUTHORIZED"] = old

    def test_apply_without_env_still_refuses_before_db_connect(self) -> None:
        env = os.environ.copy()
        env.pop("GCOS_PHASE_B_AUTHORIZED", None)
        result = subprocess.run(
            [sys.executable, str(EXECUTOR), "--apply", "UP", "--db", SELECTED_TARGET_DB],
            capture_output=True,
            text=True,
            check=False,
            env=env,
        )
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("PHASE_B_NOT_AUTHORIZED", result.stdout + result.stderr)

    def test_0015_manual_confirmation_path(self) -> None:
        assert_0015_manual_path()
        text = MANUAL_0015_FILE.read_text(encoding="utf-8")
        self.assertIn("0015 DOWN MANUAL PATH: AUTHORIZED", text)
        self.assertIn("NO AUTOMATIC DOWN: CONFIRMED", text)
        self.assertIn("FOUNDER CHAT APPROVAL: PRESENT", text)

    def test_executor_0015_manual_noop_branch_is_explicit(self) -> None:
        text = EXECUTOR.read_text(encoding="utf-8")
        self.assertIn("MANUAL_0015_DOWN_NOOP_CONFIRMED", text)
        self.assertIn("0015_MANUAL_CONFIRMATION_MISSING", text)
        self.assertIn("row.migration_id == MANUAL_0015_ID and direction == \"DOWN\"", text)

    def test_historical_baseline_extension_is_successor_only(self) -> None:
        text = BASELINE_EXTENSION_SQL.read_text(encoding="utf-8")
        self.assertIn("gcos_migration_baseline_v2", text)
        self.assertIn("gcos_migration_attempt_abort_v2", text)
        self.assertIn("gcos_migration_baseline_restore_v2", text)
        self.assertIn("NOT_APPLIED", text)
        self.assertIn("NOT_VERIFIED", text)
        self.assertNotRegex(text, re.compile(r"SECURITY\s+DEFINER", re.IGNORECASE))
        self.assertNotIn("postgres_migration_ledger_control.sql", text)

    def test_historical_baseline_gate_is_evidence_driven(self) -> None:
        self.assertTrue(HISTORICAL_DECISION_FILE.exists())
        self.assertTrue(HISTORICAL_STRUCTURE_REPORT.exists())
        self.assertTrue(HISTORICAL_FROZEN_STATE.exists())
        old = os.environ.get("GCOS_HISTORICAL_BASELINE_AUTHORIZED")
        os.environ.pop("GCOS_HISTORICAL_BASELINE_AUTHORIZED", None)
        try:
            with self.assertRaisesRegex(SystemExit, "HISTORICAL_BASELINE_NOT_AUTHORIZED"):
                assert_historical_baseline_gate(SELECTED_TARGET_DB, HISTORICAL_FROZEN_STATE)
            os.environ["GCOS_HISTORICAL_BASELINE_AUTHORIZED"] = "1"
            with self.assertRaisesRegex(SystemExit, "TARGET_DATABASE_MISMATCH"):
                assert_historical_baseline_gate("gcos_mvp05_s2_test", HISTORICAL_FROZEN_STATE)
            with self.assertRaisesRegex(SystemExit, "BASELINE_STATE_FILE_MISSING"):
                assert_historical_baseline_gate(
                    SELECTED_TARGET_DB, ROOT / "does-not-exist.json"
                )
            assert_historical_baseline_gate(SELECTED_TARGET_DB, HISTORICAL_FROZEN_STATE)
        finally:
            if old is None:
                os.environ.pop("GCOS_HISTORICAL_BASELINE_AUTHORIZED", None)
            else:
                os.environ["GCOS_HISTORICAL_BASELINE_AUTHORIZED"] = old

    def test_restore_baseline_refuses_without_env_before_db_connect(self) -> None:
        env = os.environ.copy()
        env.pop("GCOS_HISTORICAL_BASELINE_AUTHORIZED", None)
        result = subprocess.run(
            [
                sys.executable,
                str(EXECUTOR),
                "--restore-baseline",
                "--db",
                SELECTED_TARGET_DB,
                "--state-file",
                str(HISTORICAL_FROZEN_STATE),
            ],
            capture_output=True,
            text=True,
            check=False,
            env=env,
        )
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("HISTORICAL_BASELINE_NOT_AUTHORIZED", result.stdout + result.stderr)

    def test_0013_manual_confirmation_path(self) -> None:
        assert_0013_manual_path()
        text = MANUAL_0013_FILE.read_text(encoding="utf-8")
        self.assertIn("0013 DOWN MANUAL PATH: AUTHORIZED", text)
        self.assertIn("CLUSTER-WIDE DROP ROLE: MANUAL NO-OP CONFIRMED", text)
        self.assertIn("FROZEN SQL FILE: NOT MODIFIED", text)
        self.assertIn("FOUNDER CHAT APPROVAL: PRESENT", text)

    def test_0013_runtime_sql_only_comments_drop_role(self) -> None:
        path = ROOT / "infrastructure/db/0013_quote_fee.down.sql"
        original = path.read_text(encoding="utf-8")
        runtime = manual_0013_down_sql(path)
        self.assertIn("DROP ROLE IF EXISTS gcos_s1_owner;", original)
        self.assertNotIn("\nDROP ROLE IF EXISTS gcos_s1_owner;", runtime)
        self.assertIn(
            "-- MANUAL_0013_DROP_ROLE_NOOP_CONFIRMED: DROP ROLE IF EXISTS gcos_s1_owner;",
            runtime,
        )
        self.assertIn("DROP TRIGGER IF EXISTS trg_fee_line_immutable", runtime)
        self.assertIn("DROP TABLE IF EXISTS approved_currency", runtime)
        self.assertEqual(original.count("DROP ROLE IF EXISTS gcos_s1_owner;"), 1)

    def test_legacy_control_file_sha_unchanged(self) -> None:
        self.assertEqual(hashlib.sha256(LEGACY_SQL.read_bytes()).hexdigest(), LEGACY_SHA)


def _load_verifier_module():
    """Load scripts/verify-migration-ledger-v2.py (hyphenated filename)."""
    path = SCRIPTS / "verify-migration-ledger-v2.py"
    spec = importlib.util.spec_from_file_location("verify_migration_ledger_v2_under_test", path)
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


class FileShaAuditTests(unittest.TestCase):
    """Prove the verifier computes real SHA-256 values, never a hardcoded True."""

    def setUp(self) -> None:
        self.registry = Registry.from_successor_sql(
            SUCCESSOR_SQL, MODULE_ROOT, validate_sha=False
        )

    def _tampered_seed_text(self) -> str:
        text = SUCCESSOR_SQL.read_text(encoding="utf-8")
        first_sha = self.registry.ordered("UP")[0].expected_sha256
        self.assertGreaterEqual(text.count(first_sha), 1)
        return text.replace(first_sha, "0" * 64, 1)

    def test_clean_registry_sha_audit_passes_every_row(self) -> None:
        ok, mismatches, checked = audit_registry_file_sha(self.registry, MODULE_ROOT)
        self.assertTrue(ok)
        self.assertEqual(mismatches, [])
        self.assertEqual(checked, len(self.registry.rows))

    def test_tampered_expected_sha_returns_fail_with_full_diff(self) -> None:
        victim = self.registry.rows[0]
        rows = [
            replace(row, expected_sha256="0" * 64) if row is victim else row
            for row in self.registry.rows
        ]
        bad = Registry(rows, MODULE_ROOT, validate_sha=False)
        ok, mismatches, checked = audit_registry_file_sha(bad, MODULE_ROOT)
        self.assertFalse(ok)
        self.assertEqual(len(mismatches), 1)
        self.assertIn(victim.migration_key, mismatches[0])
        self.assertIn("expected=" + "0" * 64, mismatches[0])
        self.assertIn("actual=", mismatches[0])
        self.assertEqual(checked, len(rows))

    def test_verifier_full_run_fails_on_tampered_expected_sha(self) -> None:
        verifier = _load_verifier_module()
        orig_sql, orig_log = verifier.SUCCESSOR_SQL, verifier.LOG_TARGET
        with tempfile.TemporaryDirectory(dir=ROOT) as tmp:
            tmp_path = Path(tmp)
            tampered_sql = tmp_path / "control_tampered.sql"
            tampered_sql.write_text(self._tampered_seed_text(), encoding="utf-8")
            try:
                verifier.SUCCESSOR_SQL = tampered_sql
                verifier.LOG_TARGET = tmp_path / "PHASE_A_VERIFY.log"
                results, failures = verifier.run_verification()
            finally:
                verifier.SUCCESSOR_SQL, verifier.LOG_TARGET = orig_sql, orig_log
        joined = "\n".join(results)
        self.assertGreater(failures, 0)
        self.assertIn("FAIL FILE_SHA:", joined)
        self.assertIn("expected=" + "0" * 64, joined)

    def test_executor_verify_registry_reports_fail_on_tampered_sha(self) -> None:
        orig_sql = executor.SUCCESSOR_SQL
        with tempfile.TemporaryDirectory(dir=ROOT) as tmp:
            tampered_sql = Path(tmp) / "control_tampered.sql"
            tampered_sql.write_text(self._tampered_seed_text(), encoding="utf-8")
            try:
                executor.SUCCESSOR_SQL = tampered_sql
                result = executor.verify_registry()
            finally:
                executor.SUCCESSOR_SQL = orig_sql
        self.assertEqual(result["result"], "FAIL")
        self.assertFalse(result["file_sha_all_match"])
        self.assertTrue(result["file_sha_mismatches"])
        self.assertEqual(result["file_sha_checked"], result["file_sha_total"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
