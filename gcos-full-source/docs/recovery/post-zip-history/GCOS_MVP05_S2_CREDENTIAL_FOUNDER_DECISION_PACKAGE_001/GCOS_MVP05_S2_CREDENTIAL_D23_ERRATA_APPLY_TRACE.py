# -*- coding: utf-8 -*-
"""Round 9b: 修订缺陷追踪表 D-3 行的 required_revision，使其与 ERRATA-001 一致。"""
import csv, io, os, time, hashlib

BASE = os.path.dirname(os.path.abspath(__file__))
P = os.path.join(BASE, "GCOS_MVP05_S2_CREDENTIAL_DEFECT_TRACEABILITY_001.csv")


def robust_write(path, data: bytes):
    for i in range(6):
        try:
            with open(path, "wb") as f:
                f.write(data)
            return
        except PermissionError:
            time.sleep(0.4 * (i + 1))
    with open(path, "r+b") as f:
        f.seek(0)
        f.write(data)
        f.truncate()


NEW = (
    "固定 GCOS_LOCK_DB 与 GCOS_LOCK_KEY 为编译期常量（Key 须非负）；current_database() 断言；"
    "pg_locks 核验按 ERRATA-001 执行（locktype='advisory' AND objsubid=1 AND database OID "
    "AND pid=pg_backend_pid() AND granted AND mode='ExclusiveLock' AND classid/objid 分半匹配 Key 高/低 32 位）；"
    "取锁次数=1 由释放期证明（pg_advisory_unlock 返回 true + 解锁后计数=0）；禁止连接池"
)


def main():
    rows = list(csv.reader(open(P, encoding="utf-8-sig", newline="")))
    hdr = rows[0]
    idx = {h: i for i, h in enumerate(hdr)}
    n_before, cols_before = len(rows), {len(r) for r in rows}
    hit = 0
    for r in rows[1:]:
        if r[idx["item_id"]] == "D-3":
            r[idx["required_revision"]] = NEW
            hit += 1
    assert hit == 1, f"D-3 命中数={hit}"

    buf = io.StringIO()
    csv.writer(buf, quoting=csv.QUOTE_MINIMAL, lineterminator="\r\n").writerows(rows)
    data = buf.getvalue().encode("utf-8-sig")
    robust_write(P, data)

    back = list(csv.reader(open(P, encoding="utf-8-sig", newline="")))
    assert len(back) == n_before and {len(r) for r in back} == cols_before
    d3 = [r for r in back[1:] if r[0] == "D-3"][0]
    assert "ERRATA-001" in d3[idx["required_revision"]]
    assert d3[idx["status"]] == "PENDING"
    print("ROWS", len(back) - 1, "COLS", cols_before)
    print("D-3 UPDATED ; STATUS =", d3[idx["status"]])
    print("BYTES", len(data))
    print("SHA256", hashlib.sha256(data).hexdigest().upper())


if __name__ == "__main__":
    main()
