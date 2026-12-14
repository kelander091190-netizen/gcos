#!/usr/bin/env python3
"""GCOS SECURITY DEFINER 表权限缺口审计（只读）

用途：批量发现"SECURITY DEFINER 函数的属主角色对函数体引用的表缺少所需权限"这一类缺陷。
典型实例：gcos_platform_owner_revoke 属主 gcos_ops_definer 对 platform_session 只有 UPDATE，
函数体却执行 `UPDATE platform_session ... WHERE user_id = ...`，PostgreSQL 要求 WHERE 列的
SELECT 权限，于是真实撤销必失败（DEF-OWNER-REVOKE-GRANT）。

设计原则：
  * 只读。全部语句为 SELECT；不执行迁移、不改授权、不写业务表。
  * 不做猜测。函数体引用表靠正则提取，动词靠关键字提取，权限用 has_table_privilege 实测。
  * 输出 CSV 供机器复核；退出码 0=无缺口，2=发现缺口，3=执行失败。

用法：
  python scripts/audit_definer_table_privileges_v1.py \
      --container gcos-mvp05-s2-pg16-test --user gcos_test_admin \
      --db gcos_owner_revoke_audit_003 --out docs/second-unified-implementation/GCOS_DEFINER_PRIVILEGE_AUDIT.csv
"""
from __future__ import annotations

import argparse
import csv
import subprocess
import sys

# 动词 -> 该语句对目标表要求的最小权限集合
VERB_PRIVS = {
    'SELECT': ('SELECT',),
    'INSERT': ('INSERT',),
    'UPDATE': ('UPDATE', 'SELECT'),   # UPDATE 的 SET 需 UPDATE，WHERE/RETURNING 需 SELECT
    'DELETE': ('DELETE', 'SELECT'),
}

SQL_TEMPLATE = r"""
WITH fns AS (
  SELECT p.oid,
         p.proname,
         pg_get_userbyid(p.proowner) AS owner_role,
         pg_get_function_identity_arguments(p.oid) AS identity_args,
         pg_get_functiondef(p.oid) AS body
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.prosecdef                      -- 只看 SECURITY DEFINER
),
verbs AS (
  SELECT 'SELECT' AS verb, '(?:from|join)\s+(?:public\.)?([a-z_][a-z0-9_]*)' AS pattern FROM fns LIMIT 0
),
refs AS (
  SELECT oid, proname, owner_role, identity_args, 'SELECT' AS verb,
         (regexp_matches(body, '(?:from|join)\s+(?:public\.)?([a-z_][a-z0-9_]*)', 'gi'))[1] AS tbl
  FROM fns
  UNION ALL
  SELECT oid, proname, owner_role, identity_args, 'UPDATE',
         (regexp_matches(body, 'update\s+(?:public\.)?([a-z_][a-z0-9_]*)', 'gi'))[1] FROM fns
  UNION ALL
  SELECT oid, proname, owner_role, identity_args, 'INSERT',
         (regexp_matches(body, 'insert\s+into\s+(?:public\.)?([a-z_][a-z0-9_]*)', 'gi'))[1] FROM fns
  UNION ALL
  SELECT oid, proname, owner_role, identity_args, 'DELETE',
         (regexp_matches(body, 'delete\s+from\s+(?:public\.)?([a-z_][a-z0-9_]*)', 'gi'))[1] FROM fns
),
resolved AS (
  SELECT DISTINCT r.proname, r.identity_args, r.owner_role, r.verb, c.relname AS table_name
  FROM refs r
  JOIN pg_class c ON c.relname = r.tbl AND c.relkind IN ('r','p','v','m')
  JOIN pg_namespace n2 ON n2.oid = c.relnamespace AND n2.nspname = 'public'
)
SELECT proname, identity_args, owner_role, verb, table_name,
       has_table_privilege(owner_role, 'public.'||quote_ident(table_name), 'SELECT') AS can_select,
       has_table_privilege(owner_role, 'public.'||quote_ident(table_name), 'INSERT') AS can_insert,
       has_table_privilege(owner_role, 'public.'||quote_ident(table_name), 'UPDATE') AS can_update,
       has_table_privilege(owner_role, 'public.'||quote_ident(table_name), 'DELETE') AS can_delete
FROM resolved
ORDER BY proname, table_name, verb;
"""


def run_sql(container: str, user: str, db: str, sql: str) -> list[list[str]]:
    proc = subprocess.run(
        ['docker', 'exec', '-i', container, 'psql', '-U', user, '-d', db, '-tAF|', '-f', '-'],
        input=sql.encode('utf-8'),
        capture_output=True,
    )
    if proc.returncode != 0:
        sys.stderr.write(proc.stderr.decode('utf-8', 'replace'))
        raise SystemExit(3)
    rows = []
    for line in proc.stdout.decode('utf-8', 'replace').splitlines():
        if line.strip():
            rows.append(line.split('|'))
    return rows


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--container', required=True)
    ap.add_argument('--user', required=True)
    ap.add_argument('--db', required=True)
    ap.add_argument('--out', required=True)
    a = ap.parse_args()

    rows = run_sql(a.container, a.user, a.db, SQL_TEMPLATE)

    header = ['function', 'identity_args', 'owner_role', 'verb', 'table_name',
              'has_select', 'has_insert', 'has_update', 'has_delete', 'verdict', 'missing_privileges']
    out_rows = []
    violations = 0
    for r in rows:
        fn, args, owner, verb, tbl, cs, ci, cu, cd = r
        have = {'SELECT': cs == 't', 'INSERT': ci == 't', 'UPDATE': cu == 't', 'DELETE': cd == 't'}
        missing = [p for p in VERB_PRIVS[verb] if not have[p]]
        if missing:
            violations += 1
            verdict = 'DEFECT_MISSING_PRIVILEGE'
        else:
            verdict = 'OK'
        out_rows.append([fn, args, owner, verb, tbl, cs, ci, cu, cd, verdict, ','.join(missing)])

    with open(a.out, 'w', encoding='utf-8', newline='') as fh:
        w = csv.writer(fh, lineterminator='\n')
        w.writerow(header)
        w.writerows(out_rows)

    print(f'definer-table pairs: {len(out_rows)}  violations: {violations}  -> {a.out}')
    for row in out_rows:
        if row[9] != 'OK':
            print(f'  DEFECT {row[0]}({row[1]}) -> {row[4]} needs {row[10]} (owner {row[2]})')
    return 0 if violations == 0 else 2


if __name__ == '__main__':
    raise SystemExit(main())
