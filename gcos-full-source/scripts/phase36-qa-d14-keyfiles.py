#!/usr/bin/env python3
"""QA-lead INDEPENDENT D14 key-file spot hashes (3.6). Read-only, E vs CURRENT."""
import hashlib, os, sys

E = "E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127"
C = "I:/GCOS/CURRENT"

# (rel_path, team-lead-declared E sha256 prefix or full; None = no declared value)
FILES = [
    ("apps/web/src/app/dashboard/page.tsx", "9b5a3a45ab15f45cbba93c87df00bbe1a6d3806ff77370ac3614ea34f87e6f71"),
    ("apps/web/src/app/dashboard/reports/page.tsx", "7b70868db37f7f7d6e50ac805fa38a909dec919bfb71a258e861df491450c75d"),
    ("apps/web/tsconfig.json", "5ab8640a"),
    ("infrastructure/db/0054_phase36_webhook_audit.sql", "9c867174"),
    ("infrastructure/db/0055_phase36_account_lifecycle_dual_guc.sql", "ba9d1c3d"),
    # frozen three — QA also independently checks against baseline
    ("apps/api/src/auth/session.guard.ts", "ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de"),
    ("apps/api/src/platform/platform.guard.ts", "1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81"),
    ("packages/contracts/src/payment-state-machine.ts", "b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9"),
]


def sha(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for c in iter(lambda: f.read(1 << 20), b""):
            h.update(c)
    return h.hexdigest()


def main():
    print("# rel_path\tE_SHA256\tCURRENT_SHA256\tE_vs_CURRENT\tdeclared_prefix_match")
    fails = []
    for rel, declared in FILES:
        sf, cf = os.path.join(E, rel.replace("/", os.sep)), os.path.join(C, rel.replace("/", os.sep))
        if not os.path.isfile(sf) or not os.path.isfile(cf):
            print(f"{rel}\tMISSING_E_or_C\t-\tFAIL\tFAIL")
            fails.append(f"MISSING {rel}"); continue
        hs, hc = sha(sf), sha(cf)
        match = "MATCH" if hs == hc else "MISMATCH"
        declared_ok = hs.startswith(declared) and hc.startswith(declared)
        print(f"{rel}\t{hs}\t{hc}\t{match}\t{'PASS' if declared_ok else 'FAIL'}")
        if match != "MATCH" or not declared_ok:
            fails.append(f"{rel}: E={hs} C={hc} declared={declared}")
    print("QA_KEYFILES_VERDICT:", "PASS" if not fails else "FAIL")
    for f in fails:
        print("  FAIL:", f)
    sys.exit(0 if not fails else 1)


if __name__ == "__main__":
    main()
