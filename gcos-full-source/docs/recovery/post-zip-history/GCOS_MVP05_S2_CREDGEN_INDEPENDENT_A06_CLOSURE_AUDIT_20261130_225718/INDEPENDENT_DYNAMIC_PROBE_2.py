"""独立探针 2：DB 已提交 + Journal UNKNOWN 组合。"""

from __future__ import annotations

import pathlib
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parents[4]
sys.path.insert(0, str(ROOT / "scripts" / "credgen"))
sys.path.insert(0, str(ROOT / "tests" / "credgen"))

import credgen  # noqa: E402
from state import journal_binding_digest, read_recovery_evidence  # noqa: E402
from test_fencing import ledger_lines, make_argv, make_paths, new_adapter, run_main  # noqa: E402


def main():
    print("== P6 DB 已提交 + Journal UNKNOWN ==")
    with tempfile.TemporaryDirectory() as td:
        paths = make_paths(pathlib.Path(td))
        adapter = new_adapter()
        adapter.injection["commit_disconnect_after_success"] = True
        c0, _, e0 = run_main(make_argv(paths), adapter=adapter)
        j0 = credgen.read_journal(paths["journal"])
        print("first_exit", c0, "stderr", e0.strip())
        print("journal_before", j0.phase, j0.commit_status, j0.failed_phase)
        print("commit_calls_before", len(adapter.commit_calls))

        c1, _, e1 = run_main(make_argv(paths, "resume", op=j0.op), adapter=adapter)
        j1 = credgen.read_journal(paths["journal"])
        ev1 = read_recovery_evidence(paths["recovery"])
        print("resume_exit", c1, "stderr", e1.strip())
        print("commit_calls_after", len(adapter.commit_calls))
        print("journal_after", j1.phase, j1.commit_status, j1.failed_phase)
        print("evidence_matches", ev1.journal_sha256 == journal_binding_digest(j1))
        print("target_count", len(list(paths["target"].glob("*.cred"))))
        print("ledger_lines", len(ledger_lines(paths, j0.op)))

        c2, _, e2 = run_main(make_argv(paths, "resume", op=j0.op), adapter=adapter)
        print("second_resume_exit", c2, "stderr", e2.strip())
        print("commit_calls_final", len(adapter.commit_calls))
        print("target_count_final", len(list(paths["target"].glob("*.cred"))))
        print("ledger_lines_final", len(ledger_lines(paths, j0.op)))
    print("PROBE2_COMPLETE")


if __name__ == "__main__":
    main()
