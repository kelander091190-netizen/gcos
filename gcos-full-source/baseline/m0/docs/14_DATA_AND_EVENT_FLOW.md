# GCOS M0-01 · 14 数据与事件流设计（v2.2-R2.2）

> 仅工程设计，不含实现代码。本文定义数据所有权、事务边界、Outbox/Inbox 可靠性、事件依赖一致性与文件隔离责任，落实 `03_ARCHITECTURE.md` 与 ADR-003/005 的 R2.1 加固、R2.2 定点补强。
>
> **R2.1 修订说明**：本版针对 R2 的工程审查问题做增量加固——① Outbox/Inbox 改为明确的 **At-least-once** 语义与完整恢复流程；② 统一 Payment/Order/Delivery 事件依赖（Order 为编排者，PaymentSucceeded 不直接放行交付）；③ 区分 DB metadata（RLS）与对象存储（IAM）的隔离责任。**核心原则不变：PostgreSQL 是事件事实来源；Redis 不得作为唯一事件保障或去重事实来源。**
>
> **R2.2 定点补强说明**（仅增量，不推翻 R2.1）：① §3.8–§3.11 补强"已发布事件丢失恢复"——区分**发布确认**与**消费确认**、引入 **Consumer Receipt 持久化回执**、逐项分析五类故障场景、未确认事件发现与超时安全重投、保留清理与重放审计；② §4.1 补 E-01~E-15 的业务事实/前置条件/失败恢复/**schema_version** 兼容；③ §6 明确 event_id / idempotency_key 唯一范围与"重复请求 vs 重复事件"；④ §7.4 补 DownloadGrant / 签名 URL / CDN / 进行中下载 / 已下载文件的撤销边界与限制。**本节所有内容均为设计声明，未经实际运行测试。**

## 1. 数据所有权（权威事实源）

| 数据域 | 权威来源 | 禁止 |
| --- | --- | --- |
| 订单/支付/退款/争议状态 | PostgreSQL（状态机 + 事件历史） | 以 Redis 缓存或前端状态为准 |
| 账本与收入分录 | PostgreSQL Ledger（append-only） | 缓存权威余额、硬删/改写历史 |
| 能力开关 | PostgreSQL CapabilitySwitch（版本化） | 无 evidence 即启用 |
| 文件 metadata/租户关联/扫描结果 | PostgreSQL（RLS 保护，见 §7） | 将授权判定只放在对象存储 |
| 文件实际内容 | 对象存储（IAM/Bucket Policy/私有/短效签名，见 §7） | 文件内容存 Redis |
| Quote/FX 快照 | PostgreSQL（不可变快照） | 重写历史订单金额 |
| 事件 outbox/inbox | **PostgreSQL 表（唯一事件事实来源）** | 仅存 Redis 队列即视为已保障 |

## 2. 投递语义：At-least-once（不得宣称 Exactly-once）

- 系统采用 **At-least-once 投递**：事件**至少送达一次**，可能因重投而**重复送达**。
- **不得**在任何文档、接口或 UI 宣称 Exactly-once；正确性依赖**消费端幂等**，而非"恰好一次"的网络保证。
- 幂等责任分层：入站用 Idempotency-Key / external_event_id；消费端用 inbox 去重 + 业务幂等键；两者缺一视为缺陷。
- 结果：允许重复事件到达，但**重复事件不得产生重复扣款、重复分录、重复交付授权、重复开票**。

## 3. Transactional Outbox / Inbox 机制

```
[业务请求]
   │
   ▼
[唯一业务 API · 单事务 T1]
   ├─ 写业务表（Order/Payment/Refund…）
   ├─ 写 outbox 事件（同事务，原子，状态=UNPUBLISHED）
   └─ COMMIT T1
          │
          ▼
[outbox-relay Worker]
   ├─ 扫描 UNPUBLISHED / 超时 PUBLISHING 行（FOR UPDATE SKIP LOCKED）
   ├─ 发布到通道（带 event_id）
   ├─ 发布成功后置 published_at（同事务 T2 更新 outbox 行）
   └─ 崩溃/超时 → 行仍为 UNPUBLISHED/PUBLISHING → 下次扫描重投（幂等）
                                  │
                                  ▼
                    [消息通道：必须持久化，见 §3.3]
                                  │
                                  ▼
[inbox-dedup · 消费端单事务 T3]
   ├─ 检查/写 inbox（event_id 唯一约束，去重）
   ├─ 更新业务状态（领域状态机）
   ├─ 写下一个 outbox 事件（同事务）
   └─ COMMIT T3（三步原子，任一失败整体回滚并重投）
```

### 3.1 Outbox Relay 发布确认条件

`published_at` **仅在满足以下条件时更新**：
1. 消息通道**持久化确认**（broker ack / 写入持久化日志并返回成功），非"已投递到内存队列"。
2. 发布请求携带稳定 `event_id`，通道支持幂等或消费端可去重。
3. 更新 `published_at` 与 outbox 行状态在**同一事务**完成，避免"已发布但未标记"或"已标记但未发布"。

> 未满足持久化确认前，行保持 `UNPUBLISHED`/`PUBLISHING`，由重新扫描接管。**禁止**在仅写入 Redis 内存队列后就标记 `published_at`。

### 3.2 published_at 更新条件与重投幂等

- 成功：通道持久化 ack → 事务内写 `published_at`、`status=PUBLISHED`。
- 失败/超时/崩溃：不写 `published_at`；行留 `UNPUBLISHED`/`PUBLISHING`，下次扫描重投。
- 重投产生重复消息时，由消费端 inbox 按 `event_id` 去重，**不得**产生副作用。

### 3.3 消息通道持久化要求（关键待确认）

> 用户要求：若 Redis/BullMQ 无法提供文件所需可靠性，必须列出可替代持久化消息方案及待确认事项，不得自行假定已满足。

- **R2 现状风险**：R2 架构写"消息通道 / Redis 队列"。BullMQ 基于 Redis，其持久化取决于 Redis 配置（RDB/AOF + 复制）。**本设计不得假定当前 Redis/BullMQ 配置已满足"通道持久化 + 崩溃不丢"要求**。
- **权威事实兜底**：无论通道是否可靠，**outbox 表是事件事实来源**；即使通道丢消息，也可由重新扫描 outbox 重投恢复。这是不依赖通道可靠性的最终保障。
- **待确认事项（OPEN）**：
  - OPEN-M0-07：消息通道最终选型与持久化配置（Redis AOF+复制 是否满足，或改用 PostgreSQL 逻辑复制 / Debezium CDC / 独立持久化 broker 如 RabbitMQ 持久化队列 / Kafka）。**未经确认不得宣称通道满足可靠性。**
  - OPEN-M0-08：Relay 是轮询 outbox 表还是 CDC 订阅；轮询间隔与重投窗口需压测确定。
  - 决策前默认：**以 PostgreSQL outbox 轮询为权威路径**，Redis 仅作可选加速通道，不作为唯一路径。

### 3.4 各类崩溃与恢复流程

| 故障 | 现象 | 恢复流程 |
| --- | --- | --- |
| Relay 崩溃（发布前） | outbox 行仍 UNPUBLISHED | 重启后重新扫描 UNPUBLISHED 行发布 |
| Relay 崩溃（发布后、标记前） | 消息已发，行仍 PUBLISHING | 重新扫描超时 PUBLISHING 行重投；消费端按 event_id 去重，无副作用 |
| 重复发布 | 同一 event_id 到达多次 | inbox 唯一约束 + 业务幂等键去重 |
| 队列数据丢失 | 通道丢消息 | outbox 表仍保留事件；重新扫描从 DB 重投（这是通道不可靠时的兜底） |
| Worker 崩溃（消费中） | 业务事务 T3 未提交 | T3 整体回滚；消息重投后重新消费，幂等保证不重复 |
| Worker 崩溃（消费后） | T3 已提交但 ack 丢失 | 重复投递被 inbox 去重，无副作用 |

### 3.5 未完成事件重新扫描、卡住告警与人工恢复

- **重新扫描**：relay 周期性扫描 `UNPUBLISHED` + 超时 `PUBLISHING` 行，按 `created_at` 升序 + `FOR UPDATE SKIP LOCKED` 并发安全领取。
- **卡住判定**：超过阈值（可配置，待压测确认 OPEN-M0-08）仍 `PUBLISHING`/`UNPUBLISHED` 的事件视为卡住；达到重试上限或滞留超时 → 告警 P0/P1。
- **人工恢复**：仅授权角色（Platform Admin/Finance，按队列）+ maker-checker + 原因；可从 outbox 按 event_id 手动重发；重放保留 original_event_id 并生成 replay_id，维持幂等链。

### 3.6 Consumer 单事务原子性（强制）

**每个 Consumer 必须在同一 DB 事务 T3 内完成三件事**：
1. Inbox 去重（写/查 inbox 表，event_id 唯一约束）；
2. 业务状态更新（领域状态机 reducer）；
3. 下一个 outbox 事件写入（如 Order 处理 PaymentSucceeded 后写 FulfillmentReleased）。

三者**原子提交**：任一失败整体回滚，消息重投后从头消费；**禁止**拆成"先更新状态再发事件"的两个事务（会重新引入崩溃窗口）。

### 3.7 Poison message、DLQ、事件保留与重放

- **Poison message**：反复失败（确定性错误，如字段不符/签名错误）达上限 → 移入 DLQ，停止自动重试。
- **DLQ 内容**：event_id、original_event_id、payload hash、失败原因、尝试次数、租户、首次/末次时间；仅授权角色可见，告警分级。
- **事件保留**：outbox/inbox 表按合规期保留（财务/争议类按审计保留，非财务类按策略归档），不提前删除未完成事件。
- **重放流程**：从 DLQ/outbox 重放须审批 + 原因 + maker-checker；生成 replay_id，保留 original_event_id；重放幂等，不得产生重复扣款/分录/交付授权。
- **R2.2 补充**：保留/清理的最小保留期与确认规则见 §3.11；重投与手动重放的权限边界见 §3.10。

### 3.8 发布确认 vs 消费确认（R2.2-01 核心区分）

R2.1 仅定义到"发布确认（published_at）"。R2.2 明确这是**两个不同的确认**，缺一不可：

| 确认类型 | 主体 | 含义 | 持久化凭证 | 不充分之处 |
| --- | --- | --- | --- | --- |
| **发布确认**（publish acknowledgment） | Outbox Relay | 消息已写入消息通道并获通道持久化 ack | outbox 行 `published_at` + `status=PUBLISHED` | **仅证明通道已接收**，不证明消费者已处理，也不证明通道未在其后丢失数据 |
| **消费确认**（consumer acknowledgment / receipt） | Consumer | 该 event_id 的业务副作用已在 T3 内原子提交 | **Consumer Receipt 表**（见 §3.9） | 仅证明某个 consumer 已处理；多 consumer 需各自回执 |

**关键结论**：
- `published_at IS NOT NULL` **不等于**"事件已被正确处理"；不得仅凭 published_at 判定事件闭环。
- 仅扫描 `published_at IS NULL` 的 outbox 行**无法**发现"已发布但消费者未确认""通道确认后数据丢失"等故障；必须有 Consumer Receipt 与确认缺口检测（§3.10）。
- 通道层 ack（如 broker ack / offset commit）只是传输层确认；**业务确认以 PostgreSQL 内 Consumer Receipt 为准**。

### 3.9 Consumer Receipt 持久化回执（R2.2-01）

为把"消费确认"变成可查询、可核对的事实，在 PostgreSQL 引入 **Consumer Receipt** 表（与 outbox/inbox 同级，属于事件事实来源）：

| 字段 | 含义 | 约束 |
| --- | --- | --- |
| `event_id` | 权威事件 ID（来自 outbox） | 唯一（event_id, consumer_name） |
| `consumer_name` | 消费者标识（如 order-on-E04、ledger-on-E07） | 每个消费者对同一事件一行 |
| `status` | RECEIVED / PROCESSING / PROCESSED / FAILED | 仅 T3 内推进 |
| `idempotency_key` | 业务幂等键（来自事件的 idempotency_key） | 与业务幂等约束一致 |
| `processed_at` | T3 提交时刻 | 仅 PROCESSED 非空 |
| `result_ref` | 业务副作用引用（如生成的 grant_id / ledger_entry_id） | 便于核对无重复副作用 |
| `attempts` / `last_error` | 尝试次数与末次错误 | DLQ 与告警依据 |

**写入时机（强制）**：Consumer Receipt 的 `PROCESSED` 必须与"inbox 去重 + 业务状态更新 + 下一 outbox 写入"在**同一个 T3 事务**提交。禁止"业务已提交、回执后补写"——那会重新引入崩溃窗口。若回执写入失败，T3 整体回滚，事件重投。

### 3.10 五类故障场景逐项恢复设计（R2.2-01）

> 用户指定必须逐一检查的五场景。每项均给出检测方式、恢复路径、幂等保证与不变量。**未确认事项保持 OPEN，不推测通道能力。**

| # | 故障场景 | 检测方式 | 恢复路径 | 幂等 / 不变量 |
| --- | --- | --- | --- | --- |
| 1 | Relay 发布消息后、写 `published_at` 前崩溃 | 行仍 `PUBLISHING`/`UNPUBLISHED`，无 published_at | 重启后重扫超时 PUBLISHING 行重投 | 同一 `event_id` 重投；消费端 inbox 去重，若已处理则 Receipt=PROCESSED 直接确认，不重复副作用 |
| 2 | Relay 收到通道 ACK、写 `published_at` 后，**通道数据丢失** | 通道不可用 / 消费端无 Receipt 超过确认超时（§3.10.1） | **outbox 表是事实来源**：从 DB 重新发布该 event_id（不依赖通道中是否还有消息）；必要时重置通道并从 outbox 全量重建 | 重沿用原始 `event_id`；inbox + Receipt 保证已处理事件无副作用 |
| 3 | 消息已被 Consumer 读取，但提交 T3 前 Consumer 崩溃 | T3 未提交 → 无 Receipt、无 inbox、无业务状态变更 | 消息重投后从 T3 开头重新消费 | 事务回滚使副作用未发生；重投安全，等价于首次处理 |
| 4 | Consumer 已提交业务 T3，但 ACK 消息通道前崩溃 | Receipt=PROCESSED 已持久化；通道 ACK 丢失导致重投 | 重投事件到达 → inbox 命中 + Receipt 命中 → **直接确认，跳过业务执行** | `result_ref` 指向已产生的唯一副作用；不重复扣款/分录/交付授权 |
| 5 | 通道恢复后，旧消息与重投消息**同时出现** | 同一 `event_id` 出现多条投递 | inbox 唯一约束 + Receipt 状态机裁决：首次 PROCESS→PROCESSED，其余命中已处理直接确认 | `original_event_id` 在重投/重放中**始终不变**；`replay_id` 仅作追踪，不改变幂等键 |

**3.10.1 已发布但未被确认的事件如何发现**：
- 定期核对：对每条 `status=PUBLISHED` 且 `published_at` 早于阈值的 outbox 事件，检查其**应有消费者集合**（按 event_type 映射，见 §4.1）是否均存在 `PROCESSED` Receipt；缺少者判定为"确认缺口"，进入重投队列。
- 注意：多消费者事件（如 E-04 应有 order + finance 两类处理）需**逐消费者**核对，任一 consumer 缺 Receipt 都算缺口；消费者集合的登记与维护属 OPEN-M0-09（设计声明，未实测）。

**3.10.2 超时事件如何安全重投**：
- 确认超时阈值（未压测，OPEN-M0-08/09）保守配置；超时不立即判失败，先 `retrieve` 权威业务状态与 Receipt，再决定是否重投（避免场景 3/4 误判）。
- 重投携带**原始 `event_id` 与 `idempotency_key` 不变**；每次重投记 attempt 与审计；达到重试上限或判定 poison → DLQ（§3.7）。
- 高风险操作（退款、交付授权、入账）重投前必须核实业务幂等键对应的唯一约束是否已命中（见 §4.1），**不得**新建第二笔。

**3.10.3 不同消息通道的确认语义（未选定，保持 OPEN-M0-07）**：
- **PostgreSQL 轮询 outbox（当前默认权威路径）**：确认=outbox 行状态；通道丢失时从 DB 重发，语义最接近本设计。
- **RabbitMQ 持久队列**：publisher confirm ≈ 发布确认，consumer ack ≈ 传输确认；仍需本设计 Consumer Receipt 作业务确认；队列持久化配置待验证。
- **Kafka**：broker ack=发布确认，consumer offset commit=传输确认；offset 提交与业务处理非原子，必须靠 Receipt + inbox 兜底；待验证。
- **Redis/BullMQ**：持久化取决于 RDB/AOF+复制配置，**不得假定ACK后不丢**；同样需要 Receipt；待验证。
- 结论：无论通道选型，业务正确性统一依赖 **outbox + inbox + Consumer Receipt（均在 PostgreSQL）**；通道能力差异只影响重投频率与延迟，**不影响事实完整性**。决策前不宣称任何通道已满足可靠性。

### 3.10.4 预期消费者集合版本化（M0 冻结前检查 CHECK-01 · 设计声明未实测）

> 解决"新增 Consumer 是否错误要求历史事件重新消费"的问题。核心手段是**在事件产生时固化预期消费者集合版本**。

- **集合有版本**：每种 event_type 的预期消费者集合登记为 `ConsumerSetVersion`（event_type + version + consumer 名单 + 生效时间 + 审批记录），版本化存 PostgreSQL。名单变更（新增/移除 consumer）产生新版本，不原地改写旧版本。
- **事件产生时固化**：outbox 事件写入时记录其适用的 `event_type_consumer_set_version`（快照）。该事件一生都按此版本的名单核对 Receipt；后续名单版本变更**不追溯**已产生的历史事件。
- **新增 Consumer 不触发历史重消费**：新增 consumer 只对其生效后产生的事件有核对义务（默认从新版本生效时刻起）；历史事件的重消费属显式 Backfill（§3.10.5），必须单独授权，不得因名单变更自动触发。
- **移除 Consumer**：某 consumer 从集合移除时，其未确认的存量事件须显式处置（确认或登记豁免），不得静默遗留为"永久缺口"。
- **与 §3.10.1 关系**：确认缺口检测按事件固化的集合版本逐 consumer 核对，而非按"当前最新名单"，避免用新名单误判历史事件为缺口。集合版本登记与维护属 OPEN-M0-09。

### 3.10.5 历史补处理 Backfill 独立流程（M0 冻结前检查 CHECK-01 · 设计声明未实测）

> 历史事件因缺陷修复/schema 版本升级/新 consumer 而需要重新处理时，走**独立于常规重投**的 Backfill 流程，不复用普通重投入口。

- **独立性**：Backfill 是与"自动重投""人工重放"（§3.11）分离的受控流程，有专门的任务类型、审批与审计；不得通过简单重投 outbox 行实现。
- **五项约束**（缺一不可）：
  1. **范围**：明确 event_type、时间窗、tenant 范围、事件 ID 集合或查询条件（受限参数，禁任意条件）；范围必须是授权子集。
  2. **原因**：填写书面原因与关联缺陷/变更单，说明为何必须重处理历史事件。
  3. **权限**：仅 Platform Admin / Finance（按队列）可发起；maker-checker 双人；普通商户/客服禁止。
  4. **审计**：记录操作者、maker/checker、范围、原因、开始/结束时间、处理条数、结果；全程留痕。
  5. **幂等**：Backfill 消费沿用 original_event_id + idempotency_key + inbox + Consumer Receipt；已 PROCESSED 且有效的事件默认跳过，除非显式声明并审批"强制重算"且保证不产生重复副作用（退款/交付/入账强制重算需额外高风险审批）。
- **安全边界**：Backfill 在 DB 端再次校验租户 scope 与授权有效期，遵守 RLS，不放宽隔离；失败/部分成功可暂停与恢复，恢复仍从幂等起点继续。

### 3.11 保留、清理与重投/重放权限（R2.2-01）

**保留与清理规则**：
| 对象 | 保留期 | 清理条件 |
| --- | --- | --- |
| Outbox | 财务/争议类按审计保留；非财务类按策略归档 | 仅在事件已 `PUBLISHED` **且**所有应有消费者均 `PROCESSED`（或已进 DLQ 且人工结案）后可归档；**不删除未完成/确认缺口事件** |
| Inbox | 至少覆盖最大重投窗口 + 审计期 | 去重记录不得早于对应 outbox 清理；防止清理后重投造成重复 |
| Consumer Receipt | 与对应 outbox 同保留期或更长 | PROCESSED 回执是"已处理"的证明，早删会导致确认缺口误判与重复执行 |
| DLQ | 按审计期保留 | 仅人工结案后可清理，保留 original_event_id 与处理结论 |

> 清理任务本身是一次数据操作：需 tenant scope、审计、不得删除仍在确认窗口内的记录（设计声明，未实测）。

**重投与人工重放权限与审计**：
- 自动重投：Relay/Worker 依据 §3.10 规则执行，记 attempt，不需人工介入。
- 人工重投/重放：仅 Platform Admin / Finance（按队列授权）+ maker-checker + 填写原因；生成 `replay_id`、**保留 `original_event_id`**；普通商户/客服禁止重放支付、退款、交付、入账事件。
- 审计：每次重投/重放记录操作者、理由、original_event_id、replay_id、影响 consumer、结果与时间；重放必须幂等，不得产生重复扣款/分录/交付授权/开票。

## 4. 关键事件清单（E-01~E-15 · R2.1 统一依赖后）

> R2.1-02 修正：Order 为履约编排者；Payment **不依赖** File/Delivery；**PaymentSucceeded 不得直接放行 Delivery**；Finance/Ledger 经事件处理，Payment 不直写 Ledger。下表已按此修正生产者/消费者/幂等键/事务边界。

| # | 事件 | 生产者（模块/事务） | 消费者 | 幂等键 | 事务边界（写事件处） |
| --- | --- | --- | --- | --- | --- |
| E-01 | OrderCreated | order（创建订单事务 T1） | payment, finance | order_id + version | 订单+订单项+费率+PaymentIntent 本地记录同事务 |
| E-02 | QuoteConverted | checkout（Quote 转订单事务） | order | quote_id | Quote 标记已转换 + 订单创建同事务 |
| E-03 | PaymentIntentCreated | payment（创建 Intent 事务） | finance(观察), notification | intent_id | Intent 记录 + outbox 同事务 |
| E-04 | PaymentSucceeded | payment（webhook 处理事务） | **order（非 delivery）**, finance(观察) | external_event_id | PaymentIntent 状态 + outbox 同事务 |
| E-05 | PaymentFailed | payment（webhook 处理事务） | order, notification | external_event_id | PaymentIntent 状态 + outbox 同事务 |
| E-06 | RefundRequested | payment（退款申请事务） | finance(观察), notification | refund_request_id | RefundRequest + outbox 同事务 |
| E-07 | RefundCompleted | payment（webhook 处理事务） | finance(观察), **ledger(经事件)** | external_event_id | RefundRequest 状态 + outbox 同事务 |
| E-08 | DisputeOpened | payment（webhook 处理事务） | finance(观察), notification | dispute_case_id | DisputeCase + outbox 同事务 |
| E-09 | **FulfillmentReleased** | **order（据 E-04 + 自身状态机，事务内）** | delivery, notification | order_id + version | Order 履约状态 + outbox 同事务 |
| E-10 | DeliveryGranted | delivery（据 E-09 建 Grant 事务） | notification | grant_id | DownloadGrant + outbox 同事务 |
| E-11 | FileScanCompleted | file-scanner（扫描结果事务） | file, notification | asset_id + scan_version | ScanResult + outbox 同事务 |
| E-12 | LedgerEntryPosted | ledger（记账事务） | reconciliation, finance | ledger_entry_id | LedgerEntry(append-only) + outbox 同事务 |
| E-13 | CapabilityChanged | admin（开关变更事务） | payment, checkout | capability_id + version | CapabilitySwitch 新版本 + outbox 同事务 |
| E-14 | PayoutStatusUpdated | integration（状态同步事务） | finance(观察), notification | external_event_id | Payout 状态 + outbox 同事务 |
| E-15 | ReconciliationRaised | reconciliation（差异检测事务） | finance(观察), notification | case_id | ReconciliationCase + outbox 同事务 |

**关键修正说明（相对 R2）**：
- **E-04 PaymentSucceeded 的消费者从 `order, delivery, finance, ledger` 改为 `order, finance(观察)`**：Payment 只通知 Order 与供 Finance 观察，**不直接通知 Delivery、不直接通知 Ledger**。
- **新增/明确 E-09 FulfillmentReleased 由 order 产生**：Order 收到 E-04 + 检查自身状态机后，在**自己的事务**内产生履约放行事件；Delivery 仅消费 E-09。
- **E-07 RefundCompleted 消费者改为 `finance(观察), ledger(经事件)`**：Ledger 经事件消费，不由 Payment 直写。
- **E-10 DeliveryGranted 仅由 delivery 据 E-09 建立**：Delivery 不消费 E-04。
- **E-12 LedgerEntryPosted 由 ledger 产生**：Ledger 是账本事实的唯一写入者。

**覆盖核验**：所有改变财务、订单状态、交付放行、能力状态的事件均在清单内并经 outbox；每个事件的"写业务状态 + 写 outbox"在同一事务。

### 4.1 事件语义、幂等唯一范围与版本兼容（R2.2-03）

> 逐项确认 E-01~E-15 的业务事实、前置条件、事件写入/业务状态更新的事务边界、失败恢复、幂等唯一范围。**不得只写"使用幂等键"而不定义具体约束与重复处理行为。** 退款、争议、账本、订单履约为高风险流程，额外加严。

| # | 事件 | 代表的业务事实 | 产生前置条件 | 事务边界（事件写入与状态更新同事务） | idempotency_key 唯一范围 | 处理失败后的恢复 |
| --- | --- | --- | --- | --- | --- | --- |
| E-01 | OrderCreated | 订单已创建且金额/费率已冻结 | Quote 有效 + 库存/准入通过 | order+items+fee+intent 本地记录+outbox | 全局 `(order_id, version)` | 重投按 order_id 幂等；已存在则不重复建单 |
| E-02 | QuoteConverted | Quote 已转为订单，不可再用 | Quote 未过期未转换 | quote 标记+订单创建+outbox | 全局 `quote_id`（单 Quote 仅转一次） | 已转换则跳过，返回原 order_id |
| E-03 | PaymentIntentCreated | 支付意图已在本地与 Provider 建立 | 订单已创建、能力启用 | intent 记录+outbox | `intent_id` / 请求 `Idempotency-Key` | 先 retrieve intent，不重复创建 |
| E-04 | PaymentSucceeded | Provider 权威确认收款成功 | 验签通过+金额/币种/账户一致 | PaymentIntent 状态+outbox | 全局 `external_event_id`（Provider 事件唯一） | 先查 Receipt/inbox；已成功则确认不重放；乱序按 retrieve 权威状态 |
| E-05 | PaymentFailed | Provider 权威确认支付失败 | 同上 | PaymentIntent 状态+outbox | `external_event_id` | 幂等更新失败态，不重复通知 |
| E-06 | RefundRequested | 退款申请已提交（未放款） | 订单可退+审批（如需） | RefundRequest+outbox | `refund_request_id` + 请求 Idempotency-Key | 重复请求返回同一 refund_request_id；**禁止新建第二笔退款** |
| E-07 | RefundCompleted | Provider 权威确认退款成功 | 验签+金额/账户一致 | RefundRequest 状态+outbox | 全局 `external_event_id`；账本侧 `refund_request_id` 唯一 | Ledger 经事件冲回，唯一约束防重复分录；先查 Receipt |
| E-08 | DisputeOpened | Provider 权威通知争议/拒付开启 | 验签+case 一致 | DisputeCase+outbox | `dispute_case_id` | 幂等更新案件；不重复触发账务冲回 |
| E-09 | FulfillmentReleased | Order 判定可履约并放行 | E-04 已处理 + Order 状态机允许 | Order 履约状态+outbox | 全局 `(order_id, version)`，每单仅放行一次 | 已放行则不重复产生； Delivery 按 E-09 幂等 |
| E-10 | DeliveryGranted | 已为订单建立受控下载授权 | E-09 + §7 五项校验通过 | DownloadGrant+outbox | `grant_id` + `(order_id, product_version)` 唯一约束 | 已存在 Grant 则复用，不重复签发 |
| E-11 | FileScanCompleted | 资产扫描完成且结果已记录 | 扫描任务完成 | ScanResult+outbox | `(asset_id, scan_version)` | 幂等覆盖同版本结果；不回退已 CLEAN 结论 |
| E-12 | LedgerEntryPosted | 一条财务分录已 append-only 入账 | 权威财务事件（E-07 等）已确认 | LedgerEntry+outbox | `ledger_entry_id` + `source_event_id` 唯一 | **不可重复入账**；先查 source_event_id 唯一约束；更正用 reversal |
| E-13 | CapabilityChanged | 某能力开关新版本生效 | 审批+maker-checker+证据 | CapabilitySwitch 新版本+outbox | `(capability_id, version)` | 旧版本订单引用快照，不受影响 |
| E-14 | PayoutStatusUpdated | Payout 状态经同步更新 | 验签/reference 一致 | Payout 状态+outbox | `external_event_id` | 先 retrieve，幂等更新，不主动触发 payout |
| E-15 | ReconciliationRaised | 检测到对账差异并立案 | 差异规则命中 | ReconciliationCase+outbox | `case_id` + `batch hash` | 同批次重复检测不重复立案 |

**高风险流程加严规则（退款 / 争议 / 账本 / 履约）**：

- **退款（E-06/E-07）**：`refund_request_id` 全局唯一并绑定订单；重复**请求**返回同一 ID（非新单）；重复**事件**靠 external_event_id + Receipt 跳过；账本冲回以 `refund_request_id` 为唯一键，禁止两次冲回。
- **争议（E-08）**：以 `dispute_case_id` 幂等；同一 case 的金额/责任变更走状态更新+审计，不重放整条账务链；未验证的争议不改变订单可交付结论之外的财务事实。
- **账本（E-12）**：Ledger 是账本事实**唯一写入者**；每笔分录带 `source_event_id` 唯一约束，重复消费直接识别为已入账；禁止硬删/改写，更正仅 reversal/adjustment；这是 Payment 不直写 Ledger 的落地保证。
- **履约（E-09/E-10）**：每单 E-09 仅一次（order_id+version 唯一）；Grant 以 (order_id, product_version) 唯一约束防止重复签发下载授权；Delivery 不消费 E-04。

**重复请求 vs 重复事件（R2.2-03 明确区分）**：

| 维度 | 重复请求（duplicate request） | 重复事件（duplicate event） |
| --- | --- | --- |
| 来源 | 客户端重试/网络重发同一 API 调用 | Outbox 重投/通道重投/消息重复投递 |
| 幂等键 | 入站 `Idempotency-Key`（API）/ external_event_id（Webhook） | `event_id`（outbox）+ inbox 去重 + Consumer Receipt |
| 处理 | 返回首次结果，不新建资源（如退款/订单） | 命中 Receipt=PROCESSED 直接确认，跳过业务副作用 |
| 关键差异 | 发生在**系统入口** | 发生在**系统内部事件传递**；两者不可互相替代 |

**事件 schema_version 与向后兼容（R2.2-03）**：

- 每个事件在 outbox 记录 `schema_version` 与 payload；消费者按 schema_version 选择解析/兼容策略。
- **兼容策略**：新增字段采用向后兼容（消费者忽略未知字段）；破坏性变更必须升 `schema_version` 并双写/双读过渡，旧版本消费者处理完在途事件后方可下线；禁止原地改写已发布事件的 payload。
- 消费者遇到不支持的 schema_version → 不猜测、不丢事件，进 `unknown_review`/DLQ 并告警（fail closed）。
- schema 注册表与兼容矩阵为设计声明，需随实现建立（属 OPEN-M0-06 数据模型细化范围，未实测）。

## 5. 事务边界（R2.1 统一）

| 操作 | 单事务内 | 事务外（经事件） |
| --- | --- | --- |
| 创建订单 | Order + OrderItem + FeeLine + PaymentIntent 本地记录 + outbox(E-01) | 支付发起、通知、账务 |
| 支付成功（webhook） | PaymentIntent 状态 + outbox(E-04) | **Order 处理 E-04 → 自身状态机 → outbox(E-09)**；Ledger 经事件；通知 |
| Order 处理支付成功 | Order 履约状态 + outbox(E-09)（T3 单事务含 inbox 去重） | Delivery 据 E-09 建 Grant |
| 交付放行 | Delivery 读 E-09 + 校验文件（§7）+ DownloadGrant + outbox(E-10) | 通知 |
| 退款完成（webhook） | RefundRequest 状态 + outbox(E-07) | Ledger 经事件冲回、订单退款状态、通知 |
| 记账 | LedgerEntry(append-only) + outbox(E-12) | 对账、财务视图 |
| 能力变更 | CapabilitySwitch 新版本 + outbox(E-13) | 缓存刷新、checkout eligibility 重算 |
| 文件扫描完成 | ScanResult + outbox(E-11) | 交付放行判定、通知 |

原则：跨模块副作用一律事件化；单事务只写本模块事实 + outbox；**Payment 不写 Ledger 核心表、不触发 Delivery**；禁止一个事务内直接改多个模块核心表。

## 6. 幂等与去重

- 入站：Idempotency-Key（API）/ external_event_id（Webhook）/ period key（账单）/ batch hash（对账报告）。
- 出站：outbox 行按 event_id 幂等；消费端 inbox 按 event_id 去重 + 业务幂等键。
- 重放：保留 original_event_id，生成 replay_id；重放不得产生重复扣款、重复分录、重复交付授权、重复开票。

## 7. File 与 Object Storage 隔离责任（R2.1-04）

### 7.1 责任分层

| 层 | 保护机制 | 内容 |
| --- | --- | --- |
| PostgreSQL 文件 metadata | **RLS**（tenant_id 强制谓词 + 应用层双校验） | ObjectAsset 元数据、租户关联、UploadGrant、ScanResult、Delivery 关联、DownloadGrant 记录 |
| Object Storage 实际档案 | **IAM + Bucket Policy + 租户隔离路径（key 含 tenant_id）+ 私有访问 + 短效签名** | 文件二进制内容 |

- DB 元数据决定"谁有权访问哪个资产、扫描是否通过、是否可交付"；对象存储只负责"在拿到合法短效签名后提供字节"。
- 两者独立：即使对象存储签名泄露，也因短效 + 限次 + 绑定 order + 租户路径而无法越权；即使 DB 有记录，未通过扫描也不放行下载。

### 7.2 DownloadGrant 建立前的五项强制验证

Delivery 在建立 DownloadGrant **之前**必须全部验证通过（缺一即拒绝，记审计）：

1. **订单租户归属**：订单 tenant_id 与请求上下文一致（RLS + 应用层双校验）。
2. **订单履约状态**：Order 已发出权威 E-09 FulfillmentReleased 且订单履约状态允许放行（**不是**直接看支付成功）。
3. **商品版本与资产关联**：OrderItem 引用的 ProductVersion 与该 ObjectAsset 存在明确关联（防止替换资产）。
4. **资产安全扫描状态**：ScanResult = CLEAN 且版本匹配；QUARANTINED/未扫描不放行。
5. **Grant 有效期/下载限制/撤销机制**：短效过期、下载次数上限、绑定订单、可撤销（撤销后签名失效）。

### 7.3 File 不得自行判定

- **File 模块不判定支付成功、不判定订单可交付**：它只提供"资产已扫描通过、可按授权提供字节"的事实。
- 交付放行的权威判定在 **Order（状态机 + E-09）**；Delivery 只执行 Order 的放行决策并做上述五项校验。
- 形成清晰链路：`Payment(E-04) → Order(E-09) → Delivery(五项校验 → E-10) → File(提供字节)`。

### 7.4 撤销边界：Grant / 签名 URL / CDN / 进行中下载 / 已下载文件（R2.2-04）

> 用户要求明确区分五种"撤销"对象，并**不得宣称技术上有保证的即时撤销能力**。以下为设计声明，能力边界取决于实际对象存储/CDN，须实测验证（见 OPEN-M0-10）。

**五个概念必须区分**：

| 对象 | 含义 | 撤销/失效机制 | 立即性 |
| --- | --- | --- | --- |
| **DownloadGrant 撤销** | 撤销 DB 中的授权记录（数据库层事实） | 置 Grant 状态=REVOKED；后续新请求校验失败 | 对**新授权请求**立即；对已签发 URL 不必然 |
| **签名 URL 失效** | 已签发的短效 URL 到期或被显式失效 | 短 TTL 过期；绑定 object version/token 使撤销后校验失败 | **依赖存储/CDN 是否二次校验 token**；通常不能即时作废已签发 URL |
| **CDN 缓存失效** | 边缘节点缓存的内容副本失效 | Cache-Control / 显式 purge / 签名 URL 绕过缓存 | **purge 非即时**，边缘节点可能继续服务短暂时间 |
| **已经开始的下载请求** | 已建立连接的字节流 | 一般无法中断已开始的传输 | 通常**不可即时中断**，依赖连接自然结束 |
| **已下载到买家设备的文件** | 已在本地副本 | 无法通过平台撤销 | **无法撤销**；这是数字交付的固有边界 |

**补充规则**：

1. **URL 有效期与下载次数限制的实现**：
   - 短 TTL（值待压测/策略确认，OPEN）；预签名 URL 带过期时间。
   - 下载次数上限：优先由**服务端下发授权令牌 + 计数字段**（每次下载前在 DB 原子递减，超限拒绝），而非仅靠 URL 自身（URL 无法可靠计数）。
   - URL 绑定对象版本（object version id）与租户路径；版本替换后旧 URL 指向旧版本对象。
2. **撤销 Grant 后已签发 URL 是否可用**：
   - **默认假设：已签发 URL 在其 TTL 内可能仍可用**（除非存储/CDN 支持每次请求回调校验 Grant 状态）。**不得宣称撤销后立即失效**。
   - 缓解：短 TTL + 低下载上限 + 服务端计数令牌 + 对象版本化；对高敏感撤回场景，另走对象版本移除/重命名使旧 URL 指向失效对象。
3. **CDN 是否可能继续提供已撤销内容**：
   - **可能**。CDN purge 存在传播延迟，且签名 URL 若被缓存，边缘可能继续服务直至 TTL。设计为"尽量失效 + 假定短暂可继续访问"，并据此做TTL与敏感级别控制。
4. **文件版本替换或下架后旧 URL**：
   - 版本替换：新版本用新 object version，旧 Grant/URL 仍指向旧版本（除非显式撤销）；订单应绑定其交付时的 product version（§7.2 校验③）。
   - 下架：停止新 Grant 签发；已签发 URL 按上条处理，不宣称即时清除。
5. **扫描状态由 CLEAN 变更时**：
   - 若资产由 CLEAN 变为 QUARANTINED/可疑（如后续威胁情报命中）：立即停止新 Grant 签发；对已存在 Grant 置 REVOKED；触发事件（E-11 变体，需登记入 §4）；已下载文件无法追回，按安全事件流程处理。
6. **能力边界限制（必须明确记录，不推测）**：
   - "能否即时撤销已签发 URL / CDN 缓存"取决于所选对象存储与 CDN 的具体能力（是否支持 token 回调校验、purge 时效、对象锁）。**当前未选定服务商，列 OPEN-M0-10，未实测前一律按"不能即时撤销"设计**。
   - 任何"即时撤销"表述在实测证据到位前均不得写入对外承诺或验收标准。

**7. 直接签名 URL 与下载计数器（M0 冻结前检查 CHECK-03 · 设计声明未实测）**：

- **风险事实**：若对象存储签发的是可直接访问的预签名 URL，持有 URL 者可**绕过 GCOS 的下载计数器**（直接向存储请求字节，不经过服务端令牌校验）。因此**不得**把"预签名 URL"当作可靠限次手段。
- **限次保证方（二选一，必须明确选定并实测）**：
  1. **服务端逐次授权**：每次下载先经 GCOS 服务端递减计数令牌、校验 Grant 有效后再发放一次性/短效 URL——限次由 GCOS 计数器保证，但**仅当客户端无法绕过服务端直接拿到 URL**时成立；或
  2. **存储端下载前授权回调**：对象存储/CDN 在每次提供字节前回调 GCOS 校验 Grant/计数——限次由存储端保证，但依赖服务商是否支持该回调能力。
  - **当前未选定方案、未实测**：默认按"服务端逐次授权 + 短 TTL + 对象版本绑定"设计，**不宣称限次已由存储端保证**；回调能力列 OPEN-M0-10。
- **下载前授权回调**："存储端是否支持每次下载前回调 GCOS 校验 Grant 状态/计数"是 OPEN-M0-10 的待验证项之一；在证据到位前按"不支持"设计（即已签发 URL 在 TTL 内可能仍可用）。
- **对 CHECK-03 各问的明确回答**：CDN **可能**继续提供已撤销内容（见规则 3）；URL 限次当前由**服务端计数令牌**实现、存储端保证待验证；直接签名 URL **可能绕过** GCOS 计数器，故禁止仅依赖预签名 URL 限次；所有无法保证的能力已在本节与 OPEN-M0-10 明确标注。

## 8. 与检查项的对应

- **Payment/Ledger 不混淆**：Payment 不直写 Ledger（§4/§5），Ledger 经事件 E-07/E-03 观察并 append-only 记账（E-12），见 ADR-003。
- **Payment 不放行 Delivery**：E-04 消费者不含 delivery；delivery 仅消费 E-09（§4）。
- **未受保障事件**：E-01~E-15 全覆盖，新增事件必须登记入表，否则 PR 阻断。
- **Redis 唯一事实源**：outbox/inbox 落 PostgreSQL（§1/§3.3/§3.4），Redis 仅可选通道。
- **消息通道可靠性**：§3.3 列 OPEN-M0-07/08，不假定已满足。
- **R2.2-01 已发布事件丢失恢复**：§3.8–§3.11 定义发布确认 vs 消费确认、Consumer Receipt、五类故障逐项恢复、确认缺口检测、超时安全重投（original_event_id 不变）、保留清理与重放审计；不宣称 Exactly-once；通道确认语义差异见 §3.10.3，未选定保持 OPEN-M0-07。
- **R2.2-03 事件语义/幂等/版本**：§4.1 逐事件列业务事实/前置/事务边界/幂等唯一范围/失败恢复，高风险流程加严，区分重复请求 vs 重复事件，定义 schema_version 兼容（不支持版本 fail closed）。
- **R2.2-04 撤销边界**：§7.4 区分 Grant/URL/CDN/进行中/已下载五类，默认按"已签发 URL 不能即时撤销"设计，能力限制列 OPEN-M0-10，不宣称即时撤销。
