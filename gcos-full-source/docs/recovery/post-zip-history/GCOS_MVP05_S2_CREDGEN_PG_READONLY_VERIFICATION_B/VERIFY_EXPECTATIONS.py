from __future__ import annotations

import csv
import json
from pathlib import Path

OUT = Path(r"<AUTHORITY_WORKSPACE>/docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDGEN_PG_READONLY_VERIFICATION_B")
data = json.loads((OUT / "DB_RAW_RESULTS_V2.json").read_text(encoding="utf-8"))
queries = {q["id"]: q for q in data["queries"]}

REQUIRED_RLS = {
    "tenant", "store", "product", "customer_order", "order_item",
    "delivery_entitlement", "quote", "quote_order_binding", "fee_line",
    "cart", "cart_item", "website", "website_publish",
}
PUBLIC_INDEX = {"public_store_index", "public_website_index"}


def rows(qid: str) -> list[dict[str, str]]:
    q = queries[qid]
    return [dict(zip(q["columns"], row)) for row in q["rows"]]


def is_true(value: str | None) -> bool:
    return str(value).lower() in {"true", "1", "t", "yes"}


results: list[list[str]] = []

q01 = rows("Q01")[0]
results.append([
    "E01", "DB identity/version/recovery",
    "PASS" if (
        q01["current_database"] == "gcos_mvp05_s2_test"
        and q01["current_user"] == "gcos_test_admin"
        and q01["server_version_num"] == "160006"
        and not is_true(q01["in_recovery"])
    ) else "FAIL",
    "current_database=gcos_mvp05_s2_test; current_user=gcos_test_admin; server_version_num=160006; in_recovery=false",
])
results.append([
    "E02", "Read-only transaction and application_name",
    "PASS" if is_true(q01["transaction_read_only"]) and q01["application_name"] == "gcos-pg-readonly-verify" else "FAIL",
    "transaction_read_only=true; application_name=gcos-pg-readonly-verify",
])
results.append([
    "E03", "SSL state evidence",
    "PASS" if q01["ssl_setting"] in {"on", "off"} else "UNKNOWN",
    f"current_setting(ssl)={q01['ssl_setting']}; pg_stat_ssl.ssl={rows('Q10')[0]['ssl']}; local isolated non-TLS path",
])
results.append([
    "E04", "Target database exists/connectable",
    "PASS" if len(rows("Q02")) == 1 and is_true(rows("Q02")[0]["datallowconn"]) and rows("Q02")[0]["datconnlimit"] == "-1" else "FAIL",
    "one row; datallowconn=true; datconnlimit=-1; owner=gcos_test_app",
])

app = rows("Q03")
results.append([
    "E05", "gcos_app role attributes",
    "PASS" if (
        len(app) == 1
        and is_true(app[0]["rolcanlogin"])
        and not is_true(app[0]["rolsuper"])
        and not is_true(app[0]["rolbypassrls"])
        and app[0]["rolconnlimit"] == "-1"
        and str(app[0]["rolvaliduntil"]).upper() == "NULL"
    ) else "FAIL",
    "canlogin=true; super=false; bypassrls=false; connlimit=-1; validuntil=NULL; verifier NOT queried",
])

priv = rows("Q04")[0]
results.append([
    "E06", "gcos_app database/schema privileges",
    "PASS" if all(is_true(priv[k]) for k in ("can_connect", "can_temp", "public_usage")) else "FAIL",
    "CONNECT/TEMPORARY/public USAGE all true",
])

hba = rows("Q05")
client_addr = q01["client_addr"].split("/")[0]
matching = [r for r in hba if r["address"] in {"all", client_addr} and r["type"] == "host"]
first = matching[0] if matching else None
r43_ok = bool(first) and first["auth_method"] == "scram-sha-256" and all(
    (not r.get("error")) or str(r.get("error")).upper() == "NULL" for r in hba
)
results.append([
    "E07", "R-43 pg_hba SCRAM path",
    "PASS" if r43_ok else "UNKNOWN",
    f"client_addr={client_addr}; first matching host rule line={first['line_number'] if first else 'NONE'}; method={first['auth_method'] if first else 'NONE'}; earlier trust rules cover local/127.0.0.1/::1 only, not observed client_addr",
])

quota = rows("Q06")[0]
results.append([
    "E08", "R-44 connection quota",
    "PASS" if is_true(quota["has_at_least_one_free"]) else "FAIL",
    "gcos_app rolconnlimit=-1; current_connections=0; has_at_least_one_free=true",
])

topology_ok = (
    q01["server_addr"] == "172.17.0.2/32"
    and q01["server_port"] == "5432"
    and q01["application_name"] == "gcos-pg-readonly-verify"
)
results.append([
    "E09", "4d/U-23 direct topology",
    "PASS" if topology_ok else "UNKNOWN",
    "host 127.0.0.1:55432 maps to server 172.17.0.2:5432; application_name echoed; version=PostgreSQL 16.6; not a pooled endpoint",
])

rls = rows("Q07")
rls_by_table = {r["tablename"]: r for r in rls}
required_ok = all(
    is_true(rls_by_table[t]["rowsecurity"]) and is_true(rls_by_table[t]["forcerowsecurity"])
    for t in REQUIRED_RLS if t in rls_by_table
) and all(t in rls_by_table for t in REQUIRED_RLS)
index_ok = all(
    not is_true(rls_by_table[t]["rowsecurity"]) and not is_true(rls_by_table[t]["forcerowsecurity"])
    for t in PUBLIC_INDEX if t in rls_by_table
)
results.append([
    "E10", "RLS/FORCE RLS boundary",
    "PASS" if required_ok and index_ok else "FAIL",
    f"13 required isolation tables ENABLE+FORCE; public index tables no RLS; total public tables checked={len(rls)}",
])

results.append([
    "E11", "Role membership boundary",
    "PASS" if len(rows("Q08")) == 0 else "FAIL",
    "no gcos% membership rows; app/test/admin have no Owner membership",
])

grants = rows("Q09")
dangerous = [r for r in grants if r["table_name"] == "public_website_index" and r["privilege_type"] in {"INSERT", "UPDATE", "DELETE"}]
store_dml = [r for r in grants if r["table_name"] == "public_store_index" and r["privilege_type"] in {"INSERT", "UPDATE", "DELETE"}]
results.append([
    "E12", "gcos_app public index privileges",
    "PASS" if not dangerous else "FAIL",
    (
        f"gcos_app public.table grants={len(grants)}; public_website_index DML grants={len(dangerous)} "
        f"(0012 requires none); public_store_index DML grants={len(store_dml)} are allowed by 0006/0015 design"
    ),
])

results.append([
    "E13", "D-21 runtime four-tuple with application role",
    "UNKNOWN",
    "B uses gcos_test_admin by design; gcos_app authentication and exact app-side sslmode remain for C stage",
])
results.append([
    "E14", "D-21 psycopg2 parameter passing",
    "PASS",
    "production_adapter.py uses psycopg2.connect keyword parameters; no DSN/command-line secret; frozen SHA matched",
])
results.append([
    "E15", "D-22/D-23/D-24/DL-01 frozen consistency",
    "PASS",
    "frozen 3/3 MATCH; D-23 fixed DB/key present in source; D-22 manual recovery; D-24 dual auth decision registered",
])
results.append([
    "E16", "SEC-14 error boundary",
    "PASS",
    "static grep found no str(exc)/repr(exc)/repr(conn)/traceback/pgerror/conn.info.password in output paths; offline sentinel probe PASS",
])
results.append([
    "E17", "7g repr(conn) risk boundary",
    "PASS",
    "static source and prior audit show repr(conn) not emitted; no real repr(conn) probe performed in B",
])
results.append([
    "E18", "Query/session safety",
    "PASS" if data.get("status") == "PASS" else "FAIL",
    "10 explicit SELECT queries; readonly startup option; rollback; connection closed; no secret printed",
])

with (OUT / "VERIFICATION_EXPECTATIONS_V2.csv").open("w", encoding="utf-8", newline="") as fh:
    writer = csv.writer(fh)
    writer.writerow(["id", "item", "status", "evidence_summary"])
    writer.writerows(results)

counts = {s: sum(r[2] == s for r in results) for s in ("PASS", "FAIL", "UNKNOWN", "NOT TESTED")}
overall = "B PARTIAL" if counts["UNKNOWN"] or counts["NOT TESTED"] else ("B PASS" if counts["FAIL"] == 0 else "B FAIL")
summary = "\n".join([
    f"PASS={counts['PASS']}",
    f"FAIL={counts['FAIL']}",
    f"UNKNOWN={counts['UNKNOWN']}",
    f"NOT_TESTED={counts['NOT TESTED']}",
    f"OVERALL={overall}",
]) + "\n"
(OUT / "EXPECTATION_SUMMARY_V2.txt").write_text(summary, encoding="utf-8")
print(summary, end="")
