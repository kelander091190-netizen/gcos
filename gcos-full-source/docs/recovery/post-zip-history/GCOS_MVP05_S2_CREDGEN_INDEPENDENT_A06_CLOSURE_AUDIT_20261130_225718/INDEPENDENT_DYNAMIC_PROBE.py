"""独立 A-06 关闭审计动态探针。

只读业务源码；所有状态写入临时目录；通过内存补丁注入故障。
不连接 PostgreSQL，不执行真实 T-08，不使用真实凭证。
"""

from __future__ import annotations

import json
import pathlib
import sys
import tempfile
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[4]
sys.path.insert(0, str(ROOT / "scripts" / "credgen"))
sys.path.insert(0, str(ROOT / "tests" / "credgen"))

import credgen  # noqa: E402
from state import FencingError, journal_binding_digest, read_recovery_evidence  # noqa: E402
from test_fencing import BASE_OP, make_argv, make_paths, new_adapter, run_main  # noqa: E402
from test_recovery_auth_repair import prepare_resume  # noqa: E402


def section(name: str) -> None:
    print("\n== " + name + " ==")


def write_failure_on_committed(path, journal):
    if journal.phase == "S0.5" and journal.commit_status == "COMMITTED":
        raise FencingError("P0001")
    return pathlib.Path(path).write_text(
        json.dumps(journal.to_dict(), sort_keys=True), encoding="utf-8"
    )


def make_write_failure_patch():
    original = credgen.write_journal

    def failing(path, journal):
        if journal.phase == "S0.5" and journal.commit_status == "COMMITTED":
            raise FencingError("P0001")
        return original(path, journal)

    return mock.patch.object(credgen, "write_journal", side_effect=failing)


def probe_committed_write_failure_then_resume():
    section("P1 COMMITTED 写盘失败后收敛")
    with tempfile.TemporaryDirectory() as td:
        paths = make_paths(pathlib.Path(td))
        adapter = new_adapter()
        with make_write_failure_patch():
            c1, _, e1 = run_main(make_argv(paths), adapter=adapter)
        j1 = credgen.read_journal(paths["journal"])
        ev1 = read_recovery_evidence(paths["recovery"])
        print("first_exit", c1, "stderr", e1.strip())
        print("commit_calls", len(adapter.commit_calls))
        print("journal", j1.phase, j1.commit_status, j1.failed_phase)
        print("evidence_matches", ev1.journal_sha256 == journal_binding_digest(j1))
        print("target_count", len(list(paths["target"].glob("*.cred"))))
        print("tmp_count", len(list(paths["tmp"].glob("*.tmp"))))
        c2, _, e2 = run_main(make_argv(paths, "resume", op=j1.op), adapter=adapter)
        j2 = credgen.read_journal(paths["journal"])
        print("resume_exit", c2, "stderr", e2.strip())
        print("commit_calls_after", len(adapter.commit_calls))
        print("journal_after", j2.phase, j2.commit_status, j2.failed_phase)
        print("target_count_after", len(list(paths["target"].glob("*.cred"))))


def probe_repeated_unknown():
    section("P2 重复 UNKNOWN 状态语义")
    with tempfile.TemporaryDirectory() as td:
        paths = make_paths(pathlib.Path(td))
        adapter = new_adapter()
        adapter.db_state = {"op_db": BASE_OP, "generation": 10, "role_oid": 1234}
        adapter.injection["commit_unknown"] = True
        codes = []
        codes.append(run_main(make_argv(paths), adapter=adapter)[0])
        j = credgen.read_journal(paths["journal"])
        for _ in range(2):
            codes.append(run_main(make_argv(paths, "resume", op=j.op), adapter=adapter)[0])
        j = credgen.read_journal(paths["journal"])
        ev = read_recovery_evidence(paths["recovery"])
        print("exit_codes", codes)
        print("commit_calls", len(adapter.commit_calls))
        print("journal", j.phase, j.commit_status, j.failed_phase)
        print("evidence_failed_phase", ev.failed_phase)
        print("evidence_matches", ev.journal_sha256 == journal_binding_digest(j))
        print("target_count", len(list(paths["target"].glob("*.cred"))))


def probe_missing_evidence():
    section("P3 UNKNOWN 恢复证据缺失")
    with tempfile.TemporaryDirectory() as td:
        paths = make_paths(pathlib.Path(td))
        op = "1" * 32
        _, adapter = prepare_resume(
            paths, op, "UNKNOWN",
            {"op_db": op, "generation": 11, "role_oid": 1234},
            with_evidence=False,
        )
        c, _, e = run_main(make_argv(paths, "resume", op=op), adapter=adapter)
        print("exit", c, "stderr", e.strip())
        print("commit_calls", len(adapter.commit_calls))
        print("target_count", len(list(paths["target"].glob("*.cred"))))


def probe_publish_rebind_crash():
    section("P4 发布后证据重绑定前崩溃")
    with tempfile.TemporaryDirectory() as td:
        paths = make_paths(pathlib.Path(td))
        adapter = new_adapter()
        with make_write_failure_patch():
            c0, _, e0 = run_main(make_argv(paths), adapter=adapter)
        j0 = credgen.read_journal(paths["journal"])
        original = credgen.rebind_recovery_evidence

        def crash(path, evidence, journal, published, target, note, **kwargs):
            if note == "resume published":
                raise FencingError("P0001")
            return original(path, evidence, journal, published, target, note, **kwargs)

        with mock.patch.object(credgen, "rebind_recovery_evidence", side_effect=crash):
            c1, _, e1 = run_main(make_argv(paths, "resume", op=j0.op), adapter=adapter)
        ev1 = read_recovery_evidence(paths["recovery"])
        j1 = credgen.read_journal(paths["journal"])
        print("resume_exit", c1, "stderr", e1.strip())
        print("commit_calls", len(adapter.commit_calls))
        print("journal", j1.phase, j1.commit_status)
        print("evidence_published", ev1.published)
        print("evidence_matches", ev1.journal_sha256 == journal_binding_digest(j1))
        print("target_count", len(list(paths["target"].glob("*.cred"))))
        c2, _, e2 = run_main(make_argv(paths, "resume", op=j0.op), adapter=adapter)
        print("second_resume_exit", c2, "stderr", e2.strip())
        print("commit_calls_after", len(adapter.commit_calls))
        print("target_count_after", len(list(paths["target"].glob("*.cred"))))


def probe_partial_journal_write():
    section("P5 Journal 部分写入后失败")
    with tempfile.TemporaryDirectory() as td:
        paths = make_paths(pathlib.Path(td))
        adapter = new_adapter()

        def partial(path, journal):
            if journal.phase == "S0.5" and journal.commit_status == "COMMITTED":
                pathlib.Path(path).write_text("{", encoding="utf-8")
                raise FencingError("P0001")
            return pathlib.Path(path).write_text(
                json.dumps(journal.to_dict(), sort_keys=True), encoding="utf-8"
            )

        with mock.patch.object(credgen, "write_journal", side_effect=partial):
            c1, _, e1 = run_main(make_argv(paths), adapter=adapter)
        print("rotate_exit", c1, "stderr", e1.strip())
        print("journal_raw", repr(paths["journal"].read_text(encoding="utf-8")))
        try:
            credgen.read_journal(paths["journal"])
            print("journal_read", "OK")
        except BaseException as exc:
            print("journal_read", "FAIL", type(exc).__name__)
        c2, _, e2 = run_main(make_argv(paths, "resume", op="1" * 32), adapter=adapter)
        print("resume_exit", c2, "stderr", e2.strip())
        print("commit_calls", len(adapter.commit_calls))
        print("target_count", len(list(paths["target"].glob("*.cred"))))


def main():
    probe_committed_write_failure_then_resume()
    probe_repeated_unknown()
    probe_missing_evidence()
    probe_publish_rebind_crash()
    probe_partial_journal_write()
    print("\nPROBE_COMPLETE")


if __name__ == "__main__":
    main()
