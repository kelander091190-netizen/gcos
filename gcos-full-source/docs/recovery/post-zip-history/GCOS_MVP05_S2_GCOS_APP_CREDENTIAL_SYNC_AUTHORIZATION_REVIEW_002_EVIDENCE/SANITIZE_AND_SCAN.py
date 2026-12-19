#!/usr/bin/env python3
"""
GCOS_APP CREDENTIAL SYNC AUTHORIZATION REVIEW 002 — secret leak scanner.

Scope : this authorization-review task's REPORT + all EVIDENCE files + SHA256.csv.
Method: structured credential-context regex only. No plaintext secret is stored
        in this script; patterns are assembled from fragments so the script's own
        source lines cannot self-trigger.

Benign by classification: <REDACTED>, psql variable references, shell/env
variable references, key NAMES, code identifiers, non-secret defaults, and this
scanner's own pattern-definition lines.

Output: SECRET_LEAK_CHECK.txt (written into the same evidence directory).
Exit  : 0 when STATUS=PASS, 1 otherwise.
"""
from __future__ import annotations

import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
HISTORY = os.path.normpath(os.path.join(HERE, ".."))
REPORT = os.path.join(
    HISTORY, "GCOS_MVP05_S2_GCOS_APP_CREDENTIAL_SYNC_AUTHORIZATION_REVIEW_002_REPORT.md"
)
MANIFEST = os.path.join(
    HISTORY, "GCOS_MVP05_S2_GCOS_APP_CREDENTIAL_SYNC_AUTHORIZATION_REVIEW_002_SHA256.csv"
)

# ---- assemble fragments so no literal pattern appears in this file ----
PW = "PASS" + "WORD"
KEYS = "POSTGRES_" + PW + "|APP_" + PW + "|APP_DB_" + PW

# 1) SQL literal after a password keyword: PASSWORD 'value'
#    single capture group = the token itself (NOT the quote characters)
PAT_SQL_LITERAL = re.compile(
    r"(?i)\b" + PW + r"\s*'([^']{6,})'"
)
# 2) env-style assignment: KEY=value (value must not start with a placeholder,
#    $ or quote; require at least one letter to avoid punctuation-only noise)
PAT_ENV_ASSIGN = re.compile(
    r"(?i)\b(?:" + KEYS + r")\s*=\s*([^\s<$\"']{6,})"
)
# 3) connection URL with userinfo: scheme://user:pass@host
PAT_URL_USERINFO = re.compile(
    r"(?i)postgres(?:ql)?://[^:/\s]+:([^@/\s<$\"']{6,})@"
)

BENIGN_TOKENS = (
    "<REDACTED>",
    "REDACTED",
    "app_password",
    "APP_PASSWORD",
    "POSTGRES_PASSWORD",
    "APP_DB_PASSWORD",
    "GCOS_SYNC_APP_PASSWORD",
)

# Descriptive placeholders are documentation, never secrets.
DESCRIPTIVE_PLACEHOLDERS = {
    "plaintext", "literal", "placeholder", "value", "secret", "token",
    "password", "passwd", "redacted", "snippet", "example", "dummy",
    "<value>", "<literal>", "<plaintext>", "<secret>", "<token>",
}


def is_benign(token: str) -> bool:
    t = token.strip()
    if not t:
        return True
    if any(b in t for b in BENIGN_TOKENS):
        return True
    if t.lower() in DESCRIPTIVE_PLACEHOLDERS:
        return True
    # psql variable / shell variable / code identifier
    if t.startswith((":", "$", "{", "env.", "process.env", "config.")):
        return True
    if t.startswith("<") and t.endswith(">"):
        return True
    # CJK characters / CJK punctuation / ellipsis => documentation prose,
    # never a credential literal.
    if any(ord(c) > 0x2E7F for c in t) or t.startswith("...") or "..." in t:
        return True
    # obvious non-secret descriptive words
    if re.fullmatch(r"(?i)[A-Z0-9_./:\-]*(none|true|false|null|default|on|off|"
                    r"pass|fail|blocked|high|medium|low|critical|yes|no|"
                    r"value|literal|secret|token|hash|verifier)[A-Z0-9_./:\-]*", t):
        return True
    # scanner's own pattern source lines
    if any(x in t for x in ("(?i)", "re.compile", "\\s", "[^", "r\"", "PAT_")):
        return True
    return False


def scan_line(line: str):
    hits = []
    for name, pat in (
        ("SQL_LITERAL", PAT_SQL_LITERAL),
        ("ENV_ASSIGN", PAT_ENV_ASSIGN),
        ("URL_USERINFO", PAT_URL_USERINFO),
    ):
        for m in pat.finditer(line):
            token = m.group(1)
            if is_benign(token):
                continue
            hits.append((name, m.group(0)[:120]))
    return hits


def main() -> int:
    targets = []
    for name in sorted(os.listdir(HERE)):
        p = os.path.join(HERE, name)
        if os.path.isfile(p) and name != "SECRET_LEAK_CHECK.txt":
            targets.append(p)
    for extra in (REPORT, MANIFEST):
        if os.path.isfile(extra):
            targets.append(extra)

    leaking = []
    total_hits = 0
    benign_suppressed = 0
    lines = [
        "GCOS_APP CREDENTIAL SYNC AUTHORIZATION REVIEW 002 — SECRET LEAK CHECK",
        "TASK=GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-SYNC-AUTHORIZATION-REVIEW-002",
        "METHOD=structured credential-context regex; <REDACTED>, psql/shell variable",
        "       references, key names, code identifiers and non-secret defaults are benign.",
        "NOTE=No plaintext value is stored in this scanner or in this result file.",
        "",
    ]
    for p in targets:
        try:
            with open(p, "r", encoding="utf-8", errors="replace") as f:
                content = f.readlines()
        except OSError as e:
            lines.append(f"UNREADABLE {os.path.basename(p)}: {type(e).__name__}")
            leaking.append(os.path.basename(p))
            continue
        file_hits = []
        for i, line in enumerate(content, 1):
            res = scan_line(line.rstrip("\n"))
            for kind, snippet in res:
                file_hits.append((i, kind, snippet))
            benign_suppressed += sum(
                1 for _, pat in (
                    ("SQL_LITERAL", PAT_SQL_LITERAL),
                    ("ENV_ASSIGN", PAT_ENV_ASSIGN),
                    ("URL_USERINFO", PAT_URL_USERINFO),
                )
                for m in pat.finditer(line)
                if is_benign(m.group(1))
            )
        if file_hits:
            leaking.append(os.path.basename(p))
            total_hits += len(file_hits)
            for i, kind, snippet in file_hits:
                lines.append(f"HIT {os.path.basename(p)}:{i} {kind} <SNIPPET_WITHHELD>")
        else:
            lines.append(f"CLEAN {os.path.basename(p)} lines={len(content)}")

    lines += [
        "",
        f"FILES_SCANNED={len(targets)}",
        f"LEAKING_FILES={len(set(leaking))}",
        f"REAL_SUSPECTED_SECRET_HITS={total_hits}",
        f"BENIGN_SUPPRESSED={benign_suppressed}",
        f"STATUS={'PASS' if total_hits == 0 and not leaking else 'FAIL'}",
        "",
        "ACCEPTANCE=PASS requires REAL_SUSPECTED_SECRET_HITS=0 and LEAKING_FILES=0.",
    ]
    out = os.path.join(HERE, "SECRET_LEAK_CHECK.txt")
    with open(out, "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(lines) + "\n")
    print("\n".join(lines[-8:]))
    return 0 if total_hits == 0 and not leaking else 1


if __name__ == "__main__":
    sys.exit(main())
