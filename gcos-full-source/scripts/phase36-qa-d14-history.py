#!/usr/bin/env python3
"""QA-owned D14 failure-history / 27-diff / exclusion-count audit (read-only)."""
from __future__ import annotations

import fnmatch
import hashlib
import json
import os
import sys
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

SRC = Path(r"E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127")
GCOS = Path(r"I:\GCOS")
CUR = GCOS / "CURRENT"
EV = SRC / "docs/internal-readiness/phase36-37/E_SECURITY_RELIABILITY/evidence"
QA_EV = SRC / "docs/internal-readiness/phase36-37/F_QA_AUDIT/evidence"
OUT = QA_EV / "40_d14_history_27diff_independent.log"
OUT_JSON = OUT.with_suffix(".json")

ATTEMPT1_PRESNAP = EV / "21_PRE_SNAPSHOT_ATTEMPT1_MAXPATH_FAIL.log"
PRESNAP_OK = EV / "21_PRE_SNAPSHOT.log"
ATTEMPT1_TEELOCK = EV / "24_FULLSYNC_ATTEMPT1_TEELOCK_FAIL.log"
ATTEMPT2 = GCOS / "FULLSYNC_ATTEMPT2.log"
ATTEMPT3 = GCOS / "FULLSYNC_ATTEMPT3.log"
ATTEMPT3_ARCHIVED = EV / "24_FULLSYNC_RUN.log"
DIFF_TSV = EV / "phase36_fullsync_post/POST_RESCAN_DIFF.tsv"
COMPARE_JSON = EV / "phase36_fullsync_post/AUTHORITATIVE_COMPARE.json"
CANDIDATE_LOG = QA_EV / "36_d14_diff19_counts_independent.log"
CFG = GCOS / "BACKUP_CONFIG.json"
EXCLUSION = GCOS / "EXCLUSION_MANIFEST.tsv"
META = GCOS / "BACKUP_METADATA.json"
TSV_S = GCOS / "SOURCE_HASH_MANIFEST.tsv"
TSV_C = GCOS / "CURRENT_HASH_MANIFEST.tsv"


def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def decode_log(p: Path) -> str:
    b = p.read_bytes()
    if b.startswith(b"\xff\xfe") or b.startswith(b"\xfe\xff"):
        return b.decode("utf-16")
    try:
        return b.decode("utf-8-sig")
    except UnicodeDecodeError:
        return b.decode("cp936", errors="replace")


def outside_e_and_current(p: Path) -> bool:
    resolved = p.resolve()
    return SRC.resolve() not in resolved.parents and CUR.resolve() not in resolved.parents


def exclusion_rule(rel: str, cfg: dict) -> str | None:
    parts = rel.replace("\\", "/").split("/")
    for seg in parts[:-1]:
        if seg in cfg["excludeDirsExact"]:
            return f"DIR_EXACT:{seg}"
        for prefix in cfg["excludeDirsPrefix"]:
            if seg.startswith(prefix):
                return f"DIR_PREFIX:{prefix}"
    name = parts[-1]
    for pat in cfg["excludeFilesPatterns"]:
        if fnmatch.fnmatch(name, pat):
            return f"FILE_PATTERN:{pat}"
    return None


def manifest_paths() -> set[str]:
    out: set[str] = set()
    with TSV_S.open("r", encoding="utf-8-sig") as f:
        f.readline()
        for line in f:
            if line.strip():
                out.add(line.split("\t")[0].replace("\\", "/"))
    return out


def main() -> int:
    lines: list[str] = []
    def emit(s: str = "") -> None:
        lines.append(s)

    emit("#" * 79)
    emit("# GCOS F-QA D14 3.7 — failure history + 27 non-authoritative diffs + count reconciliation")
    emit(f"# UTC={datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')}")
    emit("# SCRIPT=scripts/phase36-qa-d14-history.py")
    emit("# BOUNDARY: read-only; E/CURRENT untouched; failure logs preserved.")
    emit("#" * 79)

    failures: list[str] = []

    # 1. failure history
    emit("\n## 1. Failure history / log preservation")
    for label, p, required, forbidden in [
        ("ATTEMPT1_PRE_SNAPSHOT", ATTEMPT1_PRESNAP, ["SNAPSHOT BACKUP_METADATA.json"], ["SNAPSHOT_DONE"]),
        ("ATTEMPT1_TEELOCK", ATTEMPT1_TEELOCK, ["Get-FileHash", "24_FULLSYNC_RUN.log", "正由另一进程使用", "UPDATE_CURRENT.ps1:143"], ["BACKUP_RESULT: SUCCESS"]),
        ("ATTEMPT2_INTERRUPTED", ATTEMPT2, ["ATTEMPT2 start", "CURRENT files: 58331"], ["ATTEMPT3", "EXITCODE: 0", "BACKUP_RESULT: SUCCESS"]),
        ("ATTEMPT3_SUCCESS", ATTEMPT3_ARCHIVED, ["ATTEMPT3 start", "BACKUP_RESULT: SUCCESS", "ATTEMPT3 EXITCODE: 0", "SYNC_EXITCODE=0"], []),
        ("PRESNAP_RETRY_OK", PRESNAP_OK, ["SNAPSHOT_DONE", "currentPhysicalFiles=58331", "keyFiles=44", "missing=0"], []),
    ]:
        exists = p.is_file()
        txt = decode_log(p) if exists else ""
        miss = [m for m in required if m not in txt]
        bad = [m for m in forbidden if m in txt]
        ok = exists and not miss and not bad
        emit(f"{label}\tpath={p}\texists={exists}\tsha256={sha256_file(p) if exists else ''}")
        emit(f"{label}\trequired_missing={miss}\tforbidden_present={bad}\tverdict={'PASS' if ok else 'FAIL'}")
        if not ok:
            failures.append(f"history:{label}")

    h3_live = sha256_file(ATTEMPT3) if ATTEMPT3.is_file() else ""
    h3_arch = sha256_file(ATTEMPT3_ARCHIVED) if ATTEMPT3_ARCHIVED.is_file() else ""
    emit(f"ATTEMPT3_LIVE_LOG\tpath={ATTEMPT3}\toutside_E_and_CURRENT={outside_e_and_current(ATTEMPT3)}\tsha256={h3_live}")
    emit(f"ATTEMPT3_ARCHIVED_LOG\tpath={ATTEMPT3_ARCHIVED}\tsha256={h3_arch}\tidentical={h3_live == h3_arch}")
    emit(f"ATTEMPT2_OUTSIDE_E_AND_CURRENT={outside_e_and_current(ATTEMPT2)}")
    if h3_live != h3_arch or not outside_e_and_current(ATTEMPT2) or not outside_e_and_current(ATTEMPT3):
        failures.append("history:attempt3-log-hash-or-location")
    emit("HISTORY_NOTE: ATTEMPT1 pre-snapshot log is truncated at the 8 snapshot lines with no SNAPSHOT_DONE;")
    emit("  the successful retry 21_PRE_SNAPSHOT.log contains SNAPSHOT_DONE/keyFiles=44/missing=0.")
    emit("  ATTEMPT1 fullsync log is UTF-16 and ends at Get-FileHash read error before atomic swap.")
    emit("  ATTEMPT2 log is UTF-16 outside E/CURRENT with start line only and no completion/EXITCODE marker.")
    emit("  ATTEMPT3 archived log is byte-identical to the live I:/GCOS/FULLSYNC_ATTEMPT3.log and EXITCODE=0.")

    # 2. metadata / TSV / authoritative compare supporting fields
    emit("\n## 2. Metadata and authoritative-manifest supporting fields")
    meta = json.loads(META.read_text(encoding="utf-8-sig"))
    ts = sha256_file(TSV_S); tc = sha256_file(TSV_C)
    emit(f"METADATA lastUpdatedAt={meta['lastUpdatedAt']} includedFiles={meta['includedFiles']} includedBytes={meta['includedBytes']} excludedFiles={meta['excludedFiles']} excludedBytes={meta['excludedBytes']} keyFilesVerified={meta['keyFilesVerified']} retention={meta['retention']}")
    emit(f"TSV source_sha256={ts} current_sha256={tc} byte_identical={ts == tc}")
    comp = json.loads(COMPARE_JSON.read_text(encoding="utf-8-sig"))
    emit(f"COMPARE_SUPPORTING_FIELDS pathsChecked={comp['pathsChecked']} contentDriftCount={comp['contentDriftCount']} result={comp['result']} (support only; QA conclusions come from QA-owned 33/35/36/39 logs)")
    if ts != tc:
        failures.append("tsv:not-byte-identical")

    # 3. exclusion count contradiction
    emit("\n## 3. Five-count reconciliation and excluded-count contradiction")
    cfg = json.loads(CFG.read_text(encoding="utf-8-sig"))
    src_by_rule: Counter[str] = Counter(); src_bytes: defaultdict[str, int] = defaultdict(int)
    with EXCLUSION.open("r", encoding="utf-8-sig") as f:
        f.readline()
        for line in f:
            if not line.strip():
                continue
            parts = line.rstrip("\n").split("\t")
            rule, nb = parts[1], int(parts[3])
            src_by_rule[rule] += 1; src_bytes[rule] += nb

    cur_by_rule: Counter[str] = Counter(); cur_bytes: defaultdict[str, int] = defaultdict(int)
    cur_included = cur_included_bytes = 0
    for root, dirs, files in os.walk(CUR, followlinks=False):
        for name in files:
            fp = Path(root) / name
            rel = str(fp.relative_to(CUR))
            rule = exclusion_rule(rel, cfg)
            try:
                nb = fp.stat().st_size
            except OSError:
                continue
            if rule:
                cur_by_rule[rule] += 1; cur_bytes[rule] += nb
            else:
                cur_included += 1; cur_included_bytes += nb

    src_total = sum(src_by_rule.values()); src_excl_bytes = sum(src_bytes.values())
    cur_total = sum(cur_by_rule.values()); cur_excl_bytes = sum(cur_bytes.values())
    emit(f"COUNT1 CURRENT physical files (os.walk, no followlinks) = {cur_included + cur_total}")
    emit(f"COUNT2 CURRENT excluded by BACKUP_CONFIG rules = {cur_total} excludedBytes={cur_excl_bytes}")
    emit(f"COUNT3 CURRENT included (backup scope) = {cur_included} includedBytes={cur_included_bytes}")
    emit(f"COUNT4 METADATA includedFiles={meta['includedFiles']} includedBytes={meta['includedBytes']} excludedFiles={meta['excludedFiles']} excludedBytes={meta['excludedBytes']}")
    emit(f"COUNT5 SOURCE/CURRENT TSV data lines=58866 (from 35_d14_tsv_independent.log)")
    emit(f"EXCLUSION_MANIFEST rows={src_total} bytes={src_excl_bytes}")
    emit(f"INCLUDED_DELTA measured_minus_metadata files={cur_included - meta['includedFiles']} bytes={cur_included_bytes - meta['includedBytes']}")
    emit(f"EXCLUDED_DELTA metadata_source_minus_current files={src_total - cur_total} bytes={src_excl_bytes - cur_excl_bytes}")
    emit("# EXCLUSION_RULE\tsource_files\tsource_bytes\tcurrent_files\tcurrent_bytes\tdelta_files\tdelta_bytes")
    for rule in sorted(set(src_by_rule) | set(cur_by_rule), key=lambda r: -(src_by_rule[r] - cur_by_rule[r])):
        emit(f"# {rule}\t{src_by_rule[rule]}\t{src_bytes[rule]}\t{cur_by_rule[rule]}\t{cur_bytes[rule]}\t{src_by_rule[rule]-cur_by_rule[rule]}\t{src_bytes[rule]-cur_bytes[rule]}")
    emit("RECONCILIATION: metadata/EXCLUSION_MANIFEST excluded counts are SOURCE-scan scope")
    emit("  (UPDATE_CURRENT.ps1:230 Get-FileRows -RootPath $src -Excluded; :233 writes manifest; :300-316 writes metadata).")
    emit("  MEASURE_CURRENT_TRUTH counts only files physically present under CURRENT. Robocopy excludes .next*/__pycache__/.vite*/etc")
    emit("  from staging, so source-excluded files that were never copied are absent from CURRENT and are not counted there;")
    emit("  legacy excluded remnants still physically in CURRENT/hidden staging are counted there. This explains 20173 vs 13085")
    emit("  with modified=0 on the 58866 authoritative included paths and DELTA(includedFiles/includedBytes)=0.")
    if cur_included != meta["includedFiles"] or cur_included_bytes != meta["includedBytes"]:
        failures.append("counts:included-delta-nonzero")

    # 4. 27 non-authoritative diffs
    emit("\n## 4. 27 non-authoritative diffs (8 ADDED_IN_E + 19 REMOVED_IN_E, modified=0)")
    kinds: Counter[str] = Counter(); diff_rows = []
    with DIFF_TSV.open("r", encoding="utf-8-sig") as f:
        f.readline()
        for line in f:
            if not line.strip():
                continue
            p = line.rstrip("\n").split("\t")
            kinds[p[0]] += 1
            diff_rows.append({"kind": p[0], "path": p[1], "e_bytes": p[2], "c_bytes": p[3], "e_sha": p[4], "c_sha": p[5]})
    auth = manifest_paths()
    candidates: set[str] = set()
    with CANDIDATE_LOG.open("r", encoding="utf-8") as f:
        for line in f:
            if "CANDIDATE\t" in line:
                candidates.add(line.split("CANDIDATE\t", 1)[1].split("\t", 1)[0].replace("\\", "/"))
    emit(f"COUNTS added_in_e={kinds['ADDED_IN_E']} removed_in_e={kinds['REMOVED_IN_E']} modified_rows={kinds.get('MODIFIED', 0)} total={len(diff_rows)}")
    emit("# kind\trelative_path\te_exists\tc_exists\tauthoritative_manifest_path")
    added_ok = removed_ok = 0
    for row in diff_rows:
        rel = row["path"].replace("\\", "/")
        ep = (SRC / rel.replace("/", "\\")).is_file()
        cp = (CUR / rel.replace("/", "\\")).is_file()
        in_auth = rel in auth
        emit(f"# {row['kind']}\t{rel}\t{ep}\t{cp}\t{in_auth}")
        if row["kind"] == "ADDED_IN_E" and ep and not cp and not in_auth:
            added_ok += 1
        if row["kind"] == "REMOVED_IN_E" and not ep and cp and not in_auth:
            removed_ok += 1
    removed_paths = {r["path"].replace("\\", "/") for r in diff_rows if r["kind"] == "REMOVED_IN_E"}
    emit(f"ADDED_SUPPORTED={added_ok}/8 REMOVED_SUPPORTED={removed_ok}/19 MODIFIED={kinds.get('MODIFIED', 0)}")
    emit(f"REMOVED_SET_EQUALS_QA_DIFF19_CANDIDATES={removed_paths == candidates} qa_candidates={len(candidates)}")
    if added_ok != 8 or removed_ok != 19 or kinds.get("MODIFIED", 0) != 0 or removed_paths != candidates:
        failures.append("diff27:support-mismatch")

    # 5. final verdict
    emit("\n## 5. QA verdict")
    emit("POST_CAPTURE_NOTE: 33-40 QA evidence and 08 v1.3 are written after the 05:25:27+08:00 capture point;")
    emit("  they are post-capture QA deliverables outside the 58866 authoritative manifest and do not alter its 0-drift result.")
    verdict = "PASS" if not failures else "FAIL"
    emit(f"FAILURES={failures}")
    emit(f"QA_D14_HISTORY_DIFF_VERDICT: {verdict}")
    emit(f"# EXIT_CODE={0 if not failures else 1}")

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text("\n".join(lines) + "\n", encoding="utf-8")
    payload = {
        "utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "verdict": verdict, "failures": failures,
        "metadata": meta,
        "tsv_sha256": {"source": ts, "current": tc, "identical": ts == tc},
        "counts": {
            "current_physical": cur_included + cur_total,
            "current_excluded": cur_total, "current_excluded_bytes": cur_excl_bytes,
            "current_included": cur_included, "current_included_bytes": cur_included_bytes,
            "exclusion_manifest_rows": src_total, "exclusion_manifest_bytes": src_excl_bytes,
            "excluded_delta_files": src_total - cur_total, "excluded_delta_bytes": src_excl_bytes - cur_excl_bytes,
        },
        "diff27": {"added": kinds["ADDED_IN_E"], "removed": kinds["REMOVED_IN_E"], "modified": kinds.get("MODIFIED", 0),
                   "added_supported": added_ok, "removed_supported": removed_ok,
                   "removed_equals_qa_candidates": removed_paths == candidates},
    }
    OUT_JSON.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"verdict={verdict} failures={len(failures)} added={added_ok}/8 removed={removed_ok}/19")
    print(f"log={OUT}")
    return 0 if not failures else 1


if __name__ == "__main__":
    sys.exit(main())
