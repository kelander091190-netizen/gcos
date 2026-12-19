"""Shared helpers for the Phase27 chat-audit export (task GCOS-PHASE27-CHAT-AUDIT-MATERIAL-EXPORT-001).
READ-ONLY on all sources; writes only to the Desktop export directory.
"""
from __future__ import annotations

import hashlib
import os
import shutil
from datetime import datetime
from pathlib import Path

WS = Path("<AUTHORITY_WORKSPACE>")
P27 = WS / "docs/internal-readiness/phase27"
BK = Path("<BACKUP_ROOT>/GCOS_BACKUP_20261211_141434")
DESK = Path("<USER_HOME>/Desktop/GCOS_PHASE27_CHAT_AUDIT_DELIVERY_20261211")
MAX_PART_BYTES = 240_000  # conservative size for a copy-pasteable TXT part


def sha256(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def mtime(p: Path) -> str:
    try:
        return datetime.fromtimestamp(p.stat().st_mtime).strftime("%Y-%m-%d %H:%M:%S")
    except Exception:
        return "NOT_AVAILABLE"


def size(p: Path) -> int:
    try:
        return p.stat().st_size
    except Exception:
        return -1


def read_text(p: Path) -> str:
    return p.read_text(encoding="utf-8", errors="replace")


def file_meta_block(p: Path, label: str = "") -> str:
    if not p.exists():
        return f"[ {label} ] FILE_PATH: {p}\nSTATUS: NOT_FOUND\n"
    lines = [
        f"[ {label or p.name} ]",
        f"FILE_PATH: {p.as_posix()}",
        f"SIZE_BYTES: {size(p)}",
        f"MTIME: {mtime(p)}",
        f"SHA256: {sha256(p)}",
        f"STATUS: {'NOT_VERIFIED' if size(p) == 0 else 'VERIFIED_PRESENT'}",
        "----- BEGIN FILE CONTENT -----",
    ]
    return "\n".join(lines) + "\n" + read_text(p) + "\n----- END FILE CONTENT -----\n"


def source_block(p: Path, version: str, part_no=1, total_parts=1) -> str:
    """Full source with the FILE_PATH/SOURCE_VERSION/SHA256/TOTAL_LINES/PART headers required by the task brief."""
    if not p.exists():
        return f"FILE_PATH: {p.as_posix()}\nSOURCE_VERSION: {version}\nSTATUS: NOT_FOUND\n\n"
    content = read_text(p)
    nlines = content.count("\n") + (0 if content.endswith("\n") or content == "" else 1)
    head = (
        f"FILE_PATH: {p.as_posix()}\n"
        f"SOURCE_VERSION: {version}\n"
        f"SHA256: {sha256(p)}\n"
        f"TOTAL_LINES: {nlines}\n"
        f"PART_NUMBER: {part_no}\n"
        f"TOTAL_PARTS: {total_parts}\n"
        "----- BEGIN SOURCE -----\n"
    )
    return head + content + "\n----- END SOURCE -----\n"


def write_parts(dirpath: Path, base_name: str, header: str, sections: list[str]) -> list[Path]:
    """Write one or more TXT parts; split on section boundaries under MAX_PART_BYTES.

    base_name should already include the *_FULL suffix expected by the task brief
    (e.g. 'BATCH_01_REPORTS_FULL'). When content fits in one part, the file is
    named exactly '<base_name>.txt'. When it must be split, parts are named
    '<base_name>_PART_NNN.txt'. No duplicate/alias files are produced.
    """
    dirpath.mkdir(parents=True, exist_ok=True)
    # build all parts in memory first
    built: list[str] = []
    cur = [header]
    cur_len = len(header.encode("utf-8"))
    for sec in sections:
        sec_bytes = len(sec.encode("utf-8"))
        if cur_len + sec_bytes > MAX_PART_BYTES and len(cur) > 1:
            built.append("".join(cur))
            cur = [f"{header}\n[ CONTINUATION — PART {len(built)+1} ]\n"]
            cur_len = len(cur[0].encode("utf-8"))
        cur.append(sec)
        cur_len += sec_bytes
    built.append("".join(cur))

    parts: list[Path] = []
    total = len(built)
    for idx, content in enumerate(built, 1):
        if total == 1:
            name = f"{base_name}.txt"
        else:
            name = f"{base_name}_PART_{idx:03d}.txt"
        # inject total-parts footer for multi-part exports
        if total > 1:
            content += (
                f"\n[ PART {idx}/{total} — SHA256: {sha256_bytes(content.encode('utf-8'))} "
                f"— continue with next part before sending to ChatGPT ]\n"
            )
        p = dirpath / name
        p.write_text(content, encoding="utf-8")
        parts.append(p)
    return parts


def copy(src: Path, dst: Path) -> bool:
    if not src.exists():
        return False
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(src, dst)
    return True
