# documented exception 审计：ops_outbox_entry 无 tenant_id（platform-intent）

UTC: 2026-12-13T15:38Z
AUDITOR: qa-lead（独立）
授权来源: team-lead 要求审计该 documented exception；前提边界 = 无 tenant PII + DEFINDER + fencing + dedupe + 无 UPDATE/DELETE grant。
方法: 源码静态（0031/0032 迁移）+ 运行时只读审计（隔离库 gcos_full_mig_verify_008 @ gcos-migverify-pg16:55433）。**未修改任何对象。**

## 边界逐项核验

| # | 前提 | 源码证据 | 运行时证据（55433） | 判定 |
|---|---|---|---|---|
| 1 | 无 tenant PII | 0031:21-39 列定义：id, dedupe_key, scope, principal_id, type, title, body, source_id, status, attempts, last_error, lease_owner, lease_until_ms, generation, created_at, updated_at。无 email/phone/address/name/PAN/KYB 列；comment 明确 "Internal-only notification outbox. NOOP delivery; No real external send."（0031:45-46） | 实际列集合与源码一致；`tenant_id` 列数=0 | 满足 |
| 2 | DEFINDER | 0031:54 起 `gcos_ops_outbox_claim()` SECURITY DEFINER；0031:96 起 `gcos_ops_outbox_mark()` SECURITY DEFINER；均 `SET search_path=pg_catalog,public`，REVOKE from PUBLIC、仅 GRANT EXECUTE to gcos_app | `gcos_ops_outbox_claim:prosecdef=true`、`gcos_ops_outbox_mark:prosecdef=true` | 满足 |
| 3 | fencing | claim：`FOR UPDATE SKIP LOCKED` + `generation = generation+1` 单调递增（0031:68-77）；mark：`IF v_row.lease_owner IS DISTINCT FROM p_owner THEN RAISE OPS_OUTBOX_MARK_FENCED`（0031:107-110），陈旧 worker 不可覆写状态 | 函数定义随迁移落库（prosecdef 检查同批）；语义由源码确认 | 满足 |
| 4 | dedupe | `dedupe_key TEXT NOT NULL UNIQUE`（0031:23） | 运行时列含 dedupe_key；唯一约束随迁移 DDL | 满足 |
| 5 | 无 UPDATE/DELETE grant | 0031:48-49 `REVOKE ALL ... FROM PUBLIC; GRANT SELECT, INSERT ... TO gcos_app`；0031:50-51 注释明确 lifecycle 仅经 DEFINER、无直接 UPDATE grant | gcos_app 表级 grants = `INSERT,SELECT`（无 UPDATE/DELETE） | 满足 |

## 补充观察

- `relrowsecurity=false, relforcerls=false`（无 RLS）。这与 exception 的 platform-intent 性质一致：该表本身无 tenant_id，靠 scope/principal_id 与服务端逻辑约束，不依赖 RLS。但正因无 RLS，边界完全依赖上述 5 条前提；任一前提被破坏（如未来加入 tenant PII 列或给 gcos_app 直接 UPDATE），exception 即失效。
- body/title 为自由文本：需应用层保证不写入 tenant PII。本机审计未检查运行期写入内容（隔离库内无真实数据，NOOP delivery）。
- 0032 明确 ops_dispute buyer 行同样无 tenant_id，以 buyer_ref+scope 约束；属同类 documented exception 模式，不在本次专项授权范围。

## 结论

```
OPS_OUTBOX_NO_TENANT_ID_EXCEPTION: BOUNDARIES_SATISFIED
conditions: no_tenant_pid=PASS, definder=PASS, fencing=PASS, dedupe=PASS, no_update_delete_grant=PASS
qualification: 边界成立以“body/title 不写入 tenant PII”为持续前提；属 application-level invariant，需终审抽查写入路径。
```

该 exception 在当前源码与隔离运行态下满足 team-lead 设定的全部前提，不构成缺陷。
