from __future__ import annotations

import os
import re
from pathlib import Path

WORKSPACE = Path(r"<AUTHORITY_WORKSPACE>")
OUT = WORKSPACE / "docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDGEN_PG_READONLY_VERIFICATION_B"

FILES = [
    WORKSPACE / "infrastructure/docker/docker-compose.test.secrets.yml",
    WORKSPACE / "apps/api/src/db/test-db.config.ts",
    WORKSPACE / "apps/api/src/db/test-db.config.test.ts",
    WORKSPACE / "apps/api/src/cart/cart.postgres.integration.harness.ts",
    WORKSPACE / "scripts/credgen/production_adapter.py",
    WORKSPACE / "scripts/credgen/credgen.py",
    WORKSPACE / "scripts/credgen/t08_auth_gate.py",
]

SENSITIVE = re.compile(
    r"password|passwd|secret|token|verifier|private|credential|pgpass|dsn|conn(?:ection)?_?string",
    re.IGNORECASE,
)
KV = re.compile(r"(?P<key>[A-Za-z_][A-Za-z0-9_.-]*)\s*(?P<sep>[:=])\s*(?P<value>.+?)\s*$")
URL = re.compile(r"(?P<scheme>[a-zA-Z][a-zA-Z0-9+.-]*://)(?P<user>[^:/@\s]+):(?P<pw>[^@\s]+)@(?P<rest>.+)")


def redact(line: str) -> str:
    original = line.rstrip()
    if not original.strip():
        return ""
    if SENSITIVE.search(original) or "://" in original:
        def url_sub(m: re.Match[str]) -> str:
            return f"{m.group('scheme')}{m.group('user')}:***@{m.group('rest')}"

        redacted = URL.sub(url_sub, original)

        def kv_sub(m: re.Match[str]) -> str:
            key, sep = m.group("key"), m.group("sep")
            if SENSITIVE.search(key) or SENSITIVE.search(m.group("value")):
                return f"{key}{sep} <REDACTED>"
            return m.group(0)

        return KV.sub(kv_sub, redacted)
    return original if len(original) <= 240 else original[:237] + "..."


def main() -> None:
    lines: list[str] = ["# CONFIG INSPECTION — SECRET VALUES REDACTED", ""]
    for path in FILES:
        lines.append(f"## {path.relative_to(WORKSPACE).as_posix()}")
        if not path.exists():
            lines.append("[MISSING]")
            lines.append("")
            continue
        try:
            text = path.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            text = path.read_text(encoding="utf-8", errors="replace")
        for number, line in enumerate(text.splitlines(), 1):
            safe = redact(line)
            if safe:
                lines.append(f"{number:04d}: {safe}")
        lines.append("")

    lines.append("## ENVIRONMENT VARIABLE NAME PRESENCE — VALUES NOT READ")
    env_keys = sorted(
        key
        for key in os.environ
        if re.search(r"^(PG|POSTGRES|DATABASE|GCOS)|PG|POSTGRES|DATABASE|GCOS", key, re.IGNORECASE)
    )
    if env_keys:
        for key in env_keys:
            lines.append(f"{key}: PRESENT")
    else:
        lines.append("[NONE]")
    lines.append("")

    (OUT / "CONFIG_NON_SECRET_FIELDS.txt").write_text("\n".join(lines), encoding="utf-8")
    print(f"CONFIG_INSPECTION_WRITTEN={len(lines)} lines")
    print(f"ENV_KEY_COUNT={len(env_keys)}")


if __name__ == "__main__":
    main()
