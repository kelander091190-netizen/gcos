#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Phase 15 P0-B: seed FOUR published W3 template sites via the real API.

Uses fictional isolated test accounts only. Idempotent: if a site slug already
exists it is reused (never duplicated). No real merchant/product identity data.
"""
from __future__ import annotations

import hashlib
import http.cookiejar
import json
import secrets
import subprocess
import urllib.error
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
BASE = "http://127.0.0.1:3102/api/v1"
CRED_FILE = HERE / "P15_TEST_CREDENTIALS.local.json"
OUT = HERE / "P15_W3_SEED.evidence.json"
ENV_FILE = Path("<USER_HOME>/.gcos_pg16_env/db.env")
CONTAINER = "gcos-mvp05-s2-pg16-test"
DB = "gcos_phase8_e2e_pg16_rt_001"
ADMIN = "gcos_test_admin"

env: dict[str, str] = {}
for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
    if "=" in line and not line.strip().startswith("#"):
        k, v = line.split("=", 1)
        env[k.strip()] = v.strip()


def psql(sql: str) -> str:
    r = subprocess.run(
        ["docker", "exec", "-i", "-e", f"PGPASSWORD={env['POSTGRES_PASSWORD']}", CONTAINER,
         "psql", "-v", "ON_ERROR_STOP=1", "-U", ADMIN, "-d", DB, "-X", "-q", "-tA"],
        input=sql, text=True, capture_output=True, timeout=120,
    )
    if r.returncode != 0:
        raise SystemExit(f"PSQL_FAILED rc={r.returncode} err={r.stderr[-1000:]}")
    return r.stdout.strip()


def lit(s: str) -> str:
    return "'" + s.replace("'", "''") + "'"


ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"


def ulid() -> str:
    return "01" + "".join(secrets.choice(ALPHABET) for _ in range(24))


CREDS = json.loads(CRED_FILE.read_text(encoding="utf-8"))


class Client:
    def __init__(self):
        self.jar = http.cookiejar.CookieJar()
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar))

    def req(self, method: str, path: str, body: dict | None = None):
        data = json.dumps(body).encode("utf-8") if body is not None else None
        r = urllib.request.Request(BASE + path, data=data, method=method,
                                   headers={"Content-Type": "application/json"})
        try:
            with self.opener.open(r, timeout=30) as res:
                raw = res.read().decode("utf-8")
                return res.status, (json.loads(raw) if raw else {})
        except urllib.error.HTTPError as e:
            raw = e.read().decode("utf-8")
            try:
                return e.code, json.loads(raw)
            except json.JSONDecodeError:
                return e.code, {}

    def login(self, email: str, password: str):
        return self.req("POST", "/auth/login", {"email": email, "password": password})


def ensure_template_tenant(alias: str, slug: str):
    """Create a dedicated fictional tenant if absent; return (email, password)."""
    email = f"p15-{slug}@example.test"
    key = f"tpl_{alias}"
    accounts = CREDS["accounts"]
    if key not in accounts:
        accounts[key] = {"password": secrets.token_urlsafe(18)}
        uid = ulid()
        salt = secrets.token_bytes(16)
        derived = hashlib.scrypt(accounts[key]["password"].encode(), salt=salt,
                                 n=16384, r=8, p=1, dklen=64)
        psql(f"INSERT INTO app_user (id,email,password_hash,failed_login_attempts,created_at) "
             f"VALUES ({lit(uid)},{lit(email)},{lit('scrypt$'+salt.hex()+'$'+derived.hex())},0,now());")
        tid = ulid()
        psql(f"INSERT INTO tenant (id,owner_user_id,name,status,created_at) "
             f"VALUES ({lit(tid)},{lit(uid)},{lit('P15 虚构 ' + alias)},'active',now());")
        psql(f"INSERT INTO membership (tenant_id,user_id,role,created_at) "
             f"VALUES ({lit(tid)},{lit(uid)},'MERCHANT_OWNER'::membership_role,now());")
        psql(f"INSERT INTO merchant_profile (tenant_id,display_name,contact_email,created_at,updated_at) "
             f"VALUES ({lit(tid)},{lit('P15 虚构 ' + alias)},{lit(email)},now(),now());")
        accounts[key].update({"email": email, "user_id": uid, "tenant_id": tid,
                              "created": True, "merchant_role": "MERCHANT_OWNER"})
        CRED_FILE.write_text(json.dumps(CREDS, ensure_ascii=False, indent=2), encoding="utf-8")
    return accounts[key]["email"], accounts[key]["password"]


def blocks_for(kind: str) -> list[dict]:
    common_head = {"type": "header", "v": 1, "props": {"title": "P15 虚构品牌", "layout": "simple"}}
    common_foot = {"type": "footer", "v": 1, "props": {"text": "© 2026 P15 虚构测试站点", "align": "center"}}
    if kind == "portfolio":
        return [common_head,
                {"type": "hero", "v": 1, "props": {"title": "创作者作品集", "subtitle": "虚构示例：精选作品与委托服务", "layout": "centered", "label": "查看作品", "href": "/works"}},
                {"type": "section", "v": 1, "props": {"title": "作品", "layout": "grid", "spacing": "32px"}, "children": [
                    {"type": "text", "v": 1, "props": {"text": "虚构作品展示区：视觉基线测试用。", "align": "left"}},
                ]},
                common_foot]
    if kind == "digital_store":
        return [common_head,
                {"type": "hero", "v": 1, "props": {"title": "数字商品商店", "subtitle": "虚构示例：模板与资源下载", "layout": "centered", "label": "浏览商品", "href": "/products"}},
                {"type": "section", "v": 1, "props": {"title": "商品", "layout": "grid", "spacing": "32px"}, "children": [
                    {"type": "text", "v": 1, "props": {"text": "虚构商品展示区：视觉基线测试用。", "align": "left"}},
                ]},
                common_foot]
    if kind == "service_studio":
        return [common_head,
                {"type": "hero", "v": 1, "props": {"title": "数字服务工作室", "subtitle": "虚构示例：咨询、设计与开发服务", "layout": "split", "label": "了解服务", "href": "/services"}},
                {"type": "section", "v": 1, "props": {"title": "服务", "layout": "grid", "spacing": "32px"}, "children": [
                    {"type": "text", "v": 1, "props": {"text": "虚构服务展示区：视觉基线测试用。", "align": "left"}},
                ]},
                common_foot]
    return [common_head,
            {"type": "hero", "v": 1, "props": {"title": "品牌落地页", "subtitle": "虚构示例：品牌介绍与行动号召", "layout": "centered", "label": "立即联系", "href": "/contact"}},
            {"type": "section", "v": 1, "props": {"title": "关于", "layout": "stack", "spacing": "32px"}, "children": [
                {"type": "text", "v": 1, "props": {"text": "这是一个虚构的 P15 品牌落地页，仅用于内部视觉验收。"}},
                {"type": "call_to_action", "v": 1, "props": {"title": "开始合作", "label": "联系我们", "href": "/contact"}},
            ]},
            common_foot]


TEMPLATES = [
    ("portfolio", "p15-portfolio", "P15 作品集模板"),
    ("digital_store", "p15-digital-store", "P15 数字商品商店模板"),
    ("service_studio", "p15-service-studio", "P15 数字服务工作室模板"),
    ("brand_landing", "p15-brand-landing", "P15 品牌落地页模板"),
]


def main():
    results = []
    for kind, slug, name in TEMPLATES:
        email, password = ensure_template_tenant(kind, slug)
        c = Client()
        st, b = c.login(email, password)
        if st not in (200, 201):
            results.append({"template": kind, "slug": slug, "error": "login_failed", "status": st})
            continue
        # Website creation requires an active store (ORDER_STORE_NOT_FOUND).
        st, store = c.req("GET", "/store")
        if st != 200:
            results.append({"template": kind, "slug": slug, "error": "get_store", "status": st})
            continue
        if not store.get("data"):
            st, store = c.req("POST", "/store", {"name": name + " 店铺", "slug": slug + "-store",
                                                 "description": "P15 虚构测试店铺", "isPublic": True})
            if st not in (200, 201):
                results.append({"template": kind, "slug": slug, "error": "store_create",
                                "status": st, "body": str(store)[:200]})
                continue
        st, site = c.req("GET", "/website")
        if st != 200:
            results.append({"template": kind, "slug": slug, "error": "get_website", "status": st})
            continue
        if not site.get("data"):
            st, site = c.req("POST", "/website", {"name": name, "slug": slug,
                                                  "pageSlug": "home", "pageTitle": name})
            if st not in (200, 201):
                results.append({"template": kind, "slug": slug, "error": "create", "status": st,
                                "body": str(b)[:200]})
                continue
        site_id = site["data"]["id"]
        st, pages = c.req("GET", f"/website/{site_id}/pages")
        if st != 200 or not pages.get("data"):
            results.append({"template": kind, "slug": slug, "error": "pages", "status": st})
            continue
        page_id = pages["data"][0]["id"]
        blocks = blocks_for(kind)
        st, draft = c.req("PATCH", f"/website/pages/{page_id}/draft", {
            "blocks": blocks,
            "themeTokens": {"brand": "#8b6cff", "bg": "#ffffff", "fg": "#171821",
                            "muted": "#5e6272", "radius": "10px", "font": "system",
                            "accent": "#5b8cff"},
        })
        if st not in (200, 201):
            results.append({"template": kind, "slug": slug, "error": "draft", "status": st,
                            "body": str(draft)[:250]})
            continue
        st, pub = c.req("POST", f"/website/{site_id}/publish", {"note": "P15 fictional seed"})
        results.append({"template": kind, "slug": slug, "site_id": site_id, "page_id": page_id,
                        "blocks": len(blocks), "draft_status": st,
                        "publish_status": st, "publish_ok": bool(pub.get("ok")),
                        "public_path": f"/w/{slug}",
                        "seed_sha256": hashlib.sha256(json.dumps(blocks, ensure_ascii=False,
                                                                 sort_keys=True).encode()).hexdigest()})
    out = {"generated_at": __import__("datetime").datetime.now(__import__("datetime").timezone.utc).isoformat(),
           "dataset": "fictional P15 isolated seed", "templates": results,
           "secrets_printed": False,
           "status": "PASS" if len(results) == 4 and all(r.get("publish_ok") for r in results) else "FAIL"}
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"status": out["status"], "templates": len(results),
                      "failed": [r["template"] for r in results if not r.get("publish_ok")]},
                     ensure_ascii=False))


if __name__ == "__main__":
    main()
