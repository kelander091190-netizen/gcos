# F组 06 — 性能与可靠性独立审计（D13）

- DOC_ID: `F_QA_AUDIT/06_PERFORMANCE_AUDIT`
- VERSION: `v1.0`
- GENERATED_AT: `2026-12-14T00:16Z`
- OWNER: `qa-lead`（Independent QA Lead）
- 环境声明：隔离环境（本地 workspace + 隔离 PG16 `gcos-migverify-pg16`），Node v22.23.4，**非生产**，未连真实 Provider/资金/生产 DB。
- 独立性声明：加密基准由 QA 自写脚本独立复跑；DB 索引路径由 QA 在自建隔离库独立 EXPLAIN；不复用 E 组日志作为结论依据（仅作量级对照）。

---

## 1. D13 加密原语微基准（QA 独立复跑）

- 脚本由 QA 现场编写（非 E 组脚本复用），原始日志 `evidence/28_crypto_bench_independent.log`（SHA256 `978288d5ef057ee4ab5f3e1ad98ced479d282911874fc2e35d88d96be49425e9`）。

| 操作 | 样本 | 平均耗时 | 吞吐 |
|---|---:|---:|---:|
| scrypt(N=16384,keylen=64) | 200 | 51761 µs | ~19 ops/s |
| SHA-256(32B) hashToken | 100000 | 4.3 µs | ~232k ops/s |
| randomBytes(32) | 100000 | 2.1 µs | ~470k ops/s |
| AES-256-GCM 加密 32B | 50000 | 9.5 µs | ~105k ops/s |
| HMAC-SHA1(TOTP) | 100000 | 3.2 µs | ~313k ops/s |

- 结论：每请求热路径仅触及 SHA-256/HMAC（合计 <10µs），scrypt 仅低频凭据写入路径（~50ms/次，符合内存硬预期）。与 E 组报告量级一致（独立复跑，非照抄）。**PASS**。

## 2. D13 DB 高频查询访问路径（QA 独立 EXPLAIN ANALYZE）

- 在 QA 自建隔离库 `gcos_qa_e2e_verify`（TEMPLATE `gcos_full_mig_verify_008`，schema 齐全）独立执行，原始日志 `evidence/29_db_explain_independent.log`（SHA256 `8ff02ab7a70270dafe5d66b12e7ce7bec28464dc82c79553c19f21432ef346b7`）。

| 查询 | 访问路径 | Planning | Execution |
|---|---|---:|---:|
| product by tenant+status | `Index Scan product_tenant_store_idx`（无大表 Seq Scan） | 1.164 ms | 0.064 ms |
| customer_order by tenant | `Index Scan customer_order_tenant_created_idx` | 0.532 ms | 0.107 ms |
| quote by tenant+status | `Index Scan quote_idem_uq` | 0.423 ms | 0.037 ms |

- 结论：高频读路径正确使用索引，无全表扫描；执行亚毫秒级。**限制**：该 QA 克隆库为空 fixture（product/order/quote 均 0 行），此结果验证的是「索引访问路径正确」，**不构成大数据量负载/soak 基准**。如实标注，不夸大为压力测试 PASS。**PASS（索引路径正确性）**。

## 3. 可靠性 / 迁移完整性（QA 独立复跑）

- `evidence/23_db_verify_independent.log`（SHA256 `5d69a3196ff3f3055aaa752e55b7bc3512f89430be1c61bca21a692ba24660ed`）：QA 独立执行 `scripts/phase36-db-verify.sh`，**PASS=61 FAIL=0，57 迁移（0001–0055）全应用 0 失败**，scratch DB `gcos_phase36_verify_010` 跑完 DROP 归零。
  - 0054 provider_webhook_audit：无 UNIQUE(provider_id,provider_event_id)（append-only 多行）、replay 产生 2 审计行但业务事件表 dedupe 至 1 行、authoritative=FALSE CHECK、UPDATE/DELETE 被 guard/grants 拒绝、双 GUC fail-closed、新会话可读、Up→Down→ReUp→Down 幂等——全部由 QA 自己的 scratch DB 独立断言确认。
  - 0055 账户生命周期双 GUC（无 GUC/仅 tenant/仅 user→0；tenant+user→本租户；platform 双 GUC→跨租户；legacy `platform_context` 后门→0）、0043 跨租户拒绝、0053 8 状态/14 事件放宽——全部 PASS。
- 这些是 QA 独立证据，非 db-lead 自测。

## 4. 对照（非独立依据）
- E 组 `04_PERFORMANCE_REPORT.md` 声明 crypto 基准与 84 安全测试 PASS、DB 慢查询/并发列为我（#13）待测。我已完成 crypto 独立复跑（§1）与 DB 索引路径独立核验（§2）；E 组数字仅作量级对照。

## 5. D13 结论与限制
- **PASS**：加密原语性能符合预期（热路径轻量、scrypt 仅低频）；DB 高频查询索引路径正确；全迁移/RLS/append-only/双 GUC 可靠性独立复跑 61/0。
- **限制（如实标注）**：本轮未执行真实生产规模负载/soak（无大数据量 fixture、无多实例），API 端到端 P95/P99 与并发压力基准未在稳定服务下完成量化（服务编排随隔离库回收中断）；这些不构成回归失败，但不写为「压力测试 PASS」。

## 6. 证据索引
| 证据 | SHA256 | 用途 |
|---|---|---|
| `evidence/28_crypto_bench_independent.log` | 978288d5…be49425e9 | D13 加密基准 QA 独立复跑 |
| `evidence/29_db_explain_independent.log` | 8ff02ab7…f346b7 | DB 索引路径 QA 独立 EXPLAIN |
| `evidence/23_db_verify_independent.log` | 5d69a319…24660ed | 全迁移/RLS 可靠性 QA 独立复跑 61/0 |
