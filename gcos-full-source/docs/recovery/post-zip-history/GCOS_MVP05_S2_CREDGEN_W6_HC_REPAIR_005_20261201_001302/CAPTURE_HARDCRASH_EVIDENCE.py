"""生成并保存硬崩溃现场原始磁盘字节与 SHA，供 REPAIR005 交付物使用。"""
from __future__ import annotations

import hashlib
import json
import pathlib
import shutil
import subprocess
import sys
import tempfile

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[3]
WORKER = ROOT / "tests" / "credgen" / "hardcrash_worker.py"


def sha(path: pathlib.Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest().upper()


def main():
    import time
    root = pathlib.Path(tempfile.mkdtemp(prefix="evidence_hardcrash_"))
    effects = HERE / ("hardcrash_effects_" + str(int(time.time())) + ".json")
    proc = subprocess.run(
        [sys.executable, str(WORKER), "--mode", "rotate-crash",
         "--dir", str(root), "--effects", str(effects)],
        capture_output=True, text=True, timeout=60,
    )
    print(f"worker_exit={proc.returncode}")

    import time
    snap = HERE / ("hardcrash_scene_bytes_" + str(int(time.time())))
    snap.mkdir(parents=True, exist_ok=True)
    rows = []
    for p in sorted(root.rglob("*")):
        if p.is_file():
            rel = p.relative_to(root).as_posix()
            dst = snap / rel
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(p, dst)
            rows.append({"relative_path": rel, "sha256": sha(p), "bytes": p.stat().st_size})

    manifest_path = HERE / ("HARDCRASH_SCENE_MANIFEST_" + str(int(time.time())) + ".csv")
    with manifest_path.open("w", encoding="utf-8", newline="") as fh:
        import csv
        w = csv.DictWriter(fh, fieldnames=["relative_path", "sha256", "bytes"])
        w.writeheader()
        w.writerows(rows)

    j = json.loads((root / "journal.json").read_text(encoding="utf-8"))
    e = json.loads((root / "recovery.json").read_text(encoding="utf-8"))
    summary = {
        "worker_exit": proc.returncode,
        "op": j["op"],
        "journal_phase": j["phase"],
        "journal_publish_state": j["publish_state"],
        "evidence_publish_state": e["publish_state"],
        "evidence_published": e["published"],
        "files": len(rows),
        "scene_root_note": "现场在独立临时目录生成；原始字节已复制到 hardcrash_scene_bytes 保存，"
                           "恢复测试在同一原始目录原地执行，不使用复制目录制造恢复现场。",
    }
    (HERE / ("HARDCRASH_SCENE_SUMMARY_" + str(int(time.time())) + ".json")).write_text(
        json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    shutil.rmtree(root, ignore_errors=True)


if __name__ == "__main__":
    main()
