# F组 03 — 数据库审计（基线轮）

- DOC_ID: `F_QA_AUDIT/03_DATABASE_AUDIT`
- VERSION: `v1.0-BASELINE`
- GENERATED_AT: `2026-12-13T15:34Z`
- OWNER: `qa-lead`
- 环境：隔离 PG16.6 容器 `gcos-phase33-migverify-pg16`（scratch DB `gcos_full_mig_verify_009`）与 `gcos-mvp05-s2-pg16-test`（隔离库）。**均非生产**；未触碰权威 migration ledger。

---

## 1. 迁移审计（D6）

- 执行器：`scripts/phase33_isolated_verify.sh`（只读权威 migration 源文件，在 scratch DB 应用）。
- 结果：MIGRATIONS_APPLIED=56，MIG_FAIL=0；检查项 PASS=42 / FAIL=0。
- 迁移顺序约束已验证：0013 base 先于 patch；0014a guard fix 先于 0014；harness 角色 gcos_test_app 集群级 bootstrap（NOLOGIN NOBYPASSRLS）。
- 幂等：0052 Up→Down→Re-Up 均通过；0053 Down 恢复 5 态 CHECK、Re-Up 恢复 8 态 CHECK。
- verify-clean：scratch DB `gcos_full_mig_verify_009` 结束时 drop，零残留。
- 原始日志：`evidence/baseline_20261213_pg16_rls_crosstenant.log`，SHA256 `f0aba4fdf222e90d7a7d74b77aebc4e0c5cf115f5d1f2029b855126dc0d51935`。

## 2. RLS 审计（D7）

| 检查项 | 结果 | 证据（日志原文） |
|---|---|---|
| 租户范围表 FORCE ROW LEVEL SECURITY | PASS | 迁移应用后 RLS 快照断言通过 |
| gcos_app 无 BYPASSRLS | PASS | 角色属性检查通过 |
| 仅 migadmin(admin) 具备 bypass 用于管理 | PASS | 角色图检查通过 |
| fee_snapshot PLATFORM 分支 dual-GUC fail-closed | PASS | 无 GUC/仅 scope/仅 actor → 0 行；双 GUC → 可见(1) |
| gcos_app 双 GUC INSERT 成功 / 缺一被拒 | PASS | rows=2 / REJECTED |
| fee_snapshot append-only（gcos_app 无 UPDATE/DELETE） | PASS | grant 审计通过 |
| 0053 merchant_subscription / _event FORCE RLS | PASS | 两表 FORCE 断言通过 |

> 历史独立审计曾指出 `buyer_identity_link`/`ops_ticket`/`ops_dispute` 未 FORCE、`public.identity_entity` MISSING。本轮 phase33 验证脚本覆盖的是其核心迁移集（0001–0053 中相关表），未逐表重新快照这三张历史风险表；列为终审待补项（见 §5），不声称已修复。

## 3. 跨租户负向审计（D8）

- fee_snapshot：tenant A 看 B 0 行、tenant B 看 A 0 行（PASS）。
- 0053 订阅：tenant B 看 A 0 行订阅（PASS）。
- D5 真实 PG 集成：WebsiteService 跨租户 lookup 返回 not found、跨租户 product ID 被拒（PASS，日志逐条 ✓）。
- 结论：核心租户边界在多表上 fail-closed，未发现跨租户数据泄露。

## 4. 真实 PG 集成审计（D5/D5b）

- AuthService：注册 + 租户 + OWNER 原子创建、logout 撤销会话（真实 PG + RLS enforced）。
- PLATFORM_OWNER：20 轮并发唯一胜出、revoke 后失效（独立进程，真实 PG）。
- unified-postgres（subscription/usage/incident）：8/8 PASS（隔离库 gcos_phase8_e2e_pg16_rt_001，重试后）。

## 5. 缺口与待补（终审项）

1. 历史风险表 RLS 快照未逐表复核（buyer_identity_link / ops_ticket / ops_dispute / identity_entity）——待 A组 #8 完成后终审补测。
2. D10 buyer runtime 夹具 `gcos_buyer_rt_006` 缺 0030 schema（DEF-001）——待 B组修复夹具后复跑。
3. 生产 DB 证据：NOT_AVAILABLE（未授权，不声称）。

---

*所有结论可追溯至 evidence/ 原始日志 SHA-256。隔离环境证据不等同生产环境。*
