from __future__ import annotations

import io
import sys
from pathlib import Path

WORKSPACE = Path(r"<AUTHORITY_WORKSPACE>")
sys.path.insert(0, str(WORKSPACE / "scripts/credgen"))

from state import emit_safe_pgcode, safe_error_code  # noqa: E402

SENTINEL = "SENTINEL_DO_NOT_LEAK"


class FakePgError(Exception):
    pgcode = "28000"


def main() -> None:
    exc = FakePgError(SENTINEL)
    code = safe_error_code(exc)
    buffer = io.StringIO()
    emit_safe_pgcode(code, buffer)
    output = buffer.getvalue()
    leak = SENTINEL in output
    lines = [
        "SEC-14 OFFLINE DYNAMIC PROBE",
        f"SAFE_PGCODE: {code}",
        f"OUTPUT_LENGTH: {len(output)}",
        f"SENTINEL_IN_OUTPUT: {'YES' if leak else 'NO'}",
        f"RESULT: {'FAIL' if leak or code != '28000' else 'PASS'}",
        "REAL_PASSWORD_USED: NO",
        "REAL_CONNECTION_USED: NO",
    ]
    text = "\n".join(lines) + "\n"
    (WORKSPACE / "docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDGEN_PG_READONLY_VERIFICATION_B/SEC14_PROBE.txt").write_text(text, encoding="utf-8")
    print(text, end="")


if __name__ == "__main__":
    main()
