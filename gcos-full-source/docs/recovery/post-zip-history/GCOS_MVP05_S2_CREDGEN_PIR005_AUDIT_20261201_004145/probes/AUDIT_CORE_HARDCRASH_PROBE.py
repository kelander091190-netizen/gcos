from __future__ import annotations

import csv
import hashlib
import json
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile
import time

AUDIT = pathlib.Path(__file__).resolve().parents[1]
SNAP = AUDIT / "audit_snapshot"
WORKER = SNAP / "tests/credgen/hardcrash_worker.py"
sys.path.insert(0, str(SNAP / "scripts/credgen"))
sys.path.insert(0, str(SNAP / "tests/credgen"))
import state  # noqa: E402
from fake_adapter import SYNTHETIC_CREDENTIAL  # noqa: E402

STAMP = time.strftime("%Y%m%d_%H%M%S", time.gmtime())
OUT = AUDIT / "evidence" / ("CORE_" + STAMP)
SCENE = pathlib.Path(tempfile.mkdtemp(prefix="pir005_core_"))
EFFECTS = OUT / "effects"
RAW = OUT / "raw"
for p in (OUT, SCENE, EFFECTS, RAW):
    p.mkdir(parents=True, exist_ok=True)


def sha(p: pathlib.Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest().upper()


def split(value: str) -> dict[str, str]:
    value = value or ""
    return {"part1": value[:32], "part2": value[32:]}


def load_json(p: pathlib.Path) -> dict:
    return json.loads(p.read_text(encoding="utf-8"))


def write_json(p: pathlib.Path, obj: object) -> None:
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(obj, ensure_ascii=False, indent=2, sort_keys=True) + "\n", encoding="utf-8")


def run(cmd: list[str], label: str) -> dict:
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=90)
    write_json(OUT / (label + "_COMMAND.json"), {"argv": cmd, "cwd": str(pathlib.Path.cwd())})
    (OUT / (label + "_STDOUT.txt")).write_text(proc.stdout, encoding="utf-8")
    (OUT / (label + "_STDERR.txt")).write_text(proc.stderr, encoding="utf-8")
    return {
        "argv": cmd,
        "exit_code": proc.returncode,
        "stdout": proc.stdout,
        "stderr": proc.stderr,
        "secret_leak": SYNTHETIC_CREDENTIAL in (proc.stdout + proc.stderr),
    }


def capture(label: str) -> None:
    dest = RAW / label
    dest.mkdir(parents=True, exist_ok=True)
    rows: list[dict[str, str]] = []
    for p in sorted(SCENE.rglob("*")):
        if p.is_file():
            rel = p.relative_to(SCENE).as_posix()
            d = dest / rel
            d.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(p, d)
            h = split(sha(p))
            rows.append({
                "relative_path": rel,
                "bytes": str(p.stat().st_size),
                "sha256_part1": h["part1"],
                "sha256_part2": h["part2"],
            })
    with (OUT / ("RAW_MANIFEST_" + label + ".csv")).open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=["relative_path", "bytes", "sha256_part1", "sha256_part2"])
        w.writeheader()
        w.writerows(rows)


def parse_scene(label: str) -> dict:
    jd = load_json(SCENE / "journal.json")
    ed = load_json(SCENE / "recovery.json")
    j = state.Journal.from_dict(jd)
    e = state.RecoveryEvidence.from_dict(ed)
    receipt_path = pathlib.Path(j.publish_receipt_path)
    target_path = pathlib.Path(j.target_path)
    receipt = state.read_publish_receipt(receipt_path)
    state.validate_publish_receipt_binding(receipt, j, target_path, e)
    receipt_match = receipt.content_sha256 == j.publish_receipt_sha256
    target_match = target_path.is_file() and sha(target_path) == j.target_sha256.upper()
    if j.phase == "S0.7" and j.publish_state == "PUBLISHED":
        intent_j = state.rebuild_intent_journal(j)
        evidence_binding_match = e.journal_sha256 == state.journal_binding_digest(intent_j)
    else:
        evidence_binding_match = "NOT_APPLICABLE"
    ledger = pathlib.Path(j.auth_ledger_path)
    ledger_lines = ledger.read_text(encoding="utf-8").splitlines() if ledger.is_file() else []
    return {
        "label": label,
        "journal_phase": j.phase,
        "journal_publish_state": j.publish_state,
        "journal_commit_status": j.commit_status,
        "evidence_publish_state": e.publish_state,
        "evidence_published": e.published,
        "op": j.op,
        "recovery_id": j.recovery_id,
        "publish_nonce": j.publish_nonce,
        "receipt_exists": receipt_path.is_file(),
        "receipt_match": receipt_match,
        "target_exists": target_path.is_file(),
        "target_match": target_match,
        "evidence_binding_match": evidence_binding_match,
        "op_identity_match": e.op == j.op == receipt.op,
        "recovery_id_match": e.recovery_id == j.recovery_id == receipt.recovery_id,
        "nonce_match": e.publish_nonce == j.publish_nonce == receipt.publish_nonce,
        "target_sha": split(sha(target_path)) if target_path.is_file() else split(""),
        "receipt_sha": split(sha(receipt_path)) if receipt_path.is_file() else split(""),
        "journal_sha": split(sha(SCENE / "journal.json")),
        "evidence_sha": split(sha(SCENE / "recovery.json")),
        "ledger_precheck_count": sum(1 for line in ledger_lines if line.startswith("precheck ")),
        "ledger_t08_count": sum(1 for line in ledger_lines if line.startswith("t08 ")),
        "ledger_lines": ledger_lines,
    }


def read_effects(path: pathlib.Path) -> dict:
    return load_json(path) if path.is_file() else {}


def effects_for(label: str) -> dict:
    p = EFFECTS / (label + ".json")
    data = read_effects(p)
    return {
        "mode": data.get("mode", ""),
        "exit_code": data.get("exit_code"),
        "commit_calls": data.get("commit_calls"),
        "commit_events": data.get("commit_events"),
        "target_sha256": split(str(data.get("target_sha256", ""))),
        "journal_sha256": split(str(data.get("journal_sha256", ""))),
        "evidence_sha256": split(str(data.get("evidence_sha256", ""))),
        "ledger_files": data.get("ledger_files", []),
        "receipt_files": data.get("receipt_files", []),
        "crash_point": data.get("crash_point", ""),
    }


rotate_effects = EFFECTS / "rotate.json"
crash = run([sys.executable, str(WORKER), "--mode", "rotate-crash", "--dir", str(SCENE), "--effects", str(rotate_effects)], "ROTATE_CRASH")
capture("crash")
crash_state = parse_scene("crash")

op = crash_state["op"]
resume1_effects = EFFECTS / "resume1.json"
resume1 = run([sys.executable, str(WORKER), "--mode", "resume", "--dir", str(SCENE), "--effects", str(resume1_effects), "--op", op], "RESUME_1")
capture("resume1")
resume1_state = parse_scene("resume1")

resume2_effects = EFFECTS / "resume2.json"
resume2 = run([sys.executable, str(WORKER), "--mode", "resume2", "--dir", str(SCENE), "--effects", str(resume2_effects), "--op", op], "RESUME_2")
capture("resume2")
resume2_state = parse_scene("resume2")

valid_crash_scene = all([
    crash["exit_code"] == 77,
    crash_state["journal_phase"] == "S0.7",
    crash_state["journal_publish_state"] == "PUBLISHED",
    crash_state["evidence_publish_state"] == "PUBLISH_INTENT",
    crash_state["evidence_published"] is False,
    crash_state["receipt_exists"] and crash_state["receipt_match"],
    crash_state["target_exists"] and crash_state["target_match"],
    crash_state["evidence_binding_match"],
    crash_state["op_identity_match"],
    crash_state["recovery_id_match"],
    crash_state["nonce_match"],
])
resume1_ok = resume1["exit_code"] == 0 and resume1_state["evidence_publish_state"] == "PUBLISHED" and resume1_state["evidence_published"] is True
no_duplicate = all([
    effects_for("rotate")["commit_calls"] == 1,
    effects_for("rotate")["commit_events"] == 1,
    effects_for("resume1")["commit_calls"] == 0,
    effects_for("resume1")["commit_events"] == 0,
    effects_for("resume2")["commit_calls"] == 0,
    effects_for("resume2")["commit_events"] == 0,
    resume1_state["target_sha"] == crash_state["target_sha"],
    resume2_state["target_sha"] == crash_state["target_sha"],
    resume1_state["receipt_sha"] == crash_state["receipt_sha"],
    resume2_state["receipt_sha"] == crash_state["receipt_sha"],
    resume1_state["ledger_precheck_count"] == crash_state["ledger_precheck_count"],
    resume2_state["ledger_precheck_count"] == crash_state["ledger_precheck_count"],
    resume1_state["ledger_t08_count"] == crash_state["ledger_t08_count"],
    resume2_state["ledger_t08_count"] == crash_state["ledger_t08_count"],
])
no_secret_leak = not any(r["secret_leak"] for r in (crash, resume1, resume2))

summary = {
    "stamp": STAMP,
    "scene_dir": str(SCENE),
    "crash_process": crash,
    "resume1_process": resume1,
    "resume2_process": resume2,
    "crash_state": crash_state,
    "resume1_state": resume1_state,
    "resume2_state": resume2_state,
    "effects": {
        "rotate": effects_for("rotate"),
        "resume1": effects_for("resume1"),
        "resume2": effects_for("resume2"),
    },
    "criteria": {
        "valid_crash_scene": valid_crash_scene,
        "resume1_converged": resume1_ok,
        "no_duplicate_side_effects": no_duplicate,
        "no_secret_leak": no_secret_leak,
    },
    "verdict": "PASS" if all([valid_crash_scene, resume1_ok, no_duplicate, no_secret_leak]) else "FAIL",
}
write_json(OUT / "CORE_PROBE_SUMMARY.json", summary)

print("STAMP", STAMP)
print("CRASH_EXIT", crash["exit_code"])
print("CRASH_SCENE", crash_state["journal_phase"], crash_state["journal_publish_state"], crash_state["evidence_publish_state"], crash_state["evidence_published"])
print("RECEIPT_TARGET_MATCH", crash_state["receipt_match"], crash_state["target_match"])
print("BINDING_MATCH", crash_state["evidence_binding_match"])
print("RESUME1_EXIT", resume1["exit_code"])
print("RESUME1_EVIDENCE", resume1_state["evidence_publish_state"], resume1_state["evidence_published"])
print("RESUME2_EXIT", resume2["exit_code"])
print("RESUME2_EVIDENCE", resume2_state["evidence_publish_state"], resume2_state["evidence_published"])
print("COMMIT_CALLS", summary["effects"]["rotate"]["commit_calls"], summary["effects"]["resume1"]["commit_calls"], summary["effects"]["resume2"]["commit_calls"])
print("PRECHECK_COUNTS", crash_state["ledger_precheck_count"], resume1_state["ledger_precheck_count"], resume2_state["ledger_precheck_count"])
print("T08_COUNTS", crash_state["ledger_t08_count"], resume1_state["ledger_t08_count"], resume2_state["ledger_t08_count"])
print("SECRET_LEAK", no_secret_leak)
print("VERDICT", summary["verdict"])
