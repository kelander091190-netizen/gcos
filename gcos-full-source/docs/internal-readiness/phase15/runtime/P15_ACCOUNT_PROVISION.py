#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Phase 15 P0-A: provision FICTIONAL isolated test accounts in the isolated PG16 DB only.

Internal-only. No real identity data, no real money, no production access.
Credentials are generated locally, stored only in a runtime-local JSON with
restricted permissions, and never printed / included in reports.
Idempotent: existing accounts are reused, never duplicated.

NOTE: the frozen RBAC enum exposes MERCHANT_OWNER / MERCHANT_STAFF /
MERCHANT_FINANCE and PLATFORM_OWNER / ADMIN / SUPPORT / VIEWER. The task-book
labels "SUPPORT/VIEWER" are mapped to the closest EXISTING merchant roles
(MERCHANT_STAFF / MERCHANT_FINANCE); no new role or permission is created.
"""
from __future__ import annotations

import hashlib
import json
import os
import secrets
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
ENV_FILE = Path("<USER_HOME>/.gcos_pg16_env/db.env")
CRED_FILE = HERE / "P15_TEST_CREDENTIALS.local.json"
CONTAINER = "gcos-mvp05-s2-pg16-test"
DB = "gcos_phase8_e2e_pg16_rt_001"
ADMIN = "gcos_test_admin"

env: dict[str, str] = {}
for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
    if "=" in line and not line.strip().startswith("#"):
        k, v = line.split("=", 1)
        env[k.strip()] = v.strip()
BASE = ["docker", "exec", "-i", "-e", f"PGPASSWORD={env['POSTGRES_PASSWORD']}", CONTAINER]


def psql(sql: str) -> str:
    r = subprocess.run(
        BASE + ["psql", "-v", "ON_ERROR_STOP=1", "-U", ADMIN, "-d", DB, "-X", "-q", "-tA"],
        input=sql, text=True, capture_output=True, timeout=120,
    )
    if r.returncode != 0:
        raise SystemExit(f"PSQL_FAILED rc={r.returncode} err={r.stderr[-1200:]}")
    return r.stdout.strip()


def lit(s: str) -> str:
    return "'" + s.replace("'", "''") + "'"


ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"


def ulid() -> str:
    return "01" + "".join(secrets.choice(ALPHABET) for _ in range(24))


def scrypt_hash(password: str) -> str:
    salt = secrets.token_bytes(16)
    derived = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=16384, r=8, p=1, dklen=64)
    return f"scrypt${salt.hex()}${derived.hex()}"


def ensure_user(email: str, password: str, display: str) -> tuple[str, bool]:
    email = email.lower().strip()
    existing = psql(f"SELECT id FROM app_user WHERE email={lit(email)};")
    if existing:
        return existing.splitlines()[0].strip(), False
    uid = ulid()
    psql(
        f"INSERT INTO app_user (id,email,password_hash,failed_login_attempts,created_at) "
        f"VALUES ({lit(uid)},{lit(email)},{lit(scrypt_hash(password))},0,now());"
    )
    return uid, True


def ensure_tenant(uid: str, display: str, email: str) -> str:
    tid = psql(
        f"SELECT id FROM tenant WHERE owner_user_id={lit(uid)} AND deleted_at IS NULL ORDER BY created_at LIMIT 1;"
    )
    if tid:
        return tid.splitlines()[0].strip()
    tid = ulid()
    psql(
        f"INSERT INTO tenant (id,owner_user_id,name,status,created_at) "
        f"VALUES ({lit(tid)},{lit(uid)},{lit(display)},'active',now());"
    )
    psql(
        f"INSERT INTO merchant_profile (tenant_id,display_name,contact_email,created_at,updated_at) "
        f"VALUES ({lit(tid)},{lit(display)},{lit(email)},now(),now());"
    )
    return tid


def ensure_membership(tid: str, uid: str, role: str) -> None:
    cnt = psql(f"SELECT count(*) FROM membership WHERE tenant_id={lit(tid)} AND user_id={lit(uid)};")
    if cnt == "0":
        psql(
            f"INSERT INTO membership (tenant_id,user_id,role,created_at) "
            f"VALUES ({lit(tid)},{lit(uid)},{lit(role)}::membership_role,now());"
        )


def ensure_platform_role(uid: str, role: str, display: str) -> None:
    cnt = psql(
        f"SELECT count(*) FROM platform_role WHERE user_id={lit(uid)} "
        f"AND role={lit(role)}::platform_role_name AND revoked_at IS NULL;"
    )
    if cnt == "0":
        psql(
            f"INSERT INTO platform_role (user_id,role,display_name,created_at) "
            f"VALUES ({lit(uid)},{lit(role)}::platform_role_name,{lit(display)},now());"
        )


def main() -> None:
    data = json.loads(CRED_FILE.read_text(encoding="utf-8")) if CRED_FILE.exists() else {
        "accounts": {}, "source": "phase15-fictional-isolated-only",
        "role_mapping_note": "task SUPPORT/VIEWER -> frozen MERCHANT_STAFF/MERCHANT_FINANCE",
    }
    accounts = data["accounts"]

    def ensure(alias: str, email: str, display: str) -> tuple[str, bool]:
        if alias not in accounts:
            accounts[alias] = {"password": secrets.token_urlsafe(18)}
        return ensure_user(email, accounts[alias]["password"], display)

    owner_uid, owner_new = ensure("owner", "p15-owner@example.test", "P15 虚构商户所有者")
    owner_tid = ensure_tenant(owner_uid, "P15 虚构商户", "p15-owner@example.test")
    ensure_membership(owner_tid, owner_uid, "MERCHANT_OWNER")
    accounts["owner"].update({"email": "p15-owner@example.test", "user_id": owner_uid,
                              "tenant_id": owner_tid, "created": owner_new,
                              "merchant_role": "MERCHANT_OWNER"})

    for alias, email, display, role in [
        ("staff", "p15-staff@example.test", "P15 虚构商户员工", "MERCHANT_STAFF"),
        ("finance", "p15-finance@example.test", "P15 虚构商户财务", "MERCHANT_FINANCE"),
    ]:
        uid, created = ensure(alias, email, display)
        ensure_membership(owner_tid, uid, role)
        accounts[alias].update({"email": email, "user_id": uid, "tenant_id": owner_tid,
                                "created": created, "merchant_role": role})

    for alias, email, display, role in [
        ("platform", "p15-platform@example.test", "P15 虚构平台管理员", "PLATFORM_ADMIN"),
        ("platform_viewer", "p15-platform-viewer@example.test", "P15 虚构平台只读", "PLATFORM_VIEWER"),
    ]:
        uid, created = ensure(alias, email, display)
        ensure_platform_role(uid, role, display)
        accounts[alias].update({"email": email, "user_id": uid, "created": created,
                                "platform_role": role})

    uid, created = ensure("tenant_b", "p15-tenant-b@example.test", "P15 虚构跨租户商户")
    tid = ensure_tenant(uid, "P15 虚构商户 B", "p15-tenant-b@example.test")
    ensure_membership(tid, uid, "MERCHANT_OWNER")
    accounts["tenant_b"].update({"email": "p15-tenant-b@example.test", "user_id": uid,
                                 "tenant_id": tid, "created": created,
                                 "merchant_role": "MERCHANT_OWNER"})

    CRED_FILE.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    os.chmod(CRED_FILE, 0o600)
    print(json.dumps({
        "provisioned": len(accounts), "aliases": sorted(accounts),
        "all_created_fresh": all(a["created"] for a in accounts.values()),
        "credential_file_mode": oct(CRED_FILE.stat().st_mode & 0o777),
        "secrets_printed": False,
    }, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
