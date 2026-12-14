# 04 — Outbox 平台 intent 例外（经 team-lead 消息授权的选项 A）

TASK_ID: `GCOS-P36P37-A-DB-04`  |  责任: db-lead  |  日期: 2026-12-13

## 1. 结论
对 `ops_outbox_entry`（0031）采用 team-lead 放行消息中明确列出的**"平台 intent 例外"**，未新增 RLS 迁移、未改 0031。此项为 documented exception，不是 tenant RLS 隔离。理由与补偿控制如下。

## 2. 为何不直接加 FORCE RLS（技术事实）
- 该表**没有 tenant_id 列**，只有 `scope(BUYER/MERCHANT/PLATFORM)` + `principal_id`；无法用 `gcos_tenant_id()` 做行级归属判定。
- 写入方 `PostgresOutboxWriter.enqueueInTransaction(client, input)` 使用**调用方事务 client**，不设任何 GUC；其单测 `postgres-outbox-writer.test.ts` 断言"每次 enqueue 恰好 1 次 query"。加 `set_config` 会破坏该断言——硬边界禁止放宽/删除测试制造 PASS。
- 0031 的 claim/mark 为 SECURITY DEFINER（Worker 路径拥有），gcos_app 无 UPDATE/DELETE grant。若强行 FORCE RLS + 平台双 GUC，会要求改造全部写入路径 + 调整测试，属跨文件扩张且有回归风险。
- team-lead 消息给出 A/B 两选，A 即"平台 intent 例外"；已就此发消息向 team-lead 报备并说明倾向 A，未收到改为 B 的指令。

## 3. 补偿控制（均已实测/源码核对）
- 内容为内部通知意向：`type/title/body` 为内部文案；投递 sink 为 NOOP（无 email/SMS/HTTP/webhook 真实外发）；**无租户 PII、无资金、无 settlement**。
- `dedupe_key TEXT UNIQUE`；`ON CONFLICT (dedupe_key) DO NOTHING` 幂等；lease_owner/lease_until_ms/generation  fencing（at-least-once claim）；attempts/dead-letter 有界重试。
- gcos_app 仅 SELECT+INSERT；生命周期状态流转只经 0031 SECURITY DEFINER 函数（gcos_ops_outbox_claim/mark），无直接 UPDATE 授权；append-only intent body。
- 跨租户校验在业务层（scope+principal_id + SessionGuard 服务端 principal）完成，不依赖 DB RLS。

## 4. 验证
- `postgres-outbox-writer.test.ts` 3/3 通过（含"业务回调抛错→同事务 ROLLBACK、无 COMMIT"证明）。
- 套件内 `outbox-mode-routing.test.ts` 3/3、`postgres-ops-store/repository` 相关测试全绿。

## 5. team-lead 批准的条件（逐条落实）
1) 表中无 tenant PII，仅 `scope + principal_id + 内部通知意向(type/title/body)` → 已核对 §3；
2) claim/mark 保持 SECURITY DEFINER、lease fencing、dedupe 唯一键，gcos_app 无 UPDATE/DELETE → 已核对 §3；
3) 明确标注该项**非租户 RLS 隔离，而是受限平台内部队列例外** → 见 §1；
4) **若未来写入任何租户业务数据或 PII，必须先新增 tenant_id + ENABLE/FORCE RLS + 双 GUC，不得沿用例外** → 作为硬性前置条件记录于此。

## 6. 边界 / BLOCKED / 未闭合
- **未闭合（如后续授权 B）**：新增 0056 对 ops_outbox_entry 加 ENABLE+FORCE RLS + 平台双 GUC，并改造所有写入路径设置 GUC、同步调整受影响单测断言。需 team-lead 明确指令（避免触碰硬边界）。
- **BLOCKED_AUTH**：不注册账本、不生产执行。
- 本项不改变任何文件；无迁移、无源码改动。
