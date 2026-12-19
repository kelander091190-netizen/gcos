"""独立审计只读动态探针：只使用合成字符串与系统临时目录，不修改项目源码。"""

from __future__ import annotations

import hashlib
import json
import pathlib
import sys
import tempfile
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[4]
sys.path.insert(0, str(ROOT / "scripts" / "credgen"))
sys.path.insert(0, str(ROOT / "tests" / "credgen"))

import credgen  # noqa: E402
from state import (  # noqa: E402
    FencingError,
    evidence_binding_digest,
    journal_binding_digest,
    make_recovery_evidence,
    read_recovery_evidence,
    write_recovery_evidence,
)
from test_fencing import (  # noqa: E402
    BASE_OP,
    make_argv,
    make_paths,
    run_main,
)
from test_recovery_auth_repair import prepare_resume  # noqa: E402


def emit(label: str, value: dict) -> None:
    print(label + " " + json.dumps(value, sort_keys=True))


def a06_repeat_unknown_with_existing_evidence() -> None:
    with tempfile.TemporaryDirectory() as td:
        paths = make_paths(pathlib.Path(td))
        op = "1" * 32
        _, adapter = prepare_resume(
            paths, op, "UNKNOWN",
            {"op_db": BASE_OP, "generation": 10, "role_oid": 1234},
            with_evidence=True, published=False,
        )
        adapter.injection["commit_unknown"] = True
        code, out, err = run_main(make_argv(paths, "resume", op=op), adapter=adapter)
        journal = credgen.read_journal(paths["journal"])
        evidence = read_recovery_evidence(paths["recovery"])
        emit("A06_REPEAT_UNKNOWN", {
            "exit_code": code,
            "stderr": err.strip(),
            "commit_calls": adapter.commit_calls,
            "journal_commit_status": journal.commit_status,
            "journal_phase": journal.phase,
            "journal_failed_phase": journal.failed_phase,
            "journal_recovery_id": journal.recovery_id,
            "evidence_recovery_id": evidence.recovery_id,
            "evidence_journal_match": evidence.journal_sha256 == journal_binding_digest(journal),
            "evidence_recovery_match": evidence.recovery_id == journal.recovery_id,
        })


def a06_commit_success_then_publish_crash() -> None:
    with tempfile.TemporaryDirectory() as td:
        paths = make_paths(pathlib.Path(td))
        op = "1" * 32
        _, adapter = prepare_resume(
            paths, op, "UNKNOWN",
            {"op_db": BASE_OP, "generation": 10, "role_oid": 1234},
            with_evidence=True, published=False,
        )
        def crash(*args, **kwargs):
            raise FencingError("08006")
        with mock.patch.object(credgen, "publish_candidate", side_effect=crash):
            first_code, _, first_err = run_main(
                make_argv(paths, "resume", op=op), adapter=adapter
            )
        journal = credgen.read_journal(paths["journal"])
        evidence = read_recovery_evidence(paths["recovery"])
        second_code, _, second_err = run_main(
            make_argv(paths, "resume", op=op), adapter=adapter
        )
        emit("A06_COMMIT_SUCCESS_PUBLISH_CRASH", {
            "first_exit_code": first_code,
            "first_stderr": first_err.strip(),
            "commit_calls": adapter.commit_calls,
            "journal_commit_status": journal.commit_status,
            "journal_phase": journal.phase,
            "evidence_journal_match": evidence.journal_sha256 == journal_binding_digest(journal),
            "target_exists": (paths["target"] / ("src5_" + op + ".cred")).exists(),
            "tmp_exists": (paths["tmp"] / ("gcos_credgen_" + op + ".tmp")).exists(),
            "second_exit_code": second_code,
            "second_stderr": second_err.strip(),
        })


def a16_attempted_t08_is_not_retried() -> None:
    with tempfile.TemporaryDirectory() as td:
        paths = make_paths(pathlib.Path(td))
        op = "1" * 32
        _, adapter = prepare_resume(
            paths, op, "COMMITTED",
            {"op_db": op, "generation": 11, "role_oid": 1234},
            with_evidence=True, published=True, t08_state="attempt",
        )
        ledger = paths["target"] / ("gcos_auth_" + op + ".ledger")
        before = ledger.read_text(encoding="utf-8").splitlines()
        code, out, err = run_main(make_argv(paths, "resume", op=op), adapter=adapter)
        after = ledger.read_text(encoding="utf-8").splitlines()
        emit("A16_ATTEMPTED_NO_RETRY", {
            "exit_code": code,
            "stderr": err.strip(),
            "ledger_before": before,
            "ledger_after": after,
            "auth_probe_calls": sum(c.auth_probes for c in adapter.connection_objects),
            "commit_calls": adapter.commit_calls,
        })


def a16_empty_ledger_published_is_rejected() -> None:
    with tempfile.TemporaryDirectory() as td:
        paths = make_paths(pathlib.Path(td))
        op = "1" * 32
        _, adapter = prepare_resume(
            paths, op, "COMMITTED",
            {"op_db": op, "generation": 11, "role_oid": 1234},
            with_evidence=True, published=True,
        )
        ledger = paths["target"] / ("gcos_auth_" + op + ".ledger")
        ledger.write_text("", encoding="utf-8")
        journal = credgen.read_journal(paths["journal"])
        journal = journal.__class__(**dict(
            journal.to_dict(),
            auth_ledger_sha256=hashlib.sha256(b"").hexdigest(),
        ))
        credgen.write_journal(paths["journal"], journal)
        old = read_recovery_evidence(paths["recovery"])
        target = paths["target"] / ("src5_" + op + ".cred")
        updated = make_recovery_evidence(
            old.op, old.failed_phase, old.code, old.published, str(target),
            journal_binding_digest(journal), old.recovery_id, "audit rebind",
        )
        paths["recovery"].unlink()
        write_recovery_evidence(paths["recovery"], updated)
        code, out, err = run_main(make_argv(paths, "resume", op=op), adapter=adapter)
        emit("A16_EMPTY_LEDGER_PUBLISHED", {
            "exit_code": code,
            "stderr": err.strip(),
            "ledger_lines": ledger.read_text(encoding="utf-8").splitlines(),
            "auth_probe_calls": sum(c.auth_probes for c in adapter.connection_objects),
            "target_exists": target.exists(),
        })


def sec14_failure_output_is_safe() -> None:
    with tempfile.TemporaryDirectory() as td:
        paths = make_paths(pathlib.Path(td))
        code, out, err = run_main(
            make_argv(paths, "resume", op="2" * 32), adapter=None
        )
        emit("SEC14_RESUME_BAD_OP", {
            "exit_code": code,
            "stdout": out,
            "stderr": err.strip(),
        })


if __name__ == "__main__":
    emit("PROBE_BEGIN", {"root": str(ROOT)})
    a06_repeat_unknown_with_existing_evidence()
    a06_commit_success_then_publish_crash()
    a16_attempted_t08_is_not_retried()
    a16_empty_ledger_published_is_rejected()
    sec14_failure_output_is_safe()
    emit("PROBE_END", {})
