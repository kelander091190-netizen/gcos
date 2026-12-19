#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Phase 15: start the API on an isolated port against the isolated PG16 DB.

Writes a small runtime control file with PID/port (no secrets) and logs to a file.
Usage: python P15_START_API.py <port> <logfile> [mode]
 mode: 'memory' (default) or 'postgres' for OPS_PERSISTENCE_MODE.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
ENV_FILE = Path("<USER_HOME>/.gcos_pg16_env/db.env")
PORT = sys.argv[1] if len(sys.argv) > 1 else "3102"
LOG = Path(sys.argv[2]) if len(sys.argv) > 2 else HERE / "P15_API_RUNTIME.log"
MODE = sys.argv[3] if len(sys.argv) > 3 else "memory"

env: dict[str, str] = {}
for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
    if "=" in line and not line.strip().startswith("#"):
        k, v = line.split("=", 1)
        env[k.strip()] = v.strip()

runtime = {
    "NODE_OPTIONS": "", "API_PORT": PORT, "API_PREFIX": "api/v1",
    "NODE_ENV": "development", "MOCK_PAYMENT_ENABLED": "false",
    "GCOS_DB_PROFILE": "development", "POSTGRES_HOST": "127.0.0.1",
    "POSTGRES_PORT": "55432", "POSTGRES_DB": "gcos_phase8_e2e_pg16_rt_001",
    "APP_DB_USER": "gcos_app", "APP_DB_PASSWORD": env["APP_PASSWORD"],
    "REDIS_HOST": "127.0.0.1", "REDIS_PORT": "16379",
    "RATE_LIMIT_KEY_SECRET": "phase15-local-nonprod-hmac-key",
    "AUTH_MFA_ENCRYPTION_KEY": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    "MFA_ENFORCEMENT_MODE": "shadow",
    "OPS_PERSISTENCE_MODE": MODE, "OPS_OUTBOX_MODE": "postgres",
    "ACCOUNT_LIFECYCLE_PERSISTENCE_MODE": MODE,
    "OPS_OUTBOX_PERSISTENCE": "postgres", "NOTIFICATION_RELAY_ENABLED": "false",
    "PROVIDER_MODE": "mock", "B_PATH_ENABLED": "false",
}

proc_env = os.environ.copy()
proc_env.update(runtime)
log = LOG.open("w", encoding="utf-8")
proc = subprocess.Popen(["node", "apps/api/dist/main.js"], cwd=ROOT, env=proc_env,
                        stdout=log, stderr=subprocess.STDOUT)
deadline = time.time() + 45
ready = False
marker = f"API listening on port {PORT}"
while time.time() < deadline:
    if proc.poll() is not None:
        break
    try:
        text = LOG.read_text(encoding="utf-8", errors="replace")
        if marker in text:
            ready = True
            break
    except OSError:
        pass
    time.sleep(0.4)
if not ready:
    print(json.dumps({"ready": False, "pid": proc.pid, "log": str(LOG)}, ensure_ascii=False))
    sys.exit(1)
ctl = HERE / f"P15_API_{PORT}.ctl.json"
ctl.write_text(json.dumps({"pid": proc.pid, "port": PORT, "mode": MODE, "ready": True,
                           "log": str(LOG), "database": "gcos_phase8_e2e_pg16_rt_001"},
                          ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps({"ready": True, "pid": proc.pid, "port": PORT, "mode": MODE,
                  "log": str(LOG), "secrets_printed": False}, ensure_ascii=False))
