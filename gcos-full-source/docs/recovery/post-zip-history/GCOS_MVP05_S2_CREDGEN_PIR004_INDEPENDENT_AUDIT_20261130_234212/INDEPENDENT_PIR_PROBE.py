"""PIR004 independent audit - dynamic crash-scenario probes (observation mode).

Constructs crash scenes directly from production primitives and drives the real
cmd_resume through credgen.main with Fake Adapter. Records observed behaviour;
does not import repair-report fixtures. No PostgreSQL, no real credential, no
real authentication.
"""
from __future__ import annotations

import hashlib
import pathlib
import sys
import tempfile
from dataclasses import replace

ROOT = pathlib.Path(__file__).resolve().parents[4]
sys.path.insert(0, str(ROOT / "scripts" / "credgen"))
sys.path.insert(0, str(ROOT / "tests" / "credgen"))

import credgen  # noqa: E402
from state import (  # noqa: E402
    AuthLedger,
    build_journal,
    journal_binding_digest,
    json_dumps,
    make_publish_receipt,
    make_recovery_evidence,
    publish_intent_digest,
    publish_receipt_path,
    read_recovery_evidence,
)
from test_fencing import (  # noqa: E402
    BASE_OP, NONCE_A, NONCE_B, ledger_for, ledger_lines,
    make_argv, make_paths, new_adapter, run_main,
)
from fake_adapter import SYNTHETIC_CREDENTIAL  # noqa: E402

OP = "3" * 32
RID = "e" * 32
NONCE = "f" * 32
TARGET_SHA = hashlib.sha256(SYNTHETIC_CREDENTIAL.encode("utf-8")).hexdigest()


def target_of(paths):
    return paths["target"] / ("src5_" + OP + ".cred")


def receipt_of(paths):
    return publish_receipt_path(paths["target"], OP)


def build_scene(root, *, journal_state, evidence_state, target_exists, receipt_exists,
                with_evidence=True, evidence_uses_current_journal=True):
    paths = make_paths(root)
    paths["tmp"].mkdir(parents=True, exist_ok=True)
    paths["target"].mkdir(parents=True, exist_ok=True)
    (paths["tmp"] / ("gcos_credgen_" + OP + ".tmp")).write_text(
        SYNTHETIC_CREDENTIAL, encoding="utf-8"
    )
    target = target_of(paths)
    if target_exists:
        target.write_text(SYNTHETIC_CREDENTIAL, encoding="utf-8")

    ledger = AuthLedger(ledger_for(paths, OP), OP)
    ledger.record_precheck_once(NONCE_A)
    journal = build_journal(
        OP, 10, BASE_OP,
        "S0.7" if journal_state == "PUBLISHED" else ("S0.5" if journal_state == "NONE" else "S0.6"),
        "gcos_credgen_" + OP + ".tmp", credgen.GCOS_LOCK_DB, 1234,
        commit_status="COMMITTED",
        auth_ledger_path=str(ledger_for(paths, OP)),
        auth_ledger_sha256=ledger.digest(),
        auth_precheck_nonce=NONCE_A, auth_t08_nonce=NONCE_B,
        recovery_id=RID, target_path=str(target), target_name=target.name,
        target_sha256=TARGET_SHA, publish_nonce=NONCE,
        publish_state=journal_state,
    )
    intent = publish_intent_digest(journal)
    journal = replace(journal, publish_intent_sha256=intent)
    receipt = make_publish_receipt(OP, target, TARGET_SHA, NONCE, intent, RID)
    if receipt_exists:
        receipt_of(paths).write_text(json_dumps(receipt.to_dict()) + "\n", encoding="utf-8")
    if journal_state == "PUBLISHED":
        journal = replace(journal, publish_receipt_path=str(receipt_of(paths)),
                          publish_receipt_sha256=receipt.content_sha256)

    if with_evidence:
        if evidence_uses_current_journal:
            bound_digest = journal_binding_digest(journal)
        else:
            stale = replace(journal, phase="S0.6", publish_state="PUBLISH_INTENT",
                            publish_receipt_path="", publish_receipt_sha256="")
            bound_digest = journal_binding_digest(stale)
        ev = make_recovery_evidence(
            OP, "", "00000", evidence_state == "PUBLISHED",
            str(target),  # real prepare_publish_intent always binds target path
            bound_digest, RID, "independent audit probe",
            publish_state=evidence_state, target_sha256=TARGET_SHA,
            publish_nonce=NONCE,
            publish_receipt_path=journal.publish_receipt_path if evidence_state == "PUBLISHED" else "",
            publish_receipt_sha256=journal.publish_receipt_sha256 if evidence_state == "PUBLISHED" else "",
            publish_intent_sha256=intent,
        )
        paths["recovery"].write_text(json_dumps(ev.to_dict()) + "\n", encoding="utf-8")
    credgen.write_journal(paths["journal"], journal)
    adapter = new_adapter()
    adapter.db_state = {"op_db": OP, "generation": 11, "role_oid": 1234}
    return paths, adapter


def observe(name, **scene):
    with tempfile.TemporaryDirectory(prefix="pir_audit_") as td:
        paths, adapter = build_scene(pathlib.Path(td), **scene)
        led_before = len(ledger_lines(paths, OP))
        code, out, err = run_main(make_argv(paths, "resume", op=OP), adapter=adapter)
        led_after = len(ledger_lines(paths, OP))
        j = credgen.read_journal(paths["journal"])
        ev = read_recovery_evidence(paths["recovery"]) if paths["recovery"].is_file() else None
        target = target_of(paths)
        detail = (
            f"exit={code} phase={j.phase} pstate={j.publish_state} "
            f"ev_state={ev.publish_state if ev else 'NONE'} "
            f"commit_calls={len(adapter.commit_calls)} "
            f"ledger {led_before}->{led_after} "
            f"target_exists={target.is_file()} "
            f"receipt_exists={receipt_of(paths).is_file()} "
            f"err={err.strip()[:50]!r}"
        )
        print(f"{name}|{detail}")
        return {"name": name, "exit": code, "phase": j.phase, "pstate": j.publish_state,
                "ev_state": ev.publish_state if ev else "NONE",
                "commit_calls": len(adapter.commit_calls), "detail": detail}


def main():
    results = []
    results.append(observe("C1_intent_before_publish",
                           journal_state="PUBLISH_INTENT", evidence_state="PUBLISH_INTENT",
                           target_exists=False, receipt_exists=False))
    results.append(observe("C2_published_before_receipt",
                           journal_state="PUBLISH_INTENT", evidence_state="PUBLISH_INTENT",
                           target_exists=True, receipt_exists=False))
    results.append(observe("C3_receipt_before_journal",
                           journal_state="PUBLISH_INTENT", evidence_state="PUBLISH_INTENT",
                           target_exists=True, receipt_exists=True))
    results.append(observe("C4_journal_before_evidence_stale",
                           journal_state="PUBLISHED", evidence_state="PUBLISH_INTENT",
                           target_exists=True, receipt_exists=True,
                           with_evidence=True, evidence_uses_current_journal=False))
    results.append(observe("C4b_journal_before_evidence_synced",
                           journal_state="PUBLISHED", evidence_state="PUBLISHED",
                           target_exists=True, receipt_exists=True,
                           with_evidence=True, evidence_uses_current_journal=True))
    results.append(observe("C5_legacy_p4_fail_closed",
                           journal_state="NONE", evidence_state="NONE",
                           target_exists=True, receipt_exists=False, with_evidence=False))
    print("=" * 70)
    print(f"TOTAL={len(results)} RECOVERED={sum(1 for r in results if r['exit'] == 0)} "
          f"FAILED={sum(1 for r in results if r['exit'] != 0)}")


if __name__ == "__main__":
    main()
