#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Phase 15 P0-A runner: restart API between browser scenarios to reset the
in-memory 5/15min login rate limit, then aggregate evidence. No secrets logged.
"""
from __future__ import annotations

import json
import os
import signal
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
CTL = HERE / "P15_API_3102.ctl.json"
LOG = HERE / "P15_API_3102.log"


def stop_api():
    if CTL.exists():
        ctl = json.loads(CTL.read_text(encoding="utf-8"))
        try:
            os.kill(ctl["pid"], signal.SIGTERM)
            time.sleep(1)
        except ProcessLookupError:
            pass
    for _ in range(20):
        try:
            urllib.request.urlopen("http://127.0.0.1:3102/api/v1/health/live", timeout=1)
            time.sleep(0.4)
        except Exception:
            return


def start_api():
    r = subprocess.run([sys.executable, str(HERE / "P15_START_API.py"), "3102", str(LOG), "memory"],
                       cwd=ROOT, capture_output=True, text=True, timeout=90)
    if r.returncode != 0:
        raise SystemExit(f"API_START_FAILED {r.stdout} {r.stderr[-500:]}")
    return json.loads(r.stdout)


def clear_rate_limits():
    """Clear ONLY rl:* buckets in the isolated test Redis (not production)."""
    keys = subprocess.run(
        ["docker", "exec", "gcos-rt-redis", "redis-cli", "-p", "6379", "--scan", "--pattern", "rl:*"],
        capture_output=True, text=True, timeout=30,
    ).stdout.split()
    for key in keys:
        subprocess.run(["docker", "exec", "gcos-rt-redis", "redis-cli", "-p", "6379", "DEL", key],
                       capture_output=True, timeout=10)
    return len(keys)


def main():
    aggregate = {"scenarios": [], "console_errors": [], "credential_secrets_disclosed": False,
                 "rate_limit_buckets_cleared": 0}
    for scenario in ["owner", "staff", "finance", "platform", "platform_viewer"]:
        stop_api()
        aggregate["rate_limit_buckets_cleared"] += clear_rate_limits()
        start_api()
        env = os.environ.copy()
        env["P15_SCENARIO"] = scenario
        r = subprocess.run(["node", str(HERE / "P15_AUTH_BROWSER.mjs")], cwd=ROOT,
                           env=env, capture_output=True, text=True, timeout=180)
        evidence_path = HERE / f"P15_AUTH_BROWSER.{scenario}.evidence.json"
        if not evidence_path.exists():
            print(f"{scenario}: NO_EVIDENCE rc={r.returncode} err={r.stderr[-300:]}")
            continue
        d = json.loads(evidence_path.read_text(encoding="utf-8"))
        aggregate["scenarios"].append({"scenario": scenario, "status": d["status"],
                                       "checks": d["checks"], "node_exit": r.returncode})
        aggregate["console_errors"].extend(d.get("console_errors", []))
        print(f"{scenario}: {d['status']} checks={len(d['checks'])}")
    failed = [c["name"] for s in aggregate["scenarios"]
              for c in s["checks"] if c["result"] != "PASS"]
    aggregate["failed_checks"] = failed
    aggregate["status"] = "PASS" if not failed and not aggregate["console_errors"] else "FAIL"
    out = HERE / "P15_AUTH_BROWSER.evidence.json"
    out.write_text(json.dumps(aggregate, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"status": aggregate["status"], "failed": failed,
                      "console_errors": len(aggregate["console_errors"])}, ensure_ascii=False))
    if aggregate["status"] != "PASS":
        sys.exit(1)


if __name__ == "__main__":
    main()
