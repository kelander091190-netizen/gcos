"""Pack the complete runnable GCOS source (code + docs + config) into ONE desktop ZIP.
Excludes regenerable artifacts: node_modules, .next*, dist*, build, coverage, .turbo,
__pycache__, *.tsbuildinfo. READ-ONLY on source; writes only to Desktop.
"""
from __future__ import annotations
import hashlib
import os
import sys
import zipfile
from datetime import datetime
from pathlib import Path

WS = Path("E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127")
DESK = Path("C:/Users/Administrator/Desktop")
ZIP = DESK / "GCOS_全部源码_审阅包_20261211.zip"
MANIFEST = DESK / "GCOS_全部源码_审阅包_20261211_清单.txt"

# Directory names excluded anywhere in the tree (regenerable / dependency artifacts)
EXCLUDE_DIRS = {
    "node_modules", ".pnpm", "build", "coverage", ".turbo", ".cache",
    "__pycache__", ".git", ".hg", ".svn",
}
def is_excluded_dir(name: str) -> bool:
    return (name in EXCLUDE_DIRS
            or name.startswith(".next")
            or name.startswith("dist")
            or name.endswith(".egg-info"))

EXCLUDE_FILE_EXT = {".tsbuildinfo", ".pyc", ".pyo"}
def is_excluded_file(p: Path) -> bool:
    n = p.name
    return (p.suffix.lower() in EXCLUDE_FILE_EXT
            or n.endswith(".map")
            or n in {"pnpm-lock.yaml.bak"})

def collect():
    out = []
    for root, dirs, files in os.walk(WS):
        dirs[:] = [d for d in dirs if not is_excluded_dir(d)]
        for fn in files:
            p = Path(root) / fn
            if is_excluded_file(p):
                continue
            try:
                rel = p.relative_to(WS).as_posix()
            except ValueError:
                continue
            out.append((p, rel))
    return sorted(out, key=lambda x: x[1])

def main():
    items = collect()
    total_bytes = sum(p.stat().st_size for p, _ in items)
    print(f"FILES_TO_PACK: {len(items)}")
    print(f"TOTAL_BYTES: {total_bytes} ({total_bytes/1024/1024:.2f} MiB)")
    if "--dry-run" in sys.argv:
        from collections import Counter
        c = Counter(Path(r).suffix.lower() or "(none)" for _, r in items)
        print("BY_EXT:", dict(c.most_common(20)))
        return

    # write zip with stored relative paths under GCOS_WORKSPACE_20261127/
    n = 0
    with zipfile.ZipFile(ZIP, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        for p, rel in items:
            z.write(p, arcname=f"GCOS_WORKSPACE_20261127/{rel}")
            n += 1
    zh = hashlib.sha256(ZIP.read_bytes()).hexdigest()
    print(f"ZIP: {ZIP}")
    print(f"ZIP_BYTES: {ZIP.stat().st_size}")
    print(f"ZIP_SHA256: {zh}")
    print(f"FILES_WRITTEN: {n}")

    # manifest
    lines = [
        "GCOS 全部源码审阅包 — 清单",
        f"生成时间: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}",
        "唯一权威源: E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127",
        f"打包文件数: {n}",
        f"源文件总字节: {total_bytes}",
        f"ZIP: {ZIP.name}",
        f"ZIP_SHA256: {zh}",
        "",
        "排除规则(可再生/依赖, 可用 pnpm install 与 next build 恢复):",
        "  node_modules, .pnpm, .next*, dist*, build, coverage, .turbo, .cache,",
        "  __pycache__, .git, *.tsbuildinfo, *.pyc, *.map",
        "",
        "包含: 全部 apps/packages/scripts/tests/infrastructure/baseline/D21 源码,",
        "      docs 全部报告与证据, 根配置(package.json/pnpm-lock/tsconfig/README 等),",
        "      migration SQL, 前端 tsx/css/html, 测试与运行脚本。",
        "",
        "说明: 这是完整可运行源码。恢复依赖与构建请在工作区执行:",
        "  pnpm install && pnpm build   (或按 README_START_HERE.md)",
        "",
        "文件清单(相对路径):",
    ]
    lines += [rel for _, rel in items]
    MANIFEST.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"MANIFEST: {MANIFEST}")

if __name__ == "__main__":
    main()
