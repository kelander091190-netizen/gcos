#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Phase 13 isolated PG16 runtime smoke: public catalog + new q/category filter."""
from __future__ import annotations

import json
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import quote

HERE = Path(__file__).resolve().parent
OUT = HERE / "P13_RUNTIME_SMOKE.evidence.json"
BASE = "http://127.0.0.1:3102/api/v1"


def get(path: str):
    with urllib.request.urlopen(BASE + path, timeout=15) as res:
        return res.status, json.loads(res.read().decode("utf-8"))


def get_status(path: str):
    """Return the HTTP status even when the endpoint correctly denies access."""
    try:
        return get(path)[0]
    except urllib.error.HTTPError as error:
        return error.code


checks = {}
status, body = get("/health/live")
checks["health_live"] = {"status": status, "ok": body.get("ok")}
status, body = get("/health/ready")
checks["health_ready"] = {"status": status, "ok": body.get("ok")}

status, body = get("/public/stores/phase3-runtime-store")
checks["public_store"] = {"status": status, "ok": body.get("ok"), "slug": body.get("data", {}).get("slug")}

status, body = get("/public/stores/phase3-runtime-store/products")
all_products = body.get("data", [])
checks["public_products_all"] = {"status": status, "ok": body.get("ok"), "count": len(all_products)}

status, body = get("/public/stores/phase3-runtime-store/products?category=" + quote("phase3-restricted"))
restricted = body.get("data", [])
checks["public_products_category"] = {
    "status": status,
    "ok": body.get("ok"),
    "count": len(restricted),
    "categories": sorted({p.get("category") for p in restricted}),
}

status, body = get("/public/stores/phase3-runtime-store/products?q=" + quote("restricted"))
searched = body.get("data", [])
checks["public_products_query"] = {
    "status": status,
    "ok": body.get("ok"),
    "count": len(searched),
    "names": [p.get("name") for p in searched],
}

for key, route in {
    "phase13_settlement_center_unauthenticated": "/merchant/settlement/center",
    "phase13_merchant_report_unauthenticated": "/merchant/reports/overview",
    "phase13_platform_report_unauthenticated": "/platform/reports/overview",
    "phase13_platform_governance_unauthenticated": "/platform/ops/governance",
}.items():
    checks[key] = {"status": get_status(route)}

expected = {
    "health_live": {"status": 200, "ok": True},
    "health_ready": {"status": 200, "ok": True},
    "public_store": {"status": 200, "ok": True, "slug": "phase3-runtime-store"},
    "public_products_all": {"status": 200, "ok": True, "count_min": 2},
    "public_products_category": {"status": 200, "ok": True, "count_min": 1, "categories": ["phase3-restricted"]},
    "public_products_query": {"status": 200, "ok": True, "count_min": 1},
    "phase13_settlement_center_unauthenticated": {"status": 401},
    "phase13_merchant_report_unauthenticated": {"status": 401},
    "phase13_platform_report_unauthenticated": {"status": 401},
    "phase13_platform_governance_unauthenticated": {"status": 401},
}
failed = {}
for key, exp in expected.items():
    actual = checks[key]
    bad = []
    if exp.get("status") != actual.get("status"):
        bad.append("status")
    if exp.get("ok") != actual.get("ok"):
        bad.append("ok")
    if "slug" in exp and exp["slug"] != actual.get("slug"):
        bad.append("slug")
    if "count_min" in exp and actual.get("count", 0) < exp["count_min"]:
        bad.append("count")
    if "categories" in exp and exp["categories"] != actual.get("categories"):
        bad.append("categories")
    if bad:
        failed[key] = bad

summary = {
    "result": "PASS" if not failed else "FAIL",
    "database": "gcos_phase8_e2e_pg16_rt_001",
    "api_prefix": "/api/v1",
    "mode": "isolated PG16 + OPS_PERSISTENCE_MODE=postgres + lifecycle=postgres",
    "checks": checks,
    "failed": failed,
    "note": "No real Provider, real funds, production DB or production credentials used.",
}
OUT.write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(json.dumps({"result": summary["result"], "failed": failed, "evidence": str(OUT)}, ensure_ascii=False))
if failed:
    raise SystemExit(1)
