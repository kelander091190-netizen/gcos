"""D-23 锁协议、固定常量与跨进程 L1 的离线单元测试。"""

from __future__ import annotations

import multiprocessing as mp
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
STATE_SOURCE = (ROOT / "scripts" / "credgen" / "state.py").read_text(encoding="utf-8")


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


def _hold_named_mutex(acquired, release, result_queue):
    try:
        with credgen.L1Guard():
            acquired.set()
            if not release.wait(10):
                raise RuntimeError("release timeout")
        result_queue.put("ok")
    except BaseException as exc:
        result_queue.put(("error", credgen.safe_error_code(exc)))


def _contend_named_mutex(result_queue):
    try:
        with credgen.L1Guard():
            result_queue.put("acquired")
    except BaseException as exc:
        result_queue.put(("error", credgen.safe_error_code(exc)))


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
            ["--adapter-path", "x"],
            ["--counter-path", "x"],
            ["--test-adapter", "x"],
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

    def test_l1_uses_named_os_mutex_not_process_local_lock(self):
        self.assertIn("class WindowsNamedMutex", SOURCE)
        self.assertIn("class L1Guard", SOURCE)
        self.assertIn("class WindowsNamedMutex", STATE_SOURCE)
        self.assertIn("WaitForSingleObject", STATE_SOURCE)
        self.assertNotIn("threading.Lock", SOURCE + STATE_SOURCE)


class TestDirectConnection(unittest.TestCase):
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

    def test_wrong_current_database_rejected(self):
        adapter = Adapter()
        adapter.injection["wrong_database"] = True
        with self.assertRaises(FencingError) as ctx:
            credgen.connect_direct(
                adapter, "127.0.0.1", 5432, "role_a", "SYNTHETIC_CREDENTIAL", "gcos-credgen"
            )
        self.assertEqual(ctx.exception.pgcode, "P0001")

    def test_pooled_connection_rejected(self):
        adapter = Adapter()
        adapter.injection["uses_pool"] = True
        with self.assertRaises(FencingError):
            credgen.connect_direct(
                adapter, "127.0.0.1", 5432, "role_a", "SYNTHETIC_CREDENTIAL", "gcos-credgen"
            )

    def test_not_direct_connection_rejected(self):
        adapter = Adapter()
        adapter.injection["not_direct"] = True
        with self.assertRaises(FencingError):
            credgen.connect_direct(
                adapter, "127.0.0.1", 5432, "role_a", "SYNTHETIC_CREDENTIAL", "gcos-credgen"
            )


class TestLockProtocol(unittest.TestCase):
    def test_bounded_wait_rejects_unbounded_and_timeout(self):
        self.assertNotIn("pg_advisory_lock(", SOURCE)
        adapter, conn, session = make_session({"acquire_false": True})
        with self.assertRaises(FencingError):
            session.acquire(1.0)
        self.assertEqual(session.acquire_count, 0)
        self.assertFalse(session.held)
        self.assertEqual(conn.acquire_calls, 0)

    def test_l2_contention_returns_false_and_no_lock(self):
        adapter, conn, session = make_session()
        adapter.lock_held_by_other = True
        with self.assertRaises(FencingError) as ctx:
            session.acquire(1.0)
        self.assertEqual(ctx.exception.pgcode, "55P03")
        self.assertEqual(session.acquire_count, 0)
        self.assertEqual(conn.held, 0)

    def test_pg_locks_full_assertion_all_fields(self):
        modes = [
            "missing", "two_rows", "wrong_mode", "wrong_subid", "wrong_db",
            "wrong_pid", "wrong_classid", "wrong_objid", "not_granted",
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

    def test_pid_change_after_acquire_fails_closed(self):
        adapter, conn, session = make_session()
        session.acquire(1.0)
        pinned_pid = session.pid
        adapter.injection["pid_changed"] = True
        with self.assertRaises(FencingError) as ctx:
            session.assert_held()
        self.assertEqual(ctx.exception.pgcode, "55P03")
        self.assertEqual(session.pid, pinned_pid)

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


class TestCrossProcessL1(unittest.TestCase):
    def test_two_processes_cannot_both_enter_l1(self):
        if __import__("os").name != "nt":
            self.skipTest("Windows named mutex test only runs on Windows")
        ctx = mp.get_context("spawn")
        acquired = ctx.Event()
        release = ctx.Event()
        first_queue = ctx.Queue()
        second_queue = ctx.Queue()
        first = ctx.Process(target=_hold_named_mutex, args=(acquired, release, first_queue))
        second = ctx.Process(target=_contend_named_mutex, args=(second_queue,))
        first.start()
        try:
            self.assertTrue(acquired.wait(10), "first process did not enter L1")
            second.start()
            second.join(10)
            self.assertFalse(second.is_alive())
            self.assertEqual(second_queue.get(timeout=2), ("error", "55P03"))
        finally:
            release.set()
            first.join(10)
        if first.is_alive():
            first.terminate()
            first.join(5)
        self.assertEqual(first_queue.get(timeout=2), "ok")


if __name__ == "__main__":
    unittest.main()
