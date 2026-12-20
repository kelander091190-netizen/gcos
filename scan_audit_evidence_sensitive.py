#!/usr/bin/env python3
"""GCOS-AUDIT-EVIDENCE-CLOSURE-001 final sensitive-info rescan.

Scope: every file added/modified by this task in the delivery clone (git status
porcelain). Reports exact scan command inputs, file scope, and match results.
No file is modified by this script.
"""
import re
import subprocess
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parent

# Patterns: local absolute paths (plain + URL-encoded + unicode escape), secrets.
PATTERNS = {
    "E_LOCAL_ABS": re.compile(r"E:[/\\]", re.I),
    "I_LOCAL_ABS": re.compile(r"I:[/\\]", re.I),
    "C_USERS_PATH": re.compile(r"C:[/\\]Users", re.I),
    "POSIX_MNT_EI": re.compile(r"(^|[^A-Za-z0-9])[/\\](e|i)([/\\]|$)", re.I),
    "URL_ENCODED_DRIVE": re.compile(r"(?:%45|%49|%43)[:](?:%2[fF]|%5[cC]|/|\\)", re.I),
    "URL_ENCODED_CN": re.compile(r"%[0-9A-Fa-f]{2}%[0-9A-Fa-f]{2}%[0-9A-Fa-f]{2}"),
    "UNICODE_ESCAPE_PATH": re.compile(r"\\u[0-9a-fA-F]{4}(\\u[0-9a-fA-F]{4})+"),
    "DB_PASSWORD_KV": re.compile(
        r"(?i)(postgres(?:ql)?[_-]?password|PGPASSWORD|DB_PASSWORD|DATABASE_PASSWORD)\s*[=:]\s*['\"]?[^'\"\s]{4,}"
    ),
    "API_TOKEN_KV": re.compile(
        r"(?i)(api[_-]?token|access[_-]?token|bearer\s+[A-Za-z0-9._-]{16,}|secret[_-]?key)\s*[=:]\s*['\"]?[A-Za-z0-9._-]{8,}"
    ),
    "PROVIDER_SECRET_KV": re.compile(
        r"(?i)(provider[_-]?secret|client[_-]?secret|bootstrap[_-]?secret|webhook[_-]?secret)\s*[=:]\s*['\"]?[A-Za-z0-9._-]{6,}"
    ),
    "PRIVATE_KEY": re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----"),
    "CERT_PRIVATE": re.compile(r"-----BEGIN CERTIFICATE-----"),
    "AKIA_KEY": re.compile(r"AKIA[0-9A-Z]{16}"),
    "GITHUB_PAT": re.compile(r"gh[pousr]_[A-Za-z0-9]{20,}"),
}

ALLOWLIST = {
    # Placeholder / non-secret documentation strings; harmless if present.
    "migadmin_dev_only": "documented dev-only placeholder in scripts",
    # Shell variable references in the isolated PG16 drill are not secret
    # values; the actual test-only password is injected at runtime.
    'PGPASSWORD="$ADMIN_PW': "shell variable reference, test-only isolated PG16 role",
}


def changed_files():
    out = subprocess.check_output(["git", "-C", str(REPO), "status", "--porcelain"], text=True)
    files = []
    for line in out.splitlines():
        if not line.strip():
            continue
        path = line[3:]
        if " -> " in path:
            path = path.split(" -> ", 1)[1]
        path = path.strip('"')
        # The scanner itself necessarily contains detector literals (e.g. the
        # PRIVATE KEY / CERTIFICATE header strings). Exclude this tool file
        # from its own scope; it is not deliverable evidence content.
        if path == "scan_audit_evidence_sensitive.py":
            print("SCOPE_EXCLUDED_SELF " + path + " (scanner tool; contains detector literals)")
            continue
        files.append(path)
    return sorted(files)


def main():
    files = changed_files()
    print("SCAN_SCOPE_FILE_COUNT=" + str(len(files)))
    for f in files:
        print("SCOPE " + f)
    print("PATTERNS " + ",".join(PATTERNS))
    total_hits = 0
    for f in files:
        p = REPO / f
        if not p.exists() or not p.is_file():
            print("SKIP_NOT_FILE " + f)
            continue
        try:
            text = p.read_text(encoding="utf-8", errors="replace")
        except Exception as e:  # pragma: no cover
            print("READ_ERROR " + f + " :: " + str(e))
            continue
        for name, rx in PATTERNS.items():
            for m in rx.finditer(text):
                line_no = text.count("\n", 0, m.start()) + 1
                excerpt = m.group(0)
                allow = any(a in excerpt for a in ALLOWLIST)
                total_hits += 0 if allow else 1
                print(
                    ("ALLOWLIST " if allow else "HIT ")
                    + name
                    + " "
                    + f
                    + ":"
                    + str(line_no)
                    + " :: "
                    + repr(excerpt[:120])
                )
    print("TOTAL_UNALLOWED_HITS=" + str(total_hits))
    return 0 if total_hits == 0 else 2


if __name__ == "__main__":
    sys.exit(main())
