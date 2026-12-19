"""GCOS Python-env prep: offline Credgen test runner with socket guard.

No database connection is permitted. This file is evidence tooling only;
it does not modify Credgen source code.
"""

from __future__ import annotations

import socket
import sys
import unittest
from pathlib import Path

WORKSPACE = Path(__file__).resolve().parents[5]
TESTS_DIR = WORKSPACE / "tests" / "credgen"


def block_socket_connect() -> None:
    def blocked_connect(self, address):
        raise RuntimeError("NETWORK_CONNECTION_ATTEMPT_BLOCKED: %r" % (address,))

    socket.socket.connect = blocked_connect


def main() -> int:
    block_socket_connect()
    print("socket_connect_guard=ENABLED", flush=True)
    print("workspace=" + str(WORKSPACE), flush=True)
    sys.path.insert(0, str(TESTS_DIR))
    modules = [
        "test_lock_semantics",
        "test_fencing",
        "test_commit_persistence_repair",
        "test_recovery_auth_repair",
        "test_publish_receipt_repair",
        "test_independent_process_hard_crash",
    ]
    suite = unittest.TestSuite()
    loader = unittest.defaultTestLoader
    for name in modules:
        suite.addTests(loader.loadTestsFromName(name))
    result = unittest.TextTestRunner(verbosity=2).run(suite)
    print(
        "tests_run=%d failures=%d errors=%d skipped=%d"
        % (result.testsRun, len(result.failures), len(result.errors), len(result.skipped)),
        flush=True,
    )
    return 0 if result.wasSuccessful() else 1


if __name__ == "__main__":
    raise SystemExit(main())
