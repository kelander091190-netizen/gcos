#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Phase 15 P0-A: API-level auth/RBAC sanity check before browser E2E.

Uses fictional isolated accounts. Prints only status codes and booleans; never
prints passwords, tokens, cookie values or connection strings.
"""
from __future__ import annotations

import http.cookiejar
import json
import urllib.error
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
BASE = "http://127.0.0.1:3102/api/v1"
CREDS = json.loads((HERE / "P15_TEST_CREDENTIALS.local.json").read_text(encoding="utf-8"))["accounts"]


class Client:
    def __init__(self):
        self.jar = http.cookiejar.CookieJar()
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar))

    def req(self, method: str, path: str, body: dict | None = None):
        data = json.dumps(body).encode("utf-8") if body is not None else None
        r = urllib.request.Request(BASE + path, data=data, method=method,
                                   headers={"Content-Type": "application/json"})
        try:
            with self.opener.open(r, timeout=20) as res:
                raw = res.read().decode("utf-8")
                return res.status, (json.loads(raw) if raw else {})
        except urllib.error.HTTPError as e:
            raw = e.read().decode("utf-8")
            try:
                return e.code, json.loads(raw)
            except json.JSONDecodeError:
                return e.code, {}

    def login(self, alias: str, platform: bool = False):
        a = CREDS[alias]
        return self.req("POST", "/platform/auth/login" if platform else "/auth/login",
                        {"email": a["email"], "password": a["password"]})


results = []
for alias, platform in [("owner", False), ("staff", False), ("finance", False),
                        ("tenant_b", False), ("platform", True), ("platform_viewer", True)]:
    c = Client()
    status, body = c.login(alias, platform)
    results.append({"alias": alias, "scope": "platform" if platform else "merchant",
                    "login_status": status, "ok": bool(body.get("ok")),
                    "role": (body.get("data") or {}).get("role")})
    if platform:
        s, me = c.req("GET", "/platform/auth/me")
        results[-1]["me_status"] = s
    else:
        s, me = c.req("GET", "/auth/me")
        results[-1]["me_status"] = s
        results[-1]["tenant_match"] = ((me.get("data") or {}).get("tenant_id") == CREDS[alias]["tenant_id"])

print(json.dumps(results, ensure_ascii=False, indent=2))
