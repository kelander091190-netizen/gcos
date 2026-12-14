"""REPAIR005：真正独立进程硬崩溃恢复测试。

每个场景都用独立 OS 进程执行 rotate 或 resume；rotate 进程在
write_journal(S0.7) 之后、rebind_recovery_evidence() 之前用 os._exit 强制终止，
不执行业务 except/finally/enter_recovery/清理性状态修复。
恢复进程在**同一目录、同一文件路径**下启动，避免路径伪影。

全部使用 Fake Adapter、合成凭证、临时目录；不连接 PostgreSQL、不执行 SQL、
不真实认证、不接触真实凭证。
"""
from __future__ import annotations

import hashlib
import json
import pathlib
import shutil
import subprocess
import sys
import tempfile
import unittest

HERE = pathlib.Path(__file__).resolve().parent
WORKER = HERE / "hardcrash_worker.py"
PY = sys.executable


def file_sha(path: pathlib.Path) -> str:
    if not path.is_file():
        return ""
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def run_worker(mode: str, workdir: pathlib.Path, effects: pathlib.Path, op: str = "") -> int:
    cmd = [PY, str(WORKER), "--mode", mode, "--dir", str(workdir), "--effects", str(effects)]
    if op:
        cmd.extend(["--op", op])
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
    return proc.returncode


def find_journal(workdir: pathlib.Path) -> dict:
    return json.loads((workdir / "journal.json").read_text(encoding="utf-8"))


def find_evidence(workdir: pathlib.Path) -> dict:
    return json.loads((workdir / "recovery.json").read_text(encoding="utf-8"))


def find_target(workdir: pathlib.Path) -> pathlib.Path:
    target_dir = workdir / "target"
    hits = list(target_dir.glob("src5_*.cred"))
    assert len(hits) == 1, hits
    return hits[0]


def find_receipt(workdir: pathlib.Path) -> pathlib.Path:
    target_dir = workdir / "target"
    hits = list(target_dir.glob("*.receipt"))
    assert len(hits) == 1, hits
    return hits[0]


class TestIndependentProcessHardCrash(unittest.TestCase):
    def make_crash_scene(self):
        """创建独立临时目录，用独立进程执行 rotate 并在重绑前硬退出。"""
        root = pathlib.Path(tempfile.mkdtemp(prefix="hardcrash_"))
        effects_dir = root.parent / (root.name + "_effects")
        effects_dir.mkdir(parents=True, exist_ok=True)
        effects = effects_dir / "rotate.json"
        code = run_worker("rotate-crash", root, effects)
        self.assertEqual(code, 77, "rotate 进程应在崩溃点 os._exit(77)")
        journal = find_journal(root)
        evidence = find_evidence(root)
        return root, effects_dir, effects, journal, evidence

    def assert_crash_scene(self, root, journal, evidence):
        self.assertEqual(journal["phase"], "S0.7")
        self.assertEqual(journal["publish_state"], "PUBLISHED")
        self.assertEqual(evidence["publish_state"], "PUBLISH_INTENT")
        self.assertFalse(evidence["published"])
        self.assertTrue(find_receipt(root).is_file())
        target = find_target(root)
        target_sha = hashlib.sha256(target.read_bytes()).hexdigest()
        self.assertEqual(target_sha, journal["target_sha256"])
        self.assertEqual(evidence["op"], journal["op"])
        self.assertEqual(evidence["recovery_id"], journal["recovery_id"])

    def test_01_hard_crash_scene_is_valid(self):
        root, effects_dir, effects, journal, evidence = self.make_crash_scene()
        try:
            self.assert_crash_scene(root, journal, evidence)
            payload = json.loads(effects.read_text(encoding="utf-8"))
            self.assertEqual(payload["crash_point"],
                             "after_write_journal_S0.7_before_rebind_evidence")
            self.assertEqual(payload["commit_calls"], 1)
        finally:
            shutil.rmtree(root, ignore_errors=True)
            shutil.rmtree(effects_dir, ignore_errors=True)

    def test_02_hard_crash_resume_converges(self):
        root, effects_dir, effects, journal, evidence = self.make_crash_scene()
        try:
            self.assert_crash_scene(root, journal, evidence)
            op = journal["op"]
            before_target = file_sha(find_target(root))
            before_receipt = file_sha(find_receipt(root))

            resume_effects = effects_dir / "resume.json"
            code = run_worker("resume", root, resume_effects, op)
            self.assertEqual(code, 0, "合法硬崩溃现场应恢复成功")
            eff = json.loads(resume_effects.read_text(encoding="utf-8"))
            self.assertEqual(eff["exit_code"], 0)
            self.assertEqual(eff["commit_calls"], 0, "resume 不得重复 COMMIT")
            self.assertEqual(eff["commit_events"], 0)
            self.assertEqual(file_sha(find_target(root)), before_target, "Target 内容不得变化")
            self.assertEqual(file_sha(find_receipt(root)), before_receipt, "Receipt 不得被覆盖")

            after = find_evidence(root)
            self.assertEqual(after["publish_state"], "PUBLISHED")
            self.assertTrue(after["published"])
            self.assertEqual(find_journal(root)["phase"], "S0.7")
        finally:
            shutil.rmtree(root, ignore_errors=True)
            shutil.rmtree(effects_dir, ignore_errors=True)

    def test_03_second_resume_is_idempotent(self):
        root, effects_dir, effects, journal, evidence = self.make_crash_scene()
        try:
            op = journal["op"]
            self.assertEqual(run_worker("resume", root, effects_dir / "r1.json", op), 0)
            e1 = find_evidence(root)
            target1 = file_sha(find_target(root))
            receipt1 = file_sha(find_receipt(root))

            code2 = run_worker("resume2", root, effects_dir / "r2.json", op)
            self.assertEqual(code2, 6, "已收敛后再次 resume 应 Fail-Closed")
            # 幂等约束：不重复 COMMIT/发布/认证，Target 与 Receipt 字节不变。
            # Fail-Closed 后写 S6 安全证据是既有语义，不视为重复副作用。
            self.assertEqual(file_sha(find_target(root)), target1)
            self.assertEqual(file_sha(find_receipt(root)), receipt1)
            eff2 = json.loads((effects_dir / "r2.json").read_text(encoding="utf-8"))
            self.assertEqual(eff2["commit_calls"], 0)
            self.assertEqual(eff2["commit_events"], 0)
            e2 = find_evidence(root)
            self.assertEqual(e2["op"], e1["op"])
            self.assertEqual(e2["recovery_id"], e1["recovery_id"])
            self.assertEqual(e2["target_sha256"], e1["target_sha256"])
        finally:
            shutil.rmtree(root, ignore_errors=True)
            shutil.rmtree(effects_dir, ignore_errors=True)

    # ---------------- 负向测试 ----------------
    def mutate_and_resume(self, mutator, expected_code=6):
        root, effects_dir, effects, journal, evidence = self.make_crash_scene()
        try:
            mutator(root, journal, evidence)
            op = journal["op"]
            code = run_worker("resume", root, effects_dir / "neg.json", op)
            self.assertEqual(code, expected_code)
            eff = json.loads((effects_dir / "neg.json").read_text(encoding="utf-8"))
            self.assertEqual(eff["commit_calls"], 0, "负向场景不得产生 COMMIT 副作用")
            return root, journal
        except Exception:
            shutil.rmtree(root, ignore_errors=True)
            shutil.rmtree(effects_dir, ignore_errors=True)
            raise

    def test_10_receipt_missing(self):
        def m(root, j, e):
            find_receipt(root).unlink()
        root, _ = self.mutate_and_resume(m)
        shutil.rmtree(root, ignore_errors=True)

    def test_11_receipt_selfcheck_failed(self):
        def m(root, j, e):
            p = find_receipt(root)
            data = json.loads(p.read_text(encoding="utf-8"))
            data["target_sha256"] = "0" * 64
            p.write_text(json.dumps(data, sort_keys=True) + "\n", encoding="utf-8")
        root, _ = self.mutate_and_resume(m)
        shutil.rmtree(root, ignore_errors=True)

    def test_12_receipt_journal_mismatch(self):
        def m(root, j, e):
            p = find_receipt(root)
            data = json.loads(p.read_text(encoding="utf-8"))
            data["publish_nonce"] = "a" * 32
            p.write_text(json.dumps(data, sort_keys=True) + "\n", encoding="utf-8")
        root, _ = self.mutate_and_resume(m)
        shutil.rmtree(root, ignore_errors=True)

    def test_13_target_missing(self):
        def m(root, j, e):
            find_target(root).unlink()
        root, _ = self.mutate_and_resume(m)
        shutil.rmtree(root, ignore_errors=True)

    def test_14_target_sha_mismatch(self):
        def m(root, j, e):
            find_target(root).write_text("TAMPERED", encoding="utf-8")
        root, _ = self.mutate_and_resume(m)
        shutil.rmtree(root, ignore_errors=True)

    def test_15_publish_nonce_mismatch(self):
        def m(root, j, e):
            e["publish_nonce"] = "b" * 32
            # 重算 evidence 自校验，模拟"合法自校验但字段被改"
            payload = dict(e)
            payload.pop("content_sha256", None)
            e["content_sha256"] = hashlib.sha256(
                json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
            ).hexdigest()
            (root / "recovery.json").write_text(json.dumps(e, sort_keys=True) + "\n", encoding="utf-8")
        root, _ = self.mutate_and_resume(m)
        shutil.rmtree(root, ignore_errors=True)

    def test_16_evidence_selfcheck_failed(self):
        def m(root, j, e):
            e["note"] = "tampered"
            (root / "recovery.json").write_text(json.dumps(e, sort_keys=True) + "\n", encoding="utf-8")
        root, _ = self.mutate_and_resume(m)
        shutil.rmtree(root, ignore_errors=True)

    def test_17_journal_damaged(self):
        def m(root, j, e):
            (root / "journal.json").write_text("damaged\n", encoding="utf-8")
        root, _ = self.mutate_and_resume(m)
        shutil.rmtree(root, ignore_errors=True)

    def test_18_illegal_publish_state(self):
        def m(root, j, e):
            e["publish_state"] = "BOGUS"
            (root / "recovery.json").write_text(json.dumps(e, sort_keys=True) + "\n", encoding="utf-8")
        root, _ = self.mutate_and_resume(m)
        shutil.rmtree(root, ignore_errors=True)

    def test_19_op_mismatch(self):
        def m(root, j, e):
            (root / "journal.json").write_text(
                json.dumps(dict(j, op="9" * 32), sort_keys=True) + "\n", encoding="utf-8"
            )
        root, _ = self.mutate_and_resume(m)
        shutil.rmtree(root, ignore_errors=True)

    def test_20_recovery_id_mismatch(self):
        def m(root, j, e):
            e["recovery_id"] = "f" * 32
            payload = dict(e)
            payload.pop("content_sha256", None)
            e["content_sha256"] = hashlib.sha256(
                json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
            ).hexdigest()
            (root / "recovery.json").write_text(json.dumps(e, sort_keys=True) + "\n", encoding="utf-8")
        root, _ = self.mutate_and_resume(m)
        shutil.rmtree(root, ignore_errors=True)

    def test_21_missing_intent_field(self):
        def m(root, j, e):
            e["publish_intent_sha256"] = ""
            payload = dict(e)
            payload.pop("content_sha256", None)
            e["content_sha256"] = hashlib.sha256(
                json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
            ).hexdigest()
            (root / "recovery.json").write_text(json.dumps(e, sort_keys=True) + "\n", encoding="utf-8")
        root, _ = self.mutate_and_resume(m)
        shutil.rmtree(root, ignore_errors=True)

    def test_22_legacy_p4_state_fails_closed(self):
        """历史 P4：target 存在但无 intent/receipt，不自动兼容。"""
        root = pathlib.Path(tempfile.mkdtemp(prefix="legacy_p4_"))
        effects_dir = root.parent / (root.name + "_effects")
        effects_dir.mkdir(parents=True, exist_ok=True)
        try:
            import sys as _sys
            sys_path = HERE.parents[1] / "tests" / "credgen"
            if str(sys_path) not in _sys.path:
                _sys.path.insert(0, str(sys_path))
            from test_fencing import make_paths, new_adapter
            from test_publish_receipt_repair import build_legacy_state
            paths = make_paths(root)
            _, adapter, _target = build_legacy_state(paths, "1" * 32, published=True)
            # 直接调用 mian 走进程内路径（历史 P4 不依赖独立进程崩溃机制）
            from unittest import mock
            import credgen as _credgen
            sys_script = HERE.parents[1] / "scripts" / "credgen"
            if str(sys_script) not in _sys.path:
                _sys.path.insert(0, str(sys_script))
            argv = [
                "resume", "--host", "127.0.0.1", "--port", "5432", "--role", "role_a",
                "--tmp-dir", str(paths["tmp"]), "--target-dir", str(paths["target"]),
                "--journal-path", str(paths["journal"]),
                "--candidate-ref", "SYNTHETIC_CREDENTIAL",
                "--recovery-path", str(paths["recovery"]), "--timeout", "1.0",
                "--op", "1" * 32,
            ]
            out = __import__("io").StringIO()
            err = __import__("io").StringIO()
            with __import__("contextlib").redirect_stdout(out), __import__("contextlib").redirect_stderr(err):
                code = _credgen.main(argv, adapter=adapter)
            self.assertEqual(code, 6)
            self.assertEqual(adapter.commit_calls, [])
        finally:
            shutil.rmtree(root, ignore_errors=True)
            shutil.rmtree(effects_dir, ignore_errors=True)

    def test_24_evidence_persistence_failure_fails_closed(self):
        root, effects_dir, _, journal, _ = self.make_crash_scene()
        try:
            op = journal["op"]
            code = run_worker("resume-evidence-write-fail", root,
                              effects_dir / "ewf.json", op)
            self.assertEqual(code, 6, "Evidence 持久化失败必须 Fail-Closed")
            eff = json.loads((effects_dir / "ewf.json").read_text(encoding="utf-8"))
            self.assertEqual(eff["commit_calls"], 0)
        finally:
            shutil.rmtree(root, ignore_errors=True)
            shutil.rmtree(effects_dir, ignore_errors=True)

    def test_25_evidence_persisted_then_process_crash_recovers(self):
        root, effects_dir, _, journal, _ = self.make_crash_scene()
        try:
            op = journal["op"]
            code = run_worker("resume-evidence-crash", root,
                              effects_dir / "ecrash.json", op)
            self.assertEqual(code, 77, "重绑后二次崩溃应在注入点退出")
            # 二次崩溃发生在 T08 之前；再次 resume 只补做未完成的 T08，
            # 不得重复 COMMIT / 发布 / precheck。
            code2 = run_worker("resume2", root, effects_dir / "ecrash2.json", op)
            self.assertEqual(code2, 0)
            eff2 = json.loads((effects_dir / "ecrash2.json").read_text(encoding="utf-8"))
            self.assertEqual(eff2["commit_calls"], 0)
            self.assertEqual(eff2["commit_events"], 0)
            ev = find_evidence(root)
            self.assertEqual(ev["publish_state"], "PUBLISHED")
            self.assertTrue(ev["published"])
        finally:
            shutil.rmtree(root, ignore_errors=True)
            shutil.rmtree(effects_dir, ignore_errors=True)

    def test_23_consecutive_three_resumes_no_publish_commit(self):
        root, effects_dir, _, journal, _ = self.make_crash_scene()
        try:
            op = journal["op"]
            self.assertEqual(run_worker("resume", root, effects_dir / "c1.json", op), 0)
            target1 = file_sha(find_target(root))
            receipt1 = file_sha(find_receipt(root))
            for n in (2, 3):
                code = run_worker("resume2", root, effects_dir / f"c{n}.json", op)
                self.assertEqual(code, 6)
                eff = json.loads((effects_dir / f"c{n}.json").read_text(encoding="utf-8"))
                self.assertEqual(eff["commit_calls"], 0)
                self.assertEqual(eff["commit_events"], 0)
                self.assertEqual(file_sha(find_target(root)), target1)
                self.assertEqual(file_sha(find_receipt(root)), receipt1)
        finally:
            shutil.rmtree(root, ignore_errors=True)
            shutil.rmtree(effects_dir, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
