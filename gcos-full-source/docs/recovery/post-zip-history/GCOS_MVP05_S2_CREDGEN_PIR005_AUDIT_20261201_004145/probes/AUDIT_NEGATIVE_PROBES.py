from __future__ import annotations

import csv
import hashlib
import json
import pathlib
import shutil
import subprocess
import sys
import tempfile
import time
from dataclasses import replace

AUDIT = pathlib.Path(__file__).resolve().parents[1]
SNAP = AUDIT / "audit_snapshot"
WORKER = SNAP / "tests/credgen/hardcrash_worker.py"
sys.path.insert(0, str(SNAP / "scripts/credgen"))
sys.path.insert(0, str(SNAP / "tests/credgen"))
import credgen  # noqa: E402
import state  # noqa: E402
from fake_adapter import SYNTHETIC_CREDENTIAL  # noqa: E402

STAMP = time.strftime("%Y%m%d_%H%M%S", time.gmtime())
OUT = pathlib.Path(tempfile.gettempdir()) / ("pir005neg_" + STAMP)
AUDIT_OUT = AUDIT / "evidence" / ("NEG_" + STAMP)
OUT.mkdir(parents=True, exist_ok=True)
AUDIT_OUT.mkdir(parents=True, exist_ok=True)


def sha(p: pathlib.Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest().upper() if p.is_file() else ""


def load(p: pathlib.Path) -> dict:
    return json.loads(p.read_text(encoding="utf-8"))


def dump(p: pathlib.Path, obj: dict) -> None:
    p.write_text(json.dumps(obj, sort_keys=True), encoding="utf-8")


def split(v: str) -> dict[str, str]:
    return {"part1": v[:32], "part2": v[32:]}


def run(cmd: list[str], case_dir: pathlib.Path, label: str) -> dict:
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=90)
    (case_dir / (label + "_COMMAND.json")).write_text(json.dumps({"argv": cmd}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    (case_dir / (label + "_STDOUT.txt")).write_text(proc.stdout, encoding="utf-8")
    (case_dir / (label + "_STDERR.txt")).write_text(proc.stderr, encoding="utf-8")
    return {"exit_code": proc.returncode, "stdout": proc.stdout, "stderr": proc.stderr, "secret_leak": SYNTHETIC_CREDENTIAL in (proc.stdout + proc.stderr)}


def snapshot(scene: pathlib.Path, case_dir: pathlib.Path, label: str) -> dict:
    dest = case_dir / label
    dest.mkdir(parents=True, exist_ok=True)
    out: dict[str, dict] = {}
    for p in sorted(scene.rglob("*")):
        if p.is_file():
            rel = p.relative_to(scene).as_posix()
            d = dest / rel
            d.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(p, d)
            h = split(sha(p))
            out[rel] = {"bytes": str(p.stat().st_size), "sha256_part1": h["part1"], "sha256_part2": h["part2"]}
    (case_dir / ("MANIFEST_" + label + ".json")).write_text(json.dumps(out, ensure_ascii=False, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    return out


def fresh_scene(case: str) -> tuple[pathlib.Path, pathlib.Path, dict]:
    case_dir = OUT / case
    case_dir.mkdir(parents=True, exist_ok=True)
    effects = case_dir / "effects"
    effects.mkdir(parents=True, exist_ok=True)
    scene = pathlib.Path(tempfile.mkdtemp(prefix="pir005_neg_"))
    crash_effects = effects / "crash.json"
    crash = run([sys.executable, str(WORKER), "--mode", "rotate-crash", "--dir", str(scene), "--effects", str(crash_effects)], case_dir, "CRASH")
    if crash["exit_code"] != 77:
        raise RuntimeError("crash setup failed for " + case + ": " + str(crash))
    return scene, case_dir, crash


def journal_and_evidence(scene: pathlib.Path) -> tuple[state.Journal, state.RecoveryEvidence, dict, dict]:
    jd = load(scene / "journal.json")
    ed = load(scene / "recovery.json")
    return state.Journal.from_dict(jd), state.RecoveryEvidence.from_dict(ed), jd, ed


def paths(scene: pathlib.Path, j: state.Journal) -> tuple[pathlib.Path, pathlib.Path, pathlib.Path]:
    return pathlib.Path(j.target_path), pathlib.Path(j.publish_receipt_path), pathlib.Path(j.auth_ledger_path)


def baseline(scene: pathlib.Path, j: state.Journal) -> dict:
    target, receipt, ledger = paths(scene, j)
    lines = ledger.read_text(encoding="utf-8").splitlines() if ledger.is_file() else []
    return {
        "target_sha": sha(target),
        "receipt_sha": sha(receipt),
        "precheck_count": sum(1 for x in lines if x.startswith("precheck ")),
        "t08_count": sum(1 for x in lines if x.startswith("t08 ")),
    }


def effects_data(case_dir: pathlib.Path, label: str) -> dict:
    p = case_dir / "effects" / (label + ".json")
    return load(p) if p.is_file() else {}


def evaluate(case_dir: pathlib.Path, scene: pathlib.Path, j: state.Journal, proc: dict, base: dict, effects: dict, label: str, expect_recover: bool = False) -> dict:
    current = baseline(scene, j)
    secret_leak = proc.get("secret_leak", False)
    no_duplicate = (
        effects.get("commit_calls") == 0
        and effects.get("commit_events") == 0
        and current["target_sha"] == base["target_sha"]
        and current["receipt_sha"] == base["receipt_sha"]
        and current["precheck_count"] == base["precheck_count"]
        and current["t08_count"] == base["t08_count"]
    )
    if expect_recover:
        fail_closed = proc["exit_code"] == 0
    else:
        fail_closed = proc["exit_code"] != 0
    verdict = "PASS" if fail_closed and no_duplicate and not secret_leak else "FAIL"
    return {
        "case": label,
        "exit_code": str(proc["exit_code"]),
        "fail_closed_or_recovered": "YES" if fail_closed else "NO",
        "commit_calls": str(effects.get("commit_calls", "")),
        "commit_events": str(effects.get("commit_events", "")),
        "target_unchanged": "YES" if current["target_sha"] == base["target_sha"] else "NO",
        "receipt_unchanged": "YES" if current["receipt_sha"] == base["receipt_sha"] else "NO",
        "precheck_unchanged": "YES" if current["precheck_count"] == base["precheck_count"] else "NO",
        "t08_unchanged": "YES" if current["t08_count"] == base["t08_count"] else "NO",
        "secret_leak": "NO" if not secret_leak else "YES",
        "verdict": verdict,
    }


def resume(scene: pathlib.Path, case_dir: pathlib.Path, op: str, label: str) -> tuple[dict, dict]:
    effects = case_dir / "effects" / (label + ".json")
    proc = run([sys.executable, str(WORKER), "--mode", "resume", "--dir", str(scene), "--effects", str(effects), "--op", op], case_dir, label)
    return proc, effects_data(case_dir, label)


def mutate_evidence(scene: pathlib.Path, j: state.Journal, e: state.RecoveryEvidence, ed: dict, **changes) -> state.RecoveryEvidence:
    e = replace(e, **changes)
    for k, v in changes.items():
        ed[k] = v
    ed["content_sha256"] = state.evidence_binding_digest(e)
    dump(scene / "recovery.json", ed)
    return e


results: list[dict[str, str]] = []

# 1 receipt missing
case = "receipt_missing"
scene, cdir, _ = fresh_scene(case)
j, e, jd, ed = journal_and_evidence(scene)
snapshot(scene, cdir, "raw_before")
base = baseline(scene, j)
pathlib.Path(j.publish_receipt_path).unlink()
base = baseline(scene, j)
proc, eff = resume(scene, cdir, j.op, "resume")
results.append(evaluate(cdir, scene, j, proc, base, eff, case))
snapshot(scene, cdir, "raw_after")

# 2 receipt self-check failure
case = "receipt_corrupt"
scene, cdir, _ = fresh_scene(case)
j, e, jd, ed = journal_and_evidence(scene)
snapshot(scene, cdir, "raw_before")
base = baseline(scene, j)
rp = pathlib.Path(j.publish_receipt_path)
rd = load(rp)
rd["content_sha256"] = "0" * 64
dump(rp, rd)
base = baseline(scene, j)
proc, eff = resume(scene, cdir, j.op, "resume")
results.append(evaluate(cdir, scene, j, proc, base, eff, case))
snapshot(scene, cdir, "raw_after")

# 3 receipt/journal mismatch
case = "receipt_journal_mismatch"
scene, cdir, _ = fresh_scene(case)
j, e, jd, ed = journal_and_evidence(scene)
snapshot(scene, cdir, "raw_before")
base = baseline(scene, j)
rp = pathlib.Path(j.publish_receipt_path)
rd = load(rp)
rd["publish_nonce"] = "e" * 32
data = dict(rd)
data.pop("content_sha256", None)
rd["content_sha256"] = state.canonical_digest(data).upper()
dump(rp, rd)
base = baseline(scene, j)
proc, eff = resume(scene, cdir, j.op, "resume")
results.append(evaluate(cdir, scene, j, proc, base, eff, case))
snapshot(scene, cdir, "raw_after")

# 4 target missing
case = "target_missing"
scene, cdir, _ = fresh_scene(case)
j, e, jd, ed = journal_and_evidence(scene)
snapshot(scene, cdir, "raw_before")
base = baseline(scene, j)
pathlib.Path(j.target_path).unlink()
base = baseline(scene, j)
proc, eff = resume(scene, cdir, j.op, "resume")
results.append(evaluate(cdir, scene, j, proc, base, eff, case))
snapshot(scene, cdir, "raw_after")

# 5 target replaced / sha mismatch
case = "target_sha_mismatch"
scene, cdir, _ = fresh_scene(case)
j, e, jd, ed = journal_and_evidence(scene)
snapshot(scene, cdir, "raw_before")
base = baseline(scene, j)
pathlib.Path(j.target_path).write_bytes(b"PIR005-TAMPERED")
base = baseline(scene, j)
proc, eff = resume(scene, cdir, j.op, "resume")
results.append(evaluate(cdir, scene, j, proc, base, eff, case))
snapshot(scene, cdir, "raw_after")

# 6 publish_nonce mismatch
case = "nonce_mismatch"
scene, cdir, _ = fresh_scene(case)
j, e, jd, ed = journal_and_evidence(scene)
snapshot(scene, cdir, "raw_before")
base = baseline(scene, j)
mutate_evidence(scene, j, e, ed, publish_nonce="e" * 32)
proc, eff = resume(scene, cdir, j.op, "resume")
results.append(evaluate(cdir, scene, j, proc, base, eff, case))
snapshot(scene, cdir, "raw_after")

# 7 op mismatch
case = "op_mismatch"
scene, cdir, _ = fresh_scene(case)
j, e, jd, ed = journal_and_evidence(scene)
snapshot(scene, cdir, "raw_before")
base = baseline(scene, j)
proc, eff = resume(scene, cdir, "0" * 32, "resume")
results.append(evaluate(cdir, scene, j, proc, base, eff, case))
snapshot(scene, cdir, "raw_after")

# 8 recovery_id mismatch
case = "recovery_id_mismatch"
scene, cdir, _ = fresh_scene(case)
j, e, jd, ed = journal_and_evidence(scene)
snapshot(scene, cdir, "raw_before")
base = baseline(scene, j)
mutate_evidence(scene, j, e, ed, recovery_id="e" * 32)
proc, eff = resume(scene, cdir, j.op, "resume")
results.append(evaluate(cdir, scene, j, proc, base, eff, case))
snapshot(scene, cdir, "raw_after")

# 9 evidence self-check failure
case = "evidence_selfcheck_failed"
scene, cdir, _ = fresh_scene(case)
j, e, jd, ed = journal_and_evidence(scene)
snapshot(scene, cdir, "raw_before")
base = baseline(scene, j)
ed["note"] = ed.get("note", "") + " tampered"
dump(scene / "recovery.json", ed)
proc, eff = resume(scene, cdir, j.op, "resume")
results.append(evaluate(cdir, scene, j, proc, base, eff, case))
snapshot(scene, cdir, "raw_after")

# 10 journal damaged
case = "journal_damaged"
scene, cdir, _ = fresh_scene(case)
j, e, jd, ed = journal_and_evidence(scene)
snapshot(scene, cdir, "raw_before")
base = baseline(scene, j)
(scene / "journal.json").write_text("{not-json", encoding="utf-8")
proc, eff = resume(scene, cdir, j.op, "resume")
results.append(evaluate(cdir, scene, j, proc, base, eff, case))
snapshot(scene, cdir, "raw_after")

# 11 missing intent
case = "missing_intent"
scene, cdir, _ = fresh_scene(case)
j, e, jd, ed = journal_and_evidence(scene)
snapshot(scene, cdir, "raw_before")
base = baseline(scene, j)
jd["publish_intent_sha256"] = ""
dump(scene / "journal.json", jd)
mutate_evidence(scene, j, e, ed, publish_intent_sha256="")
proc, eff = resume(scene, cdir, j.op, "resume")
results.append(evaluate(cdir, scene, j, proc, base, eff, case))
snapshot(scene, cdir, "raw_after")

# 12 illegal publish_state
case = "illegal_publish_state"
scene, cdir, _ = fresh_scene(case)
j, e, jd, ed = journal_and_evidence(scene)
snapshot(scene, cdir, "raw_before")
base = baseline(scene, j)
jd["publish_state"] = "INVALID"
dump(scene / "journal.json", jd)
proc, eff = resume(scene, cdir, j.op, "resume")
results.append(evaluate(cdir, scene, j, proc, base, eff, case))
snapshot(scene, cdir, "raw_after")

# 13 legacy P4
case = "legacy_p4"
scene, cdir, _ = fresh_scene(case)
j, e, jd, ed = journal_and_evidence(scene)
snapshot(scene, cdir, "raw_before")
base = baseline(scene, j)
pathlib.Path(j.publish_receipt_path).unlink()
jd["publish_state"] = "NONE"
jd["publish_intent_sha256"] = ""
jd["publish_receipt_path"] = ""
jd["publish_receipt_sha256"] = ""
jd["publish_nonce"] = ""
dump(scene / "journal.json", jd)
new_e = replace(
    e,
    publish_state="NONE",
    published=False,
    target_sha256="",
    publish_nonce="",
    publish_receipt_path="",
    publish_receipt_sha256="",
    publish_intent_sha256="",
)
ed = new_e.to_dict()
ed["content_sha256"] = state.evidence_binding_digest(new_e)
dump(scene / "recovery.json", ed)
base = baseline(scene, j)
proc, eff = resume(scene, cdir, j.op, "resume")
results.append(evaluate(cdir, scene, j, proc, base, eff, case))
snapshot(scene, cdir, "raw_after")

# 14 recovery auth failure
case = "recovery_auth_failure"
scene, cdir, _ = fresh_scene(case)
j, e, jd, ed = journal_and_evidence(scene)
snapshot(scene, cdir, "raw_before")
base = baseline(scene, j)
pathlib.Path(j.auth_ledger_path).write_text("precheck " + j.op + " " + "0" * 32 + "\n", encoding="utf-8")
proc, eff = resume(scene, cdir, j.op, "resume")
results.append(evaluate(cdir, scene, j, proc, base, eff, case))
snapshot(scene, cdir, "raw_after")

# 15 evidence persistence failure
case = "evidence_persistence_failure"
scene, cdir, _ = fresh_scene(case)
j, e, jd, ed = journal_and_evidence(scene)
snapshot(scene, cdir, "raw_before")
base = baseline(scene, j)
effects = cdir / "effects" / "resume_fail.json"
proc = run([sys.executable, str(WORKER), "--mode", "resume-evidence-write-fail", "--dir", str(scene), "--effects", str(effects), "--op", j.op], cdir, "resume_fail")
results.append(evaluate(cdir, scene, j, proc, base, effects_data(cdir, "resume_fail"), case))
snapshot(scene, cdir, "raw_after")

# 16 evidence persisted then second hard crash, then resume
case = "evidence_persisted_then_crash"
scene, cdir, _ = fresh_scene(case)
j, e, jd, ed = journal_and_evidence(scene)
snapshot(scene, cdir, "raw_before")
base = baseline(scene, j)
effects = cdir / "effects" / "resume_crash.json"
proc = run([sys.executable, str(WORKER), "--mode", "resume-evidence-crash", "--dir", str(scene), "--effects", str(effects), "--op", j.op], cdir, "resume_crash")
mid = baseline(scene, j)
proc2, eff2 = resume(scene, cdir, j.op, "resume_after_crash")
combined = {
    "exit_code": proc2["exit_code"],
    "secret_leak": proc.get("secret_leak", False) or proc2.get("secret_leak", False),
}
combined_effects = {
    "commit_calls": eff2.get("commit_calls"),
    "commit_events": eff2.get("commit_events"),
}
row = evaluate(cdir, scene, j, combined, mid, combined_effects, case, expect_recover=True)
row["exit_code"] = str(proc["exit_code"]) + "->" + str(proc2["exit_code"])
results.append(row)
snapshot(scene, cdir, "raw_after")

# 17 lock validation failure (direct, no filesystem scene)
case = "lock_validation_failure"
cdir = OUT / case
cdir.mkdir(parents=True, exist_ok=True)
try:
    credgen.LockSession(None).assert_held()
    lock_code = "NO_ERROR"
except state.FencingError as exc:
    lock_code = str(exc)
except Exception as exc:
    lock_code = "UNEXPECTED:" + type(exc).__name__
results.append({
    "case": case,
    "exit_code": "DIRECT:" + lock_code,
    "fail_closed_or_recovered": "YES" if lock_code != "NO_ERROR" and not lock_code.startswith("UNEXPECTED") else "NO",
    "commit_calls": "0",
    "commit_events": "0",
    "target_unchanged": "N/A",
    "receipt_unchanged": "N/A",
    "precheck_unchanged": "N/A",
    "t08_unchanged": "N/A",
    "secret_leak": "NO",
    "verdict": "PASS" if lock_code != "NO_ERROR" and not lock_code.startswith("UNEXPECTED") else "FAIL",
})

# 18 five-way consistency failure (direct)
case = "five_way_consistency_failure"
cdir = OUT / case
cdir.mkdir(parents=True, exist_ok=True)
scene, cdir2, _ = fresh_scene("five_way_setup")
j, e, jd, ed = journal_and_evidence(scene)
try:
    state.five_way_equal(j.op, j, scene / "tmp" / j.tmp_name, j.op, j.expected_generation, j.role_oid + 1)
    five_code = "NO_ERROR"
except state.FencingError as exc:
    five_code = str(exc)
except Exception as exc:
    five_code = "UNEXPECTED:" + type(exc).__name__
results.append({
    "case": case,
    "exit_code": "DIRECT:" + five_code,
    "fail_closed_or_recovered": "YES" if five_code != "NO_ERROR" and not five_code.startswith("UNEXPECTED") else "NO",
    "commit_calls": "0",
    "commit_events": "0",
    "target_unchanged": "N/A",
    "receipt_unchanged": "N/A",
    "precheck_unchanged": "N/A",
    "t08_unchanged": "N/A",
    "secret_leak": "NO",
    "verdict": "PASS" if five_code != "NO_ERROR" and not five_code.startswith("UNEXPECTED") else "FAIL",
})

with (OUT / "NEGATIVE_PROBE_MATRIX.csv").open("w", newline="", encoding="utf-8") as f:
    w = csv.DictWriter(f, fieldnames=list(results[0].keys()))
    w.writeheader()
    w.writerows(results)

summary = {
    "stamp": STAMP,
    "cases": len(results),
    "pass": sum(1 for r in results if r["verdict"] == "PASS"),
    "fail": sum(1 for r in results if r["verdict"] == "FAIL"),
    "verdict": "PASS" if all(r["verdict"] == "PASS" for r in results) else "FAIL",
}
(OUT / "NEGATIVE_PROBE_SUMMARY.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
shutil.copy2(OUT / "NEGATIVE_PROBE_MATRIX.csv", AUDIT_OUT / "NEGATIVE_PROBE_MATRIX.csv")
shutil.copy2(OUT / "NEGATIVE_PROBE_SUMMARY.json", AUDIT_OUT / "NEGATIVE_PROBE_SUMMARY.json")
(AUDIT_OUT / "LOCATION.txt").write_text(
    "Raw negative-probe evidence root: " + str(OUT) + "\n"
    "This short path is used to avoid Windows MAX_PATH=260. "
    "The directory is not deleted and is included in the configured E:/tmp backup source.\n",
    encoding="utf-8",
)
print("RAW_ROOT", str(OUT))
print("STAMP", STAMP)
print("CASES", summary["cases"], "PASS", summary["pass"], "FAIL", summary["fail"], "VERDICT", summary["verdict"])
for r in results:
    print(r["case"], r["exit_code"], r["verdict"])
