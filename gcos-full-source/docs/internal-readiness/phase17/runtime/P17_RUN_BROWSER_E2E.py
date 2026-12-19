#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Phase 17 P17-C runner: isolated Redis rate-limit reset between browser
scenarios, then aggregate real Edge evidence. No secrets are logged."""
from __future__ import annotations

import json
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
SCENARIOS = ["buyer", "merchant", "platform"]


def clear_rate_limits() -> int:
    keys = subprocess.run(
        ["docker", "exec", "gcos-rt-redis", "redis-cli", "-p", "6379", "--scan", "--pattern", "rl:*"],
        capture_output=True, text=True, timeout=30,
    ).stdout.split()
    for key in keys:
        subprocess.run(
            ["docker", "exec", "gcos-rt-redis", "redis-cli", "-p", "6379", "DEL", key],
            capture_output=True, timeout=10,
        )
    return len(keys)


def main() -> None:
    agg = {"scenarios": [], "rate_limit_buckets_cleared": 0, "console_errors": []}
    for i, scenario in enumerate(SCENARIOS):
        agg["rate_limit_buckets_cleared"] += clear_rate_limits()
        env = {"P17_SCENARIO": scenario, "GCOS_P17_EDGE_PORT": str(9240 + i)}
        proc = subprocess.run(
            ["node", str(HERE / "P17_BROWSER_E2E.mjs")], cwd=ROOT,
            env={**__import__("os").environ, **env},
            capture_output=True, text=True, timeout=300,
        )
        evidence = HERE.parent / "evidence" / f"P17_BROWSER_{scenario}.evidence.json"
        if not evidence.exists():
            print(f"{scenario}: NO_EVIDENCE rc={proc.returncode} err={proc.stderr[-400:]}")
            agg["scenarios"].append({"scenario": scenario, "status": "NO_EVIDENCE"})
            continue
        data = json.loads(evidence.read_text(encoding="utf-8"))
        agg["scenarios"].append({
            "scenario": scenario,
            "status": data["status"],
            "checks": len(data["checks"]),
            "failed": [c["name"] for c in data["checks"] if c["result"] != "PASS"],
            "node_exit": proc.returncode,
        })
        agg["console_errors"].extend(f"{scenario}: {e}" for e in data["console_errors"])
        print(json.dumps(agg["scenarios"][-1], ensure_ascii=False))
    statuses = {s.get("status") for s in agg["scenarios"]}
    agg["status"] = (
        "FAIL" if "FAIL" in statuses or "NO_EVIDENCE" in statuses or agg["console_errors"]
        else "PASS_WITH_GAPS" if "PASS_WITH_GAPS" in statuses
        else "PASS"
    )
    out = HERE.parent / "evidence" / "P17_BROWSER_E2E_SUMMARY.json"
    out.write_text(json.dumps(agg, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"status": agg["status"], "summary": str(out.relative_to(ROOT))}, ensure_ascii=False))
    if agg["status"] == "FAIL":
        raise SystemExit(1)


if __name__ == "__main__":
    main()
