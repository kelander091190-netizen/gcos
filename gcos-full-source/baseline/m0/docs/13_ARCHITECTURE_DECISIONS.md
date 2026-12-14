# GCOS M0-01 · 13 架构决策记录（ADR · v2.2-R2.2）

> 仅工程设计，不含实现代码。本文件记录 R2 修订中的关键架构取舍，采用 ADR（Architecture Decision Record）形式：背景 → 决策 → 备选 → 后果。每条决策与 `03_ARCHITECTURE.md` 的 12 项修订一一对应。R2.1 对 ADR-002/003/004 做加固（标 `R2.1 加固`），并新增 ADR-012/013。R2.2 再加固 ADR-002/013，并新增 ADR-014/015（仅增量）。

## ADR 索引

| ADR | 主题 | 对应 R2 修订项 | 状态 |
| --- | --- | --- | --- |
| ADR-001 | 唯一业务 API，不设独立 BFF | 1、2 | Accepted |
| ADR-002 | PostgreSQL RLS + 应用层双校验 | 3 | Accepted |
| ADR-003 | Transactional Outbox / Inbox | 4 | Accepted |
| ADR-004 | Order 编排 Payment/File/Delivery，依赖无环 | 5 | Accepted |
| ADR-005 | Redis 非核心业务事实源 | 6 | Accepted |
| ADR-006 | Worker 错误分类重试 + 受控重放 | 7 | Accepted |
| ADR-007 | Capability 拆为独立开关 | 8 | Accepted |
| ADR-008 | 四类币种分列 | 9 | Accepted |
| ADR-009 | Geo hint 不作法律判定 | 10 | Accepted |
| ADR-010 | P0 与 P0.5/P1/P2 编译期/计划期隔离 | 11 | Accepted |
| ADR-011 | 沙箱与生产环境/密钥隔离 | 12 | Accepted |
| ADR-012 | At-least-once 投递 + 持久化通道待确认 | R2.1-01 | Accepted（通道选型 OPEN） |
| ADR-013 | 管理员跨租户受控路径，不放宽 RLS | R2.1-03 | Accepted（R2.2 再加固） |
| ADR-014 | Consumer Receipt 持久化消费确认 | R2.2-01 | Accepted（设计声明未实测） |
| ADR-015 | 下载授权撤销边界：不宣称即时撤销 | R2.2-04 | Accepted（能力 OPEN-M0-10） |

---

## ADR-001：唯一业务 API，不设独立 BFF

- **背景**：R1 架构图含 "BFF / API 层"，多端（Storefront/Merchant/Admin）聚合需求易诱导在 BFF 复制业务规则，造成金额、权限、状态规则多处实现、行为分叉。
- **决策**：全系统只保留 NestJS 一套业务 API 实现业务规则；BFF 若存在仅为薄 DTO 编排且必须调用唯一 API，禁止复制或绕过领域规则。前端（Next.js）只呈现，不做权威计算与授权裁决。
- **备选**：① 各端独立 BFF 各自实现规则（否决：规则分叉、审计困难）；② 前端直接调用多个微服务（否决：暴露内部边界、授权分散）。
- **后果**：规则单一来源、可测可审；多端定制需通过 API 的 DTO/字段裁剪而非新规则。Review 检查"金额/费率/状态表只在后端定义"。

## ADR-002：PostgreSQL RLS + 应用层双校验（R2.1 加固）

- **背景**：多租户是硬约束；仅应用层校验存在遗漏风险，仅 RLS 又难覆盖物化视图/导出等旁路。R2.1 审查指出管理员跨租户可能成为"任意查询后门"，且需澄清 tenant_id 上下文的安全边界。
- **决策**：含 `tenant_id` 的表逐表 `ENABLE + FORCE RLS`（FORCE 约束表所有者）；应用角色**无 BYPASSRLS、非 superuser**；事务 `SET LOCAL app.tenant_id`，上下文缺失默认拒绝；应用层 Repository 仍注入 scope。**管理员跨租户走独立程序化受控路径**：限定 `SECURITY DEFINER` 拥有者、固定 `search_path`、限定操作范围与 EXECUTE 权限、参数化租户与原因，+ maker-checker + 限时 + 原因 + 审计；**不得成为一般应用任意查询能力，不得放宽 RLS 或给应用角色提权**。
- **备选**：① 仅应用层（否决：单点失效）；② 仅 RLS（否决：旁路对象不受保护）；③ 管理员共享高权限应用角色直查（否决：后门、不可审计）；④ 降低 RLS 强度方便查询（否决：违反不降 MUST 与隔离基线）。
- **后果**：纵深防御；必测无 context 0 行、连接池上下文残留、过期授权、IDOR、未授权管理员；明确声明 `app.tenant_id` **不是抵御所有应用入侵的唯一安全边界**（见 ADR-013 与 03 §18）。
- **R2.2 再加固**：`SECURITY DEFINER` 拥有者非 superuser、无 BYPASSRLS；应用/函数拥有者/管理员三角色分离；禁通用 SQL/任意表/任意条件 + 固定 search_path；DB 端校验租户范围+授权有效期+原因；maker-checker 不同人；授权撤销后每次调用复查、旧连接/旧任务失效；函数须登记+审查+版本化+部署审批+审计（详见 03 §4.1.1）。**设计声明，未实测。**

## ADR-003：Transactional Outbox / Inbox（R2.1 加固 · 见 ADR-012）

- **背景**：订单创建、支付事件、状态流转必须可靠发往 Worker；直接"提交 DB 后发消息"存在崩溃窗口导致丢事件或重复。
- **决策**：业务写入与 outbox 事件在**同一 DB 事务**提交；outbox-relay Worker 发布；消费端在**同一事务**完成 inbox 去重 + 业务状态更新 + 下一 outbox 写入。Inbox/Outbox 表落 PostgreSQL，是**唯一事件事实来源**；Redis 不承载事实。投递语义为 **At-least-once**，不宣称 Exactly-once。详见 ADR-012 与 `14_DATA_AND_EVENT_FLOW.md`。
- **备选**：① 双写（否决：无原子性）；② 纯 Redis 事件（否决：非事实源，重启丢失）。
- **后果**：事件不丢、可重放、幂等；增加 relay 延迟与表清理运维成本。

## ADR-004：Order 编排 Payment/File/Delivery，依赖无环（R2.1 统一事件语义）

- **背景**：R1 依赖图中 `payment → file` 反向连线易误解为支付成功后支付模块直接调文件/交付；R2 事件表仍把 PaymentSucceeded 的消费者写成 delivery+ledger，与"Order 编排"矛盾，R2.1 予以修正。
- **决策**：Order 为履约编排者；E-04 PaymentSucceeded 的消费者为 **Order（+ Finance 观察）**，**不含 Delivery、不含 Ledger**；Order 据权威支付事件 + 自身状态机在自身事务内产生 **E-09 FulfillmentReleased**（交付放行唯一权威）；Delivery **仅**消费 E-09 建 DownloadGrant（E-10），**不消费 E-04**；Finance/Ledger 经事件（E-07/E-03→E-12）处理，Payment 不直写 Ledger。Payment 不依赖 File/Delivery；File 为独立资产域。单向、无环。
- **备选**：① Payment 直接触发交付（否决：耦合、易成环、违背编排原则）；② Delivery 轮询 Payment（否决：耦合且延迟）；③ Payment 直写 Ledger（否决：账本事实来源混淆）。
- **后果**：边界清晰、可独立演进；权威链路 `Payment(E-04)→Order(E-09)→Delivery(E-10)→File`；E-01~E-15 生产者/消费者/幂等键/事务边界全表见 14 §4。

## ADR-005：Redis 非核心业务事实源

- **背景**：Redis 用于队列/缓存，若被当作订单/账本/能力开关的权威源，宕机或淘汰将造成状态丢失。
- **决策**：Redis 仅作队列、缓存、限流、短期幂等令牌；所有业务事实权威源为 PostgreSQL / 对象存储；缓存失效可完整回源重建；仅存于 Redis 的事实视为缺陷。
- **备选**：① Redis 作主状态存储（否决：持久化与一致性不满足财务要求）。
- **后果**：Redis 宕机不影响事实完整；缓存命中率与回源压力需监控。

## ADR-006：Worker 错误分类重试 + 受控重放

- **背景**：一律重试会把永久错误（签名错误、金额不符）反复放大，且未知状态重试可能造成重复扣款。
- **决策**：错误分三类——瞬时（退避重试）、确定性永久（直接 DLQ + 告警）、业务冲突（进 unknown_review，先 retrieve）；超时先查既有 reference 不新建；DLQ 保留 original_event_id/payload hash；人工重放限 Platform Admin/Finance + maker-checker + 原因，生成 replay_id 保持幂等链。
- **备选**：① 统一最大次数重试（否决：永久错误无意义、冲突错误危险）。
- **后果**：降低重复资金操作风险；需建设 DLQ 运营与审批流程。

## ADR-007：Capability 拆为独立开关

- **背景**：R1 把多能力集中在 registry 的 JSONB 子字段，任一总开关误开会连带启用未获批能力（违反 invariant 5）。
- **决策**：每个 canonical capability 一条 `CapabilitySwitch`，独立 approval_status/scope/evidence/live_enabled/effective_version；默认全 false；能力间不联动继承；判定任一 UNKNOWN/DISABLED/RESTRICTED 即 fail closed。
- **备选**：① 单总开关 + 能力数组（否决：粒度不足，易越权启用）。
- **后果**：启用精细可审计；配置项增多，需版本化与 evidence 绑定。

## ADR-008：四类币种分列

- **背景**：定价/展示/扣款/结算混用单列会导致历史订单被 FX 重写、展示金额与实际扣款不符（违反 invariant 12）。
- **决策**：Pricing / Display / Transaction / Settlement 四币种分字段存储；FX 报价快照不可变；展示币种≠扣款币种时强披露实际扣款金额与快照。
- **备选**：① 单 currency 列 + 运行时换算（否决：重写历史、披露风险）。
- **后果**：合规可复算；数据模型字段增加，UI 需展示多币种语义。

## ADR-009：Geo hint 不作法律判定

- **背景**：Edge 的 geo hint 来自 IP/header，可被伪造，不能决定法律所在地、corridor、KYC、税务或费率。
- **决策**：geo hint 仅用于路由/语言展示/性能；法律判定只依据已批准 CountryPolicy + MarketLaunchRecord + 法务意见；冲突以后者为准并记差异；未配置市场不进 Live。
- **备选**：① 以 IP 判定市场（否决：可伪造、合规风险）。
- **后果**：合规判定可审计；需维护 CountryPolicy 与市场准入记录。

## ADR-010：P0 与 P0.5/P1/P2 计划期隔离

- **背景**：范围蔓延会把 P0.5（自订域名、CMS 高级、详细计量等）塞进首版，违背 P0 六条核心流程纪律。
- **决策**：首版切片只含 P0；P0.5/P1/P2 仅预留数据与接口扩展点，不实现；模块级优先级见 `16_MODULE_PRIORITY_MATRIX.md`；Backlog 切片见 `11_P0_BACKLOG.md`。
- **备选**：① 顺手实现低优先级（否决：范围失控、测试负担）。
- **后果**：首版范围可控；需持续审查 PR 是否夹带非 P0 功能。

## ADR-011：沙箱与生产环境/密钥隔离

- **背景**：WorkBuddy 沙箱是开发/测试环境，不能默认当作生产数据库或生产密钥存储。
- **决策**：沙箱仅限设计、开发、自动化测试、本地预览；生产 DB/Redis/对象存储/Secret Manager 在独立受控环境，凭证隔离、沙箱不可直连生产；沙箱出现 secret 视为泄露并轮换。详见 `15_ENVIRONMENT_AND_DEPLOYMENT_PLAN.md`。
- **备选**：① 沙箱直连生产（否决：安全与合规不可接受）。
- **后果**：环境边界清晰；需独立生产环境与密钥治理流程（属 OPEN-M0-01）。

## ADR-012：At-least-once 投递 + 持久化消息通道待确认（R2.1-01）

- **背景**：R2 写"消息通道 / Redis 队列"，但 BullMQ 基于 Redis，其崩溃不丢消息取决于 AOF/复制配置；不能假定已满足可靠性，也不应宣称 Exactly-once。
- **决策**：明确 **At-least-once** 投递语义，正确性靠消费端幂等；**PostgreSQL outbox 表是唯一事件事实来源**——即使通道丢消息，也可由重新扫描 outbox 重投恢复。`published_at` 仅在通道**持久化 ack** 后更新。消费端在单事务内完成 inbox 去重 + 状态更新 + 下一 outbox 写入。Redis/BullMQ 仅作可选加速通道，决策前默认以 **PostgreSQL outbox 轮询**为权威路径。
- **备选**：① 宣称 Exactly-once（否决：不符合现实投递语义）；② 仅靠 Redis 队列作事实与去重（否决：非持久化事实源）；③ 改用持久化 broker（RabbitMQ 持久队列 / Kafka / PG 逻辑复制 / Debezium CDC）——列为可选方案，待评估。
- **后果**：可靠性不依赖消息通道；需确认 `OPEN-M0-07`（通道选型与持久化配置）与 `OPEN-M0-08`（Relay 轮询 vs CDC、重投窗口）。未经确认不得宣称通道已满足可靠性。
- **状态**：ADR 本体 Accepted；**通道选型 OPEN**。

## ADR-013：管理员跨租户受控路径，不放宽 RLS（R2.1-03）

- **背景**：管理员偶尔需要跨租户查询以支持审核/运维，但"通用跨租户查询接口"会变成后门，且不能靠给应用角色 BYPASSRLS 实现。
- **决策**：管理员跨租户走**独立程序化受控路径**（`SECURITY DEFINER` 函数固定拥有者 + 固定 `search_path` + 限定操作范围与 EXECUTE 权限 + 参数化租户与原因），叠加 maker-checker + 限时授权 + 原因记录 + 完整审计；**不得成为一般应用任意查询能力，不得降低 RLS 强度**。明确 `app.tenant_id` 上下文不是抵御所有应用入侵的唯一安全边界。
- **备选**：① 应用角色加 BYPASSRLS（否决：后门、违反最少权限）；② 放宽 RLS 策略加管理员例外（否决：削弱隔离基线）；③ 通用动态 SQL 查询接口（否决：无法限制范围、不可审计）。
- **后果**：管理员操作可审计可追溯；需建设限时授权与审批流程；必测未授权管理员越权、过期授权、连接池残留。⟵ R2.2 加固补充：拥有者非 superuser/无 BYPASSRLS、三角色分离、禁通用 SQL/任意表/任意条件、固定 search_path、DB 端校验租户+有效期+原因、maker-checker 不同人、撤销后旧连接/旧任务失效（每次调用复查授权不缓存）、函数登记/审查/版本化/部署审批/审计；不得降 RLS 强度。详见 03 §4.1.1（**设计声明，未实测**）。

## ADR-014：Consumer Receipt 持久化消费确认（R2.2-01）

- **背景**：R2.1 仅有 `published_at` 发布确认；Relay 发布后崩溃、通道 ACK 后丢数据、Consumer 提交后 ACK 丢失等场景下，仅靠扫描 `published_at IS NULL` 无法发现"已发布但未被消费确认"的事件，也无法证明副作用只执行一次。
- **决策**：区分**发布确认**（outbox published_at）与**消费确认**（PostgreSQL `Consumer Receipt` 表，唯一键 `(event_id, consumer_name)`）。Receipt 的 `PROCESSED` 必须与 inbox 去重 + 业务状态更新 + 下一 outbox 写入在**同一 T3 事务**提交。定期核对每条 PUBLISHED 事件应有消费者集合是否均有 PROCESSED Receipt，缺口进重投；超时先 retrieve 权威状态再安全重投；重投/重放**保留 original_event_id 不变**，replay_id 仅追踪。定义 Outbox/Inbox/Receipt/DLQ 保留清理规则与重放权限审计。**At-least-once，不宣称 Exactly-once。**
- **备选**：① 仅 published_at 判定闭环（否决：无法发现消费侧故障与通道丢数据）；② 依赖 broker/offset commit 作业务确认（否决：非原子、非持久化事实源）；③ 宣称 Exactly-once（否决：不符现实）。
- **后果**：可发现并处理已发布未确认事件；增加 Receipt 表与核对开销；确认阈值/通道语义待验证（OPEN-M0-07/08/09）。**设计声明，未实测。**

## ADR-015：下载授权撤销边界，不宣称即时撤销（R2.2-04）

- **背景**：退款/争议/侵权撤回时需撤销交付，但"撤销 Grant"不等于"已签发 URL 立即失效""CDN 立即停止服务""已下载文件可追回"。
- **决策**：明确区分 DownloadGrant 撤销、签名 URL 失效、CDN 缓存失效、进行中下载、已下载文件五类；默认按"已签发 URL 在 TTL 内可能仍可用、CDN purge 非即时、已开始下载不可中断、已下载不可撤销"设计。缓解手段：短 TTL + 服务端计数令牌（非仅靠 URL 计数）+ 对象版本化 + 扫描状态变更时停发新 Grant/撤销现有 Grant。任何"即时撤销"表述在实测证据到位前不得写入对外承诺。
- **备选**：① 宣称撤销后立即全面失效（否决：技术上无法保证）；② 无 TTL/无计数的长期 URL（否决：撤销与限次无从落实）。
- **后果**：撤回策略符合真实能力边界；对象存储/CDN 的 token 回调校验与 purge 时效待确认（OPEN-M0-10）。**设计声明，未实测。**
