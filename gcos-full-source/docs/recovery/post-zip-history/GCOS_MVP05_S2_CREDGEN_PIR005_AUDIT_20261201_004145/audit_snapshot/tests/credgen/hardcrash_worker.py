"""独立进程 worker：用于真实进程终止（os._exit）硬崩溃测试。

本文件只用于离线测试：Fake Adapter、合成凭证、临时目录。
不连接 PostgreSQL、不执行 SQL、不真实认证、不接触真实凭证。

模式：
  rotate-crash : 执行完整 rotate，在 write_journal(S0.7) 之后、
                 rebind_recovery_evidence() 之前用 os._exit 强制终止。
                 os._exit 不执行任何 except/finally/atexit/清理性状态修复。
  resume       : 在既有现场原地执行显式 resume --op=<32hex>。
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import pathlib
import sys
from unittest import mock

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(ROOT / "scripts" / "credgen"))
sys.path.insert(0, str(HERE))

import credgen  # noqa: E402
from test_fencing import (  # noqa: E402
    SYNTHETIC_CREDENTIAL, make_argv, make_paths, new_adapter,
)


def file_sha(path: pathlib.Path) -> str:
    if not path.is_file():
        return ""
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def write_effects(effects: pathlib.Path, payload: dict) -> None:
    effects.parent.mkdir(parents=True, exist_ok=True)
    with effects.open("w", encoding="utf-8") as fh:
        fh.write(json.dumps(payload, sort_keys=True) + "\n")
        fh.flush()
        os.fsync(fh.fileno())


def collect_effects(adapter, paths: dict, extra: dict | None = None) -> dict:
    payload = {
        "commit_calls": len(adapter.commit_calls),
        "commit_events": adapter.events.count("commit_generation"),
        "connect_calls": len(adapter.connect_calls),
        "target_sha256": file_sha(paths["target"] / next(
            (p.name for p in paths["target"].glob("src5_*.cred")), "__none__"
        )),
        "journal_sha256": file_sha(paths["journal"]),
        "evidence_sha256": file_sha(paths["recovery"]),
        "ledger_files": sorted(p.name for p in paths["target"].glob("gcos_auth_*.ledger")),
        "receipt_files": sorted(p.name for p in paths["target"].glob("*.receipt")),
    }
    if extra:
        payload.update(extra)
    return payload


def run_rotate_crash(root: pathlib.Path, effects: pathlib.Path) -> None:
    paths = make_paths(root)
    adapter = new_adapter()
    original = credgen.rebind_recovery_evidence
    crashed = {"done": False}

    def hook(*args, **kwargs):
        note = kwargs.get("note") or (args[5] if len(args) > 5 else "")
        if "published" in str(note) and not crashed["done"]:
            crashed["done"] = True
            # 在真正进程终止前把副作用计数落盘（os._exit 不 flush 缓冲）。
            write_effects(effects, collect_effects(adapter, paths, {
                "mode": "rotate-crash",
                "crash_point": "after_write_journal_S0.7_before_rebind_evidence",
            }))
            # 真正的进程终止：不执行 except/finally/enter_recovery/清理。
            os._exit(77)
        return original(*args, **kwargs)

    with mock.patch.object(credgen, "rebind_recovery_evidence", side_effect=hook):
        credgen.main(make_argv(paths), adapter=adapter)
    # 不应到达：若到达说明崩溃点未命中。
    write_effects(effects, {"mode": "rotate-crash", "error": "crash point not reached"})
    os._exit(78)


def run_resume(root: pathlib.Path, effects: pathlib.Path, op: str, tag: str) -> None:
    paths = make_paths(root)
    # 从 Journal 的已提交状态构造外部 DB 视图（Fake Adapter 注入）。
    # Journal 损坏或不匹配时归一为安全码 6，不回显异常文本（SEC-14）。
    adapter = new_adapter()
    try:
        journal = credgen.read_journal(paths["journal"])
        adapter.db_state = {
            "op_db": op,
            "generation": journal.expected_generation,
            "role_oid": journal.role_oid,
        }
        argv = make_argv(paths, "resume", op=op)
        code = credgen.main(argv, adapter=adapter)
    except BaseException:
        code = 6
    write_effects(effects, collect_effects(adapter, paths, {
        "mode": tag,
        "exit_code": code,
        "op": op,
    }))
    os._exit(code)


def run_resume_with_evidence_injection(
    root: pathlib.Path, effects: pathlib.Path, op: str, tag: str
) -> None:
    """注入 Evidence 持久化失败 / 持久化后二次崩溃（A-P4-02 负向）。"""
    paths = make_paths(root)
    adapter = new_adapter()
    code = 6
    try:
        journal = credgen.read_journal(paths["journal"])
        adapter.db_state = {
            "op_db": op,
            "generation": journal.expected_generation,
            "role_oid": journal.role_oid,
        }
        original = credgen.rebind_recovery_evidence

        if tag == "resume-evidence-write-fail":
            def failing(*a, **k):
                note = k.get("note") or (a[5] if len(a) > 5 else "")
                if "evidence rebind" in str(note):
                    raise credgen.FencingError("P0001")
                return original(*a, **k)
            with mock.patch.object(credgen, "rebind_recovery_evidence", side_effect=failing):
                code = credgen.main(make_argv(paths, "resume", op=op), adapter=adapter)
        else:  # resume-evidence-crash: 重绑写盘成功后立即硬退出
            def crash_after(*a, **k):
                note = k.get("note") or (a[5] if len(a) > 5 else "")
                result = original(*a, **k)
                if "evidence rebind" in str(note):
                    write_effects(effects, collect_effects(adapter, paths, {
                        "mode": tag, "exit_code": 77, "op": op,
                        "crash_point": "after_evidence_rebind_persisted",
                    }))
                    os._exit(77)
                return result
            with mock.patch.object(credgen, "rebind_recovery_evidence", side_effect=crash_after):
                code = credgen.main(make_argv(paths, "resume", op=op), adapter=adapter)
    except BaseException:
        code = 6
    if tag != "resume-evidence-crash":
        write_effects(effects, collect_effects(adapter, paths, {
            "mode": tag, "exit_code": code, "op": op,
        }))
    os._exit(code)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--mode", required=True,
                        choices=["rotate-crash", "resume", "resume2",
                                 "resume-evidence-write-fail", "resume-evidence-crash"])
    parser.add_argument("--dir", required=True)
    parser.add_argument("--effects", required=True)
    parser.add_argument("--op", default="")
    args = parser.parse_args()

    root = pathlib.Path(args.dir)
    effects = pathlib.Path(args.effects)
    if args.mode == "rotate-crash":
        run_rotate_crash(root, effects)
    elif args.mode in ("resume-evidence-write-fail", "resume-evidence-crash"):
        run_resume_with_evidence_injection(root, effects, args.op, args.mode)
    else:
        if len(args.op) != 32:
            os._exit(6)
        run_resume(root, effects, args.op, args.mode)


if __name__ == "__main__":
    main()
