# -*- coding: utf-8 -*-
"""Round 9: 按 ERRATA-001 修订决策表 CSV 的 D23-A 行。仅改文本字段，不改结构。"""
import csv, io, os, time, hashlib

BASE = os.path.dirname(os.path.abspath(__file__))
CSV = os.path.join(BASE, "GCOS_MVP05_S2_CREDENTIAL_D21_D24_DECISION_TABLE_001.csv")


def robust_write(path, data: bytes):
    last = None
    for i in range(6):
        try:
            with open(path, "wb") as f:
                f.write(data)
            return
        except PermissionError as e:
            last = e
            time.sleep(0.4 * (i + 1))
    # 退路：就地截断
    with open(path, "r+b") as f:
        f.seek(0)
        f.write(data)
        f.truncate()


MECH = (
    "GCOS_LOCK_DB 与 GCOS_LOCK_KEY 均为代码常量（Key 须非负，0<=key<=2^63-1）；"
    "连接后断言 current_database()；持锁期间用 pg_locks 断言【locktype='advisory' AND objsubid=1 "
    "AND database=(SELECT oid FROM pg_database WHERE datname=current_database()) "
    "AND pid=pg_backend_pid() AND granted AND mode='ExclusiveLock' "
    "AND classid::bigint=((:key>>32)&4294967295) AND objid::bigint=(:key&4294967295)】计数=1；"
    "取锁次数=1 改由释放期证明（pg_advisory_unlock 返回 true 且解锁后同一计数=0）；禁止连接池"
)

CLAUSE = (
    "八项规定（第 6/7 项按 ERRATA-001 修订）："
    "①固定 GCOS_LOCK_DB 代码常量（建议 gcos_mvp05_s2_test）；"
    "②固定 64 位整数 GCOS_LOCK_KEY 代码常量，签署时须为非负（0<=key<=2^63-1）；"
    "③禁止 env/CLI/运行时覆盖；④各执行端必须连同一锁库；⑤连接后断言 current_database()；"
    "⑥锁存在性断言须含 objsubid=1（区分 bigint 形式与两 int 形式，后者 objsubid=2）、"
    "mode='ExclusiveLock'（排除共享锁）、database OID、pid、granted、locktype='advisory'，"
    "并以 classid/objid 分别匹配 Key 高/低 32 位（分半比较，显式括号，不用 int8 左移重组以避免溢出依赖）；"
    "⑦取锁次数严格为 1 的要求保留，但证明方式移至释放期：pg_advisory_unlock(key) 返回 true 且解锁后计数=0，"
    "任一不符即 S6/exit 6，不得循环解锁；"
    "⑧禁止连接池（直连并设 application_name）；"
    "另须写入能力边界（该断言只证明本会话持有指定库中指定 Key 的排他会话级 advisory 锁，"
    "不能证明不遵守协议的写入者不存在；库级隔离不覆盖集群级角色对象）"
)


def main():
    with open(CSV, "r", encoding="utf-8-sig", newline="") as f:
        rows = list(csv.reader(f))
    hdr = rows[0]
    idx = {h: i for i, h in enumerate(hdr)}
    n_before = len(rows)
    cols_before = {len(r) for r in rows}

    hit = 0
    for r in rows[1:]:
        if r[idx["decision_id"]] == "D-23" and r[idx["option_id"]] == "D23-A":
            r[idx["mechanism_summary"]] = MECH
            r[idx["required_clause_changes"]] = CLAUSE
            r[idx["residual_risk"]] = (
                "R-45（库级隔离不可消除）；E-1/E-2/E-3 已由 ERRATA-001 修正，残留："
                "unlock 返回 true 等价于计数归零属 L-D（待实施期实测）"
            )
            hit += 1

    assert hit == 1, f"D23-A 命中数应为 1，实际 {hit}"

    buf = io.StringIO()
    w = csv.writer(buf, quoting=csv.QUOTE_MINIMAL, lineterminator="\r\n")
    w.writerows(rows)
    data = buf.getvalue().encode("utf-8-sig")
    robust_write(CSV, data)

    # 回读校验
    with open(CSV, "r", encoding="utf-8-sig", newline="") as f:
        back = list(csv.reader(f))
    assert len(back) == n_before, f"行数变化 {n_before} -> {len(back)}"
    assert {len(r) for r in back} == cols_before, f"列数变化 {cols_before} -> {{len(r) for r in back}}"
    d23a = [r for r in back[1:] if r[0] == "D-23" and r[2] == "D23-A"][0]
    assert "objsubid=1" in d23a[idx["mechanism_summary"]]
    assert "ERRATA-001" in d23a[idx["required_clause_changes"]]
    assert d23a[idx["founder_signature"]] == "", "签署栏必须为空"
    assert d23a[idx["current_status"]] == "PENDING FOUNDER DECISION"

    sha = hashlib.sha256(data).hexdigest()
    print("ROWS      =", len(back) - 1, "+1 header =", len(back))
    print("COLS      =", cols_before)
    print("D23-A     = UPDATED (mechanism_summary / required_clause_changes / residual_risk)")
    print("SIG EMPTY = OK ; STATUS = PENDING FOUNDER DECISION")
    print("BYTES     =", len(data))
    print("SHA256    =", sha.upper())


if __name__ == "__main__":
    main()
