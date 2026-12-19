#!/usr/bin/env python3
"""
GCOS_APP CREDENTIAL SYNC AUTHORIZATION REVIEW 003 — secret leak scanner (SCOPE-A).

Scope : this task's REPORT + all EVIDENCE files + SHA256.csv.
Method: structured credential-context regex. No plaintext secret is stored in this
        script; patterns are assembled from fragments so the script cannot
        self-trigger.
Benign: <REDACTED>, <...> placeholders (incl. SCRAM verifier TEMPLATES that carry
        angle-bracket placeholders), psql/shell variable references, key NAMES,
        code identifiers, non-secret defaults.

Output: SECRET_LEAK_CHECK.txt. Exit 0 iff STATUS=PASS.
"""
from __future__ import annotations
import os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
HISTORY = os.path.normpath(os.path.join(HERE, ".."))
REPORT = os.path.join(HISTORY, "GCOS_MVP05_S2_GCOS_APP_CREDENTIAL_SYNC_AUTHORIZATION_REVIEW_003_REPORT.md")
MANIFEST = os.path.join(HISTORY, "GCOS_MVP05_S2_GCOS_APP_CREDENTIAL_SYNC_AUTHORIZATION_REVIEW_003_SHA256.csv")

PW = "PASS" + "WORD"
KEYS = "POSTGRES_" + PW + "|APP_" + PW + "|APP_DB_" + PW

PAT_SQL_LITERAL = re.compile(r"(?i)\b" + PW + r"\s*'([^']{6,})'")
PAT_ENV_ASSIGN = re.compile(r"(?i)\b(?:" + KEYS + r")\s*=\s*([^\s<$\"']{6,})")
PAT_URL_USERINFO = re.compile(r"(?i)postgres(?:ql)?://[^:/\s]+:([^@/\s<$\"']{6,})@")

BENIGN_TOKENS = ("<REDACTED>", "REDACTED", "app_password", "APP_PASSWORD",
                 "POSTGRES_PASSWORD", "APP_DB_PASSWORD", "GCOS_SYNC_APP_PASSWORD")
DESCRIPTIVE_PLACEHOLDERS = {
    "plaintext", "literal", "placeholder", "value", "secret", "token",
    "password", "passwd", "redacted", "snippet", "example", "dummy",
    "plaintext_value", "encrypted_verifier",
}

def is_benign(token: str) -> bool:
    t = token.strip()
    if not t:
        return True
    if any(b in t for b in BENIGN_TOKENS):
        return True
    if t.lower() in DESCRIPTIVE_PLACEHOLDERS:
        return True
    # angle-bracket placeholder ANYWHERE (e.g. SCRAM-SHA-256$4096:<salt>$<k>:<s>)
    if "<" in t and ">" in t:
        return True
    if t.startswith((":", "$", "{", "env.", "process.env", "config.")):
        return True
    if t.startswith("<") and t.endswith(">"):
        return True
    if any(ord(c) > 0x2E7F for c in t) or "..." in t:
        return True
    if re.fullmatch(r"(?i)[A-Z0-9_./:\-]*(none|true|false|null|default|on|off|"
                    r"pass|fail|blocked|high|medium|low|critical|yes|no|"
                    r"value|literal|secret|token|hash|verifier)[A-Z0-9_./:\-]*", t):
        return True
    if any(x in t for x in ("(?i)", "re.compile", "\\s", "[^", 'r"', "PAT_")):
        return True
    return False

def scan_line(line: str):
    hits = []
    for name, pat in (("SQL_LITERAL", PAT_SQL_LITERAL),
                      ("ENV_ASSIGN", PAT_ENV_ASSIGN),
                      ("URL_USERINFO", PAT_URL_USERINFO)):
        for m in pat.finditer(line):
            if not is_benign(m.group(1)):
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

    leaking, total, benign = [], 0, 0
    lines = ["GCOS_APP CREDENTIAL SYNC AUTHORIZATION REVIEW 003 — SECRET LEAK CHECK",
             "TASK=GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-SYNC-AUTHORIZATION-REVIEW-003",
             "SCOPE=SCOPE-A (new deliverables: report + evidence + SHA manifest)",
             "METHOD=structured credential-context regex; placeholders/vars/names benign.",
             "NOTE=No plaintext value is stored in this scanner or this result file.", ""]
    for p in targets:
        try:
            content = open(p, "r", encoding="utf-8", errors="replace").readlines()
        except OSError as e:
            lines.append(f"UNREADABLE {os.path.basename(p)}: {type(e).__name__}")
            leaking.append(os.path.basename(p)); continue
        fh = []
        for i, line in enumerate(content, 1):
            res = scan_line(line.rstrip("\n"))
            for kind, snippet in res:
                fh.append((i, kind, snippet))
            benign += sum(1 for _, pat in (("SQL_LITERAL", PAT_SQL_LITERAL),
                                           ("ENV_ASSIGN", PAT_ENV_ASSIGN),
                                           ("URL_USERINFO", PAT_URL_USERINFO))
                          for m in pat.finditer(line) if is_benign(m.group(1)))
        if fh:
            leaking.append(os.path.basename(p)); total += len(fh)
            for i, kind, _ in fh:
                lines.append(f"HIT {os.path.basename(p)}:{i} {kind} <SNIPPET_WITHHELD>")
        else:
            lines.append(f"CLEAN {os.path.basename(p)} lines={len(content)}")
    lines += ["", f"FILES_SCANNED={len(targets)}", f"LEAKING_FILES={len(set(leaking))}",
              f"REAL_SUSPECTED_SECRET_HITS={total}", f"BENIGN_SUPPRESSED={benign}",
              f"STATUS={'PASS' if total == 0 and not leaking else 'FAIL'}", "",
              "ACCEPTANCE=PASS requires REAL_SUSPECTED_SECRET_HITS=0 and LEAKING_FILES=0."]
    open(os.path.join(HERE, "SECRET_LEAK_CHECK.txt"), "w", encoding="utf-8", newline="\n").write("\n".join(lines) + "\n")
    print("\n".join(lines[-8:]))
    return 0 if total == 0 and not leaking else 1

if __name__ == "__main__":
    sys.exit(main())
