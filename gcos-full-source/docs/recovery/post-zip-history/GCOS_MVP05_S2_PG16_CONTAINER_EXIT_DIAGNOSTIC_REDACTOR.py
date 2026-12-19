"""Read container logs from stdin, redact sensitive values, write to stdout."""
import re
import sys

PATTERNS = [
    (
        re.compile(
            r"(?i)(POSTGRES_PASSWORD|PGPASSWORD|PASSWORD|PASSWD|PWD|SECRET|TOKEN|API[_-]?KEY)\s*=\s*[^\s,;]+"
        ),
        r"\1=***REDACTED***",
    ),
    (
        re.compile(r"(?i)(postgres(?:ql)?://[^\s:/@]+:)[^\s@]+(@)"),
        r"\1***REDACTED***\2",
    ),
    (
        re.compile(
            r"(?i)(--[A-Za-z0-9_]*(?:password|secret|token|key)[A-Za-z0-9_]*\s+)[^\s]+"
        ),
        r"\1***REDACTED***",
    ),
]


def main() -> None:
    text = sys.stdin.read()
    count = 0
    for pattern, replacement in PATTERNS:
        text, n = pattern.subn(replacement, text)
        count += n
    header = (
        "GCOS-MVP05-S2-PG16-CONTAINER-EXIT-DIAGNOSTIC-001\n"
        "REDACTED CONTAINER LOG EVIDENCE\n"
        f"REDACTION_COUNT={count}\n"
        "NOTE: raw sensitive log not copied to ordinary report directory.\n"
        "============================================================\n"
    )
    sys.stdout.write(header + text)
    print(f"REDACTION_COUNT={count}", file=sys.stderr)


if __name__ == "__main__":
    main()
