# GCOS-PHASE4-OUTBOX-SECURITY-ASSESSMENT-001

任务：`GCOS-PHASE4-INTERNAL-P0-READINESS-CLOSURE-IMPLEMENTATION-001` / P0-D  
状态：**PASS（安全分析与隔离 PG16 设计验证）**  
证据：`docs/internal-platform-completion/phase4-runtime/P0_D_OUTBOX_SECURITY_PG16_EVIDENCE.json`  
目标库：`gcos_phase4_p0_d_outbox_security_pg16_rt_001`  
结果：21 steps PASS

## 1. 评估对象

- `infrastructure/db/0031_ops_outbox_persistence.sql`
- `infrastructure/db/0031_ops_outbox_persistence.down.sql`
- `apps/worker/src/postgres-outbox-source.ts`
- `apps/worker/src/postgres-outbox-source.test.ts`

该 Outbox 是内部通知 NOOP relay 的持久化队列，**不是** PAY-EI 0023 支付告警 Outbox，不承载资金、结算、退款或 payout 语义。

## 2. 威胁分析

| 风险 | 当前设计 | 结论 |
|---|---|---|
| 应用身份直接改状态/租约绕过 Worker | `gcos_app` 对表仅 SELECT/INSERT，无 UPDATE/DELETE/TRUNCATE；生命周期只走 DEFINER | 已控制 |
| 旧 Worker 覆盖新 Worker 状态 | `lease_owner` fencing；`gcos_ops_outbox_mark` 校验 owner 不一致则 `OPS_OUTBOX_MARK_FENCED` | 已控制 |
| 并发 Worker 重复处理 | `FOR UPDATE SKIP LOCKED` + lease + generation 单调 | 已控制 |
| 无限重试 | attempts 与 `DEAD_LETTER` 终态；`p_max_attempts` 输入校验 | 已控制 |
| 通知正文被 Worker 改写 | mark 函数只更新 status/attempts/last_error/lease；源码无 title/body/principal 更新 | 已控制 |
| 无 RLS 导致跨主体可见 | 表用于内部全局队列，无 `tenant_id`；当前 `gcos_app` 可 SELECT 全部 pending 行 | 残余风险，见第 5 节 |
| 为形式合规伪造租户归属 | 未新增 `tenant_id`，未写入虚假 owner | 明确禁止并保持 |

## 3. 权限矩阵

隔离 PG16 实测：

| 身份/对象 | 权限 |
|---|---|
| `PUBLIC` on `ops_outbox_entry` | 0 grants |
| `gcos_app` on table | `SELECT=true, INSERT=true, UPDATE=false, DELETE=false` |
| `gcos_app` on `gcos_ops_outbox_claim` | EXECUTE=true |
| `gcos_app` on `gcos_ops_outbox_mark` | EXECUTE=true |
| 表 RLS / FORCE RLS | `false|false`（有意保持） |

## 4. 隔离运行态证据

21 steps 全部 PASS，关键结果：

1. `gcos_app` 直接 UPDATE 被 `permission denied` 拒绝。
2. `gcos_app` 可 INSERT 测试意图。
3. Worker A 通过 DEFINER claim，lease_owner=Worker A，generation 从 1 增至 2。
4. Worker A 通过 DEFINER mark SENT，lease 清空，attempts 不变。
5. Worker B claim 后，Worker A 旧 token mark 被 `OPS_OUTBOX_MARK_FENCED` 拒绝，行保持不变。
6. Worker B 正确 mark 成功。
7. Worker C 重试达到 max_attempts=1 后进入 `DEAD_LETTER`，attempts=1。
8. 非法 status 被 `OPS_OUTBOX_MARK_INVALID` 拒绝。
9. 表中无 `tenant_id` 列。

## 5. 推荐设计与剩余风险

推荐保持当前设计：内部全局 NOOP 通知队列不使用 RLS/FORCE RLS，因为表没有真实租户归属；添加 `tenant_id` 会造成虚假的租户隔离假象。最小权限 + SECURITY DEFINER + lease fencing 已足以支撑现有跨进程 Worker 行为。

残余风险：`gcos_app` 因 `listPending()` 需要可读全队列表，理论上能读取不属于自身 scope 的通知正文。若未来通知内容包含敏感主体资料，应新增按 `scope/principal_id` 过滤的 SECURITY DEFINER 读取函数，而不是启用形式 RLS；同时需评估是否把 title/body 拆到受限存储。

本专项不改变 NOT-002 主状态 C：API → PG Outbox enqueue 仍为 in-memory，且本次授权明确禁止擅自接线。V22-F1-D 的归档/法定保留策略仍未实现。

结论：**P0-D 安全分析与隔离设计验证 PASS；无生产/真实投递变更**。
