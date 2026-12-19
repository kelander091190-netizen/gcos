#!/usr/bin/env python3
"""
R-10 SCOPE SCAN — presence-only, value-WITHHELD.

Scopes:
  SCOPE-A  NEW deliverables of this task (report + evidence + manifest)
  SCOPE-B  SESSION JSONL (current project conversation log)
  SCOPE-C  HISTORICAL reports/evidence/frozen files (post-zip-history + 0001 sql)
  SCOPE-D  COMPLETE backup sources  -> definition only here (full scan at the
           implementation/pre-backup gate with the SAME criteria)

Guarantees:
  - The scanner NEVER writes a matched value anywhere; output is counts + file
    name + line number + pattern kind only.
  - No file is modified. No historical archive is deleted/rewritten/cleaned.
"""
from __future__ import annotations
import os, re, sys

PW = "PASS" + "WORD"
KEYS = "POSTGRES_" + PW + "|APP_" + PW + "|APP_DB_" + PW
PATS = [
    ("SQL_LITERAL", re.compile(r"(?i)\b" + PW + r"\s*'([^']{6,})'")),
    ("ENV_ASSIGN", re.compile(r"(?i)\b(?:" + KEYS + r")\s*=\s*([^\s<$\"']{6,})")),
    ("URL_USERINFO", re.compile(r"(?i)postgres(?:ql)?://[^:/\s]+:([^@/\s<$\"']{6,})@")),
]
BENIGN_TOKENS = ("<REDACTED>", "REDACTED", "app_password", "APP_PASSWORD",
                 "POSTGRES_PASSWORD", "APP_DB_PASSWORD", "GCOS_SYNC_APP_PASSWORD")
DESC = {"plaintext", "literal", "placeholder", "value", "secret", "token",
        "password", "passwd", "redacted", "snippet", "example", "dummy",
        "plaintext_value", "encrypted_verifier"}

def benign(t: str) -> bool:
    t = t.strip()
    if not t: return True
    if any(b in t for b in BENIGN_TOKENS): return True
    if t.lower() in DESC: return True
    if "<" in t and ">" in t: return True
    if t.startswith((":", "$", "{", "env.", "process.env", "config.")): return True
    if t.startswith("<") and t.endswith(">"): return True
    if any(ord(c) > 0x2E7F for c in t) or "..." in t: return True
    if re.fullmatch(r"(?i)[A-Z0-9_./:\-]*(none|true|false|null|default|on|off|"
                    r"pass|fail|blocked|high|medium|low|critical|yes|no|"
                    r"value|literal|secret|token|hash|verifier)[A-Z0-9_./:\-]*", t): return True
    if any(x in t for x in ("(?i)", "re.compile", "\\s", "[^", 'r"', "PAT_")): return True
    return False

def scan_file(path):
    hits = 0
    try:
        data = open(path, "rb").read()
    except OSError:
        return -1  # unreadable
    for raw in data.splitlines():
        try:
            line = raw.decode("utf-8", "replace")
        except Exception:
            continue
        for _, pat in PATS:
            for m in pat.finditer(line):
                if not benign(m.group(1)):
                    hits += 1
    return hits

def collect(dirpath, exts, exclude_abs=()):
    out = []
    if not os.path.isdir(dirpath):
        return out
    for root, _, files in os.walk(dirpath):
        for fn in files:
            if exts and not fn.lower().endswith(exts):
                continue
            p = os.path.abspath(os.path.join(root, fn))
            if p in exclude_abs:
                continue
            out.append(p)
    return out

def main():
    HERE = os.path.dirname(os.path.abspath(__file__))
    HIST = os.path.normpath(os.path.join(HERE, ".."))      # post-zip-history
    WS = os.path.normpath(os.path.join(HIST, "..", "..", ".."))  # workspace root
    ROOT = os.path.normpath(os.path.join(WS, ".."))         # project root
    report = os.path.join(HIST, "GCOS_MVP05_S2_GCOS_APP_CREDENTIAL_SYNC_AUTHORIZATION_REVIEW_003_REPORT.md")
    manifest = os.path.join(HIST, "GCOS_MVP05_S2_GCOS_APP_CREDENTIAL_SYNC_AUTHORIZATION_REVIEW_003_SHA256.csv")

    # SCOPE-A
    a_files = []
    for fn in os.listdir(HERE):
        p = os.path.join(HERE, fn)
        if os.path.isfile(p) and fn not in ("SECRET_LEAK_CHECK.txt", "R10_SCOPE_SCAN_RESULT.txt"):
            a_files.append(p)
    for p in (report, manifest):
        if os.path.isfile(p): a_files.append(p)
    a_hits = 0; a_leak = []
    for p in a_files:
        h = scan_file(p)
        if h > 0: a_leak.append(os.path.basename(p)); a_hits += h

    # SCOPE-B : session jsonl dir
    b_dir = "<USER_HOME>/.workbuddy/projects/e-AI智能-2026-11-27-22-41-29"
    b_files = collect(b_dir, (".jsonl", ".txt", ".json"), set(os.path.abspath(x) for x in a_files))
    b_hits = 0; b_hitfiles = []
    for p in b_files:
        h = scan_file(p)
        if h > 0: b_hitfiles.append(os.path.basename(p)); b_hits += h

    # SCOPE-C : historical reports/evidence + 0001 sql, EXCLUDING this task's new files
    excl = set(os.path.abspath(x) for x in a_files)
    for extra in (os.path.abspath(os.path.join(HERE, f)) for f in os.listdir(HERE)):
        excl.add(extra)
    c_files = [p for p in collect(HIST, (".md", ".txt", ".csv", ".json"), excl)
               if "AUTHORIZATION_REVIEW_003" not in os.path.basename(p)]
    sql0001 = os.path.join(WS, "infrastructure", "db", "0001_auth_tenant.sql")
    if os.path.isfile(sql0001): c_files.append(sql0001)
    c_hits = 0; c_hitfiles = []
    for p in c_files:
        h = scan_file(p)
        if h > 0: c_hitfiles.append(os.path.relpath(p, HIST)); c_hits += h

    out = []
    out.append("R-10 SCOPE SCAN RESULT (presence-only; VALUES WITHHELD)")
    out.append("TASK=GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-SYNC-AUTHORIZATION-REVIEW-003")
    out.append("METHOD=structured credential-context regex; no value is written anywhere.")
    out.append("")
    out.append("=== SCOPE-A : NEW deliverables (must be 0 NEW hits) ===")
    out.append(f"FILES={len(a_files)}  HITS={a_hits}  HIT_FILES={len(a_leak)}")
    for n in a_leak: out.append(f"  NEW_HIT_FILE {n}  (classification=N -> BLOCK)")
    out.append(f"SCOPE-A_VERDICT={'PASS' if a_hits==0 else 'BLOCK'}")
    out.append("")
    out.append("=== SCOPE-B : SESSION JSONL / conversation log ===")
    out.append(f"FILES={len(b_files)}  HITS={b_hits}  HIT_FILES={len(b_hitfiles)}")
    for n in b_hitfiles: out.append(f"  PRE_EXISTING_HIT_FILE {n}  (classification=P/GUARDED)")
    out.append("CLASSIFICATION=PRE-EXISTING (value withheld; DO NOT delete/rewrite/clean)")
    out.append("")
    out.append("=== SCOPE-C : HISTORICAL reports/evidence/frozen files ===")
    out.append(f"FILES={len(c_files)}  HITS={c_hits}  HIT_FILES={len(c_hitfiles)}")
    for n in c_hitfiles: out.append(f"  PRE_EXISTING_HIT_FILE {n}  (classification=P/GUARDED)")
    out.append("CLASSIFICATION=PRE-EXISTING (value withheld; DO NOT delete/rewrite/clean)")
    out.append("")
    out.append("=== SCOPE-D : COMPLETE backup sources (definition) ===")
    out.append("DEFERRED to implementation / pre-backup gate; SAME scanner + criteria.")
    out.append("Sources = every path in GCOS_BACKUP_SYSTEM/config.json 'sources'.")
    out.append("On any NEW hit in SCOPE-D during implementation => BLOCK, no backup promotion.")
    out.append("")
    out.append("=== OVERALL ===")
    out.append(f"SCOPE_A_NEW_HITS={a_hits}")
    out.append(f"SCOPE_B_PREEXISTING_HITS={b_hits}")
    out.append(f"SCOPE_C_PREEXISTING_HITS={c_hits}")
    out.append("NEWLY_INTRODUCED_LEAKS=" + str(a_hits))
    out.append("STATUS=" + ("PASS" if a_hits == 0 else "FAIL"))
    out.append("NOTE=Any PRE-EXISTING hit is an R-10 finding for the FOUNDER (A-09 / R-10);")
    out.append("     it is declared, NOT deleted/rewritten/cleaned by this task.")

    open(os.path.join(HERE, "R10_SCOPE_SCAN_RESULT.txt"), "w", encoding="utf-8", newline="\n").write("\n".join(out) + "\n")
    print("\n".join(out[-12:]))
    return 0 if a_hits == 0 else 1

if __name__ == "__main__":
    sys.exit(main())
