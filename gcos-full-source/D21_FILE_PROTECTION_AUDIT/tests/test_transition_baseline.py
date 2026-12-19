# -*- coding: utf-8 -*-
"""transition-baseline 扩展的回归测试（只读主档；临时文件均落在 tempfile）。"""
import csv
import importlib.util
import os
import tempfile
import unittest

AUDIT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCRIPT = os.path.join(AUDIT_ROOT, "gcos_d21_integrity.py")
OLD_MAIN = os.path.join(AUDIT_ROOT, "tests", "main_before_transition_20261130.md")
spec = importlib.util.spec_from_file_location("gcos_d21_integrity", SCRIPT)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)


class TransitionBaselineTests(unittest.TestCase):
    def test_01_approved_diff_accepted(self):
        ok, details = mod.validate_transition_diff(OLD_MAIN, mod.APPROVED_WORK, mod.APPROVED_WORK)
        self.assertTrue(ok, [d for d in details if not d[1]])
        diffs = [i + 1 for i, (a, b) in enumerate(
            zip(mod.read_lines(OLD_MAIN), mod.read_lines(mod.APPROVED_WORK))) if a != b]
        self.assertEqual(diffs, [159, 225])

    def test_02_unauthorized_outside_change_rejected(self):
        lines = mod.read_lines(mod.APPROVED_WORK)
        tampered_line = next(i for i, l in enumerate(lines) if l.startswith("| **A｜批准①**"))
        lines[tampered_line] += " UNAUTHORIZED"
        with tempfile.TemporaryDirectory() as td:
            p = os.path.join(td, "tampered.md")
            with open(p, "w", encoding="utf-8", newline="") as f:
                f.write("\n".join(lines))
            ok, details = mod.validate_transition_diff(OLD_MAIN, p, mod.APPROVED_WORK)
            self.assertFalse(ok)
            self.assertTrue(any(name == "工作副本与批准草案逐字节一致" and not passed
                                for name, passed, _ in details))

    def test_03_unauthorized_allowed_line_change_rejected(self):
        lines = mod.read_lines(mod.APPROVED_WORK)
        idx = next(i for i, l in enumerate(lines) if l.startswith("| 崩溃转储 / 页面文件 / 休眠文件 |"))
        lines[idx] = "| 崩溃转储 / 页面文件 | 堆内容 | **否** |"
        with tempfile.TemporaryDirectory() as td:
            p = os.path.join(td, "tampered_of2.md")
            with open(p, "w", encoding="utf-8", newline="") as f:
                f.write("\n".join(lines))
            ok, details = mod.validate_transition_diff(OLD_MAIN, p, mod.APPROVED_WORK)
            self.assertFalse(ok)
            self.assertTrue(any(name == "工作副本与批准草案逐字节一致" and not passed
                                for name, passed, _ in details))

    def test_04_old_baseline_preflight_rejection(self):
        with tempfile.TemporaryDirectory() as td:
            bad_man = os.path.join(td, "manifest.csv")
            hdr, byid, rows = mod.read_manifest(mod.MANIFEST)
            si = hdr.index("sha256")
            for r in rows[1:]:
                if r[0] == "DL-01":
                    r[si] = "0" * 64
            with open(bad_man, "w", encoding="utf-8-sig", newline="") as f:
                csv.writer(f, lineterminator="\r\n").writerows(rows)
            rc = mod.preflight(mod.APPROVED_WORK, bad_man, record=False)
            self.assertEqual(rc, mod.EXIT_STOP)

    def test_05_transition_structure_check(self):
        ok_relaxed, _ = mod.check_structure(mod.APPROVED_WORK, OLD_MAIN, require_identity=False)
        ok_strict, _ = mod.check_structure(mod.APPROVED_WORK, OLD_MAIN, require_identity=True)
        self.assertTrue(ok_relaxed)
        self.assertFalse(ok_strict)

    def test_06_candidate_manifest_scope(self):
        with tempfile.TemporaryDirectory() as td:
            cand_dir = os.path.join(td, "cand")
            cand_main, cand_man, details = mod.build_transition_candidate(cand_dir)
            self.assertTrue(cand_main and cand_man)
            self.assertTrue(all(p for _, p, *_ in details), details)
            old_hdr, old_byid, old_rows = mod.read_manifest(mod.MANIFEST)
            new_hdr, new_byid, _ = mod.read_manifest(cand_man)
            si, bi = old_hdr.index("sha256"), old_hdr.index("bytes")
            self.assertEqual(new_byid["DL-01"][si], mod.sha(cand_main))
            for row in old_rows[1:]:
                if row[0] != "DL-01":
                    self.assertEqual(row, new_byid[row[0]])
            for k in range(len(old_byid["DL-01"])):
                if k not in (si, bi):
                    self.assertEqual(old_byid["DL-01"][k], new_byid["DL-01"][k])

    def test_07_explicit_confirm_flag_present(self):
        with open(SCRIPT, encoding="utf-8") as f:
            parser_help = f.read()
        self.assertIn('p.add_argument("--confirm", action="store_true")', parser_help)
        self.assertIn('p.add_argument("--work", default=APPROVED_WORK)', parser_help)


if __name__ == "__main__":
    unittest.main(verbosity=2)
