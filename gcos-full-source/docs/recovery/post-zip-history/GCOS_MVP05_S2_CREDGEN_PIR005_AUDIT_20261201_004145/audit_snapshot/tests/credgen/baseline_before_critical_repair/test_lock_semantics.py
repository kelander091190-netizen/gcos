"""D-23 锁协议与 D-21 固定常量的离线单元测试。"""

from __future__ import annotations

import pathlib
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "credgen"))
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))

import credgen  # noqa: E402
from fake_adapter import Adapter  # noqa: E402
from state import FencingError  # noqa: E402


SOURCE = (ROOT / "scripts" / "credgen" / "credgen.py").read_text(encoding="utf-8")


def make_session(injection=None):
    adapter = Adapter()
    if injection:
        adapter.injection.update(injection)
    conn = adapter.connect(
        host="127.0.0.1",
        port=5432,
        database=credgen.GCOS_LOCK_DB,
        user="role_a",
        password="SYNTHETIC_CREDENTIAL",
        application_name="gcos-credgen",
    )
    return adapter, conn, credgen.LockSession(conn)


class TestFixedConstants(unittest.TestCase):
    def test_lock_constants_are_compile_time_values(self):
        self.assertEqual(credgen.GCOS_LOCK_DB, "gcos_mvp05_s2_test")
        self.assertEqual(credgen.GCOS_LOCK_KEY, 5135035219162842436)
        self.assertEqual(credgen.KEY_HIGH, (credgen.GCOS_LOCK_KEY >> 32) & 0xFFFFFFFF)
        self.assertEqual(credgen.KEY_LOW, credgen.GCOS_LOCK_KEY & 0xFFFFFFFF)

    def test_cli_env_config_override_rejected(self):
        for argv in (
            ["--lock-key", "1"],
            ["--lock-db", "other"],
            ["--database", "other"],
            ["--dsn", "x"],
            ["--config", "x"],
        ):
            with self.subTest(argv=argv), self.assertRaises(FencingError):
                credgen.validate_cli_no_override(argv)
        self.assertNotIn("os.environ", SOURCE)

    def test_four_tuple_validation(self):
        for args in (
            ("", 5432, credgen.GCOS_LOCK_DB, "role_a"),
            ("127.0.0.1", 0, credgen.GCOS_LOCK_DB, "role_a"),
            ("127.0.0.1", 5432, "other_db", "role_a"),
            ("127.0.0.1", 5432, credgen.GCOS_LOCK_DB, ""),
        ):
            with self.subTest(args=args), self.assertRaises(FencingError):
                credgen.validate_four_tuple(*args)

    def test_connect_direct_does_not_pass_pool_options(self):
        adapter = Adapter()
        conn = credgen.connect_direct(
            adapter, "127.0.0.1", 5432, "role_a", "SYNTHETIC_CREDENTIAL", "gcos-credgen"
        )
        self.assertFalse(getattr(conn, "uses_pool", False))
        call = adapter.connect_calls[0]
        for key in ("dsn", "pool", "poolclass", "connection_factory", "config"):
            self.assertNotIn(key, call)
        self.assertEqual(call["database"], credgen.GCOS_LOCK_DB)


class TestLockProtocol(unittest.TestCase):
    def test_bounded_wait_rejects_unbounded_and_timeout(self):
        self.assertNotIn("pg_advisory_lock(", SOURCE)
        adapter, conn, session = make_session({"acquire_false": True})
        with self.assertRaises(FencingError):
            session.acquire(1.0)
        self.assertEqual(session.acquire_count, 0)
        self.assertEqual(session.held, False)
        self.assertEqual(conn.acquire_calls, 0)

    def test_pg_locks_full_assertion_all_fields(self):
        modes = [
            "missing",
            "two_rows",
            "wrong_mode",
            "wrong_subid",
            "wrong_db",
            "wrong_pid",
            "wrong_classid",
            "wrong_objid",
            "not_granted",
        ]
        for mode in modes:
            with self.subTest(mode=mode):
                adapter, conn, session = make_session()
                session.acquire(1.0)
                adapter.injection["pg_locks"] = mode
                with self.assertRaises(FencingError):
                    session.assert_held()
                self.assertEqual(conn.held, 1)

    def test_valid_pg_locks_row_passes(self):
        adapter, conn, session = make_session()
        session.acquire(1.0)
        session.assert_held()
        self.assertEqual(conn.acquire_calls, 1)

    def test_acquire_exactly_once(self):
        adapter, conn, session = make_session()
        session.acquire(1.0)
        with self.assertRaises(FencingError):
            session.acquire(1.0)
        self.assertEqual(conn.acquire_calls, 1)

    def test_release_exactly_once_and_zero_remaining(self):
        adapter, conn, session = make_session()
        session.acquire(1.0)
        session.release()
        self.assertEqual(conn.unlock_calls, 1)
        self.assertEqual(conn.held, 0)
        self.assertTrue(session.released)
        with self.assertRaises(FencingError):
            session.release()

    def test_unlock_false_and_leftover_lock_fail_closed(self):
        for injection in ({"unlock_false": True}, {"leftover_lock": True}, {"advisory_unlock": "55P03"}):
            with self.subTest(injection=injection):
                adapter, conn, session = make_session(injection)
                session.acquire(1.0)
                with self.assertRaises(FencingError):
                    session.release()
                self.assertFalse(session.released)

    def test_no_lock_takeover_calls(self):
        for token in (
            "pg_terminate_backend",
            "pg_cancel_backend",
            "advisory_unlock_all",
            "unlock_all",
        ):
            self.assertNotIn(token, SOURCE)

    def test_no_reconnect_after_lock_loss(self):
        adapter, conn, session = make_session({"pg_locks": "missing"})
        session.acquire(1.0)
        with self.assertRaises(FencingError):
            session.assert_held()
        self.assertEqual(len(adapter.connect_calls), 1)


if __name__ == "__main__":
    unittest.main()
