# GCOS M0-01 · 03 系统架构设计（v2.2-R2.2 增量修订版）

> 仅工程设计，不含实现代码。B 路径所有 Provider 能力默认 `DISABLED`、`live_enabled=false`；不虚构 Airwallex endpoint／字段。
>
> **R2 修订说明**：本版在 v2.2-R1 基础上做**增量增强**，保留原有合理架构（分层、模块划分、依赖方向、租户隔离框架、技术选型、安全横切），不推翻重写。§1–§6 为就地补充，§7–§14 为新增章节，§15 为 12 项修订对照表。
>
> **R2.1 修订说明**：§16–§20 为 R2.1 加固（Outbox 语义、事件依赖、RLS 管理员跨租户、文件隔离）。
>
> **R2.2 定点补强说明**（仅增量，不推翻）：§4.1/§18 补强 **SECURITY DEFINER 权限边界**（拥有者非 superuser/无 BYPASSRLS、三角色分离、禁通用 SQL/任意表/任意条件、DB 端校验租户范围+授权有效期+原因、maker-checker 不同人、撤销后旧连接/旧任务失效）；§21 补强 **DownloadGrant 撤销边界**；§22 为 R2.2 修订对照表。所有新增均为**设计声明，未经实际运行测试**。
>
> **R2.1 修订说明**：针对工程审查做进一步加固，保留 R2 全部合理设计，仅增量修正五处——① Outbox/Inbox 采用 At-least-once（§2.3/§8/新增 §16）；② 统一 Payment/Order/Delivery 事件依赖（§3/新增 §17）；③ RLS 与管理员跨租户加固（§4.1/新增 §18）；④ File/Object Storage 隔离责任（§4/新增 §19）；⑤ P0 Subscription 范围见 16 文档。详见 §20 R2.1 对照表与 `17_R2_1_ENGINEERING_REVIEW.md`。

## 1. 完整系统架构图

```
┌──────────────────────────────────────────────────────────────────────────────────┐
│                              客户端层 (Clients)                                   │
│  官方站  |  店铺前台 /{store}  |  买家中心  |  商户工作台 /app  |  Admin /admin      │
│  (Guest/Buyer)   (Next.js SSR/CSR)      (Merchant)          (Platform)           │
│  仅负责呈现/交互/表单校验；不计算权威金额、不判定租户与权限、不持有密钥              │
└───────────┬──────────────────────────┬──────────────────────────┬─────────────────┘
            │ HTTPS                    │ HTTPS                    │ HTTPS
┌───────────▼──────────────────────────▼──────────────────────────▼─────────────────┐
│                           边缘层 (Edge / Gateway)                                 │
│  WAF · CDN · Rate Limit · TLS · Geo hint‡ · CSRF · 平台域名白名单 · 子域名路由        │
│  ‡ Geo hint 仅用于路由/语言展示建议/性能，绝不作为法律所在地或 corridor 判定依据      │
└───────────┬──────────────────────────────────────────────────────────────────────┘
            │
┌───────────▼──────────────────────────────────────────────────────────────────────┐
│                    唯一业务 API 层 (NestJS · Sole Business API)                    │
│  统一错误响应 · Idempotency-Key · Tenant Context Resolver(服务端) · RBAC 中间件     │
│  业务规则的唯一实现处：控制器→领域服务→状态机 reducer→不可变快照                     │
│  模块路由：identity tenant onboarding store catalog checkout order fee payment    │
│            finance subscription usage file notification support cms admin geo     │
│            security ops analytics                                                │
│  无独立 BFF 业务实现；如需聚合仅用薄 DTO 编排，禁止复制/绕过领域规则（见 §7）         │
└───────┬──────────────────────┬──────────────────────┬─────────────────────────────┘
        │                      │                      │
┌───────▼────────┐   ┌─────────▼──────────┐   ┌───────▼──────────────────────────┐
│ 领域服务        │   │ 集成服务            │   │ 状态机 / 领域引擎                  │
│ (Domain Svcs)  │   │ (Integration)      │   │ (Deterministic Reducer)          │
│ ·Order         │   │ ·Provider Adapter  │   │ ·Order / Payment / Fulfillment   │
│ ·Fee           │   │  (A: Mock          │   │ ·Refund / Dispute                │
│ ·Catalog       │   │   B: Airwallex†)   │   │ ·Trust case / Subscription       │
│ ·Ledger        │   │ ·Webhook Inbox§    │   │ 终态保护 · 非法转移 409 + 审计      │
│ ·Entitlement   │   │ ·Outbox Publisher§ │   │                                  │
│ ·Capability§   │   │ ·FX Quote Provider │   └──────────────────────────────────┘
└───────┬────────┘   │ ·Settlement Import │
        │            └─────────┬──────────┘
        │                      │ (server-side only, Secret Manager 注入)
┌───────▼──────────────────────▼──────────────────────────────────────────────────┐
│                        异步 Worker 层 (BullMQ + Redis)                           │
│  webhook-processor · file-scanner · notifier · billing-meter · reconciliation     │
│  outbox-relay · inbox-dedup                                                      │
│  重试分类 + 超时先 retrieve + DLQ + 受控人工重放(original_event_id/replay_id)       │
└───────┬──────────────────────────────┬───────────────────────────────────────────┘
        │                              │
┌───────▼──────────────────┐  ┌────────▼──────────────────────────────────────────┐
│ 数据层（权威事实源）        │  │ 外部依赖                                          │
│ ·PostgreSQL 16 (RLS)     │  │ ·对象存储 (私有 + 版本控制 + 对象锁)                │
│  - OLTP 主库 + 只读副本   │  │ ·Provider: A=Mock; B=Airwallex† (DISABLED)         │
│  - PITR/WAL 备份          │  │ ·FX 报价源 (需批准) ·邮件/SMS ·Secret Manager      │
│  - outbox / inbox 表      │  │ ·可观测栈 (metrics/log/trace)                      │
│ ·Redis§ (队列/缓存/限流)   │  │                                                  │
│  - 非核心业务事实源         │  │                                                  │
│ ·对象存储（文件事实源）      │  │                                                  │
└───────────────────────────┘  └──────────────────────────────────────────────────┘

† B 路径：仅在合同、官方文档、书面批准、逐市场审查、sandbox contract test 与
  Live sign-off 全部通过后启用；当前所有 capability = DISABLED，live_enabled=false。
§ R2 新增：Inbox/Outbox、独立 Capability 服务、Redis 非事实源定位，详见 §8/§9/§11。
```

## 2. 前端、后端、Worker 模块划分

### 2.1 前端职责（Next.js Web Apps）

| 应用               | 用户          | 关键页面（仅 IA，本阶段不建页面）              | 状态管理            |
| ---------------- | ----------- | ------------------------------- | --------------- |
| 官方站              | 公开          | 首页/功能/定价/文档/帮助/法律               | 静态 + CMS 内容     |
| Storefront       | Guest/Buyer | 店铺首页/商品详情/购物车/结账/订单中心           | SSR + 服务端 Quote |
| Merchant Console | 商户          | 概览/准入/店铺/商品/订单/结算中心/团队/账单       | RBAC 驱动菜单       |
| Admin Console    | 平台          | 审核/政策/Capability/支付/财务/风控/审计/开关 | 强认证 + 审计        |

**Next.js 只负责**：SSR/CSR 渲染、页面路由与 i18n、表单的前端校验与交互、展示服务端下发的 Quote/金额/状态、维护 UI 态（购物车草稿、筛选、语言偏好）。

**Next.js 禁止**：权威金额计算与费率判定、租户/权限的最终裁决、Provider 直连调用、读取或持有任何 secret、把 `tenant_id` 作为授权输入回传、决定是否放行交付。前端传入的 `tenant_id`、金额、费率、账户 ref 一律视为不可信输入（见 §7）。

### 2.2 后端职责（NestJS · 唯一业务 API）

按 21 个领域模块组织（见 `01_PRODUCT_MAP.md` §3），每个模块提供：

- 控制器层：统一错误响应 `{error:{code,message,details,request_id}}`、Idempotency-Key、分页、审计钩子。**仅做鉴权、参数校验、DTO 装配与领域服务调用，不实现业务规则**。
- 服务层：**业务规则的唯一实现处**——Quote 冻结、费率计算、状态机 reducer、不可变快照写入、能力判定。
- 数据层：Repository + PostgreSQL RLS + tenant scope 强制注入（见 §4）。
- 集成层：Provider Adapter（策略模式）、Webhook Inbox、Transactional Outbox Publisher、FX Quote、Settlement Import。

**唯一业务 API 原则**：全系统只有 NestJS 这一套业务 API 实现业务规则；**不存在独立 BFF 服务**。若因多端聚合确需 BFF，它只能是薄编排层（调用唯一 API + DTO 组合），**禁止复制、实现或绕过任何业务规则**（见 §7）。

### 2.3 Worker（异步处理）

| Worker            | 队列              | 重试分类                | 超时处理                  | 失败后                       |
| ----------------- | --------------- | ------------------- | --------------------- | ------------------------- |
| webhook-processor | provider-events | 瞬时→退避；确定错误→DLQ   | 超时先 retrieve 权威状态      | DLQ + 告警；受控幂等重放         |
| file-scanner      | file-scan       | 3 次（1m/5m/15m）     | 扫描超时保持 QUARANTINED   | 不放行下载                    |
| notifier          | notifications   | 5 次瞬时重试            | 不回滚业务状态              | DLQ；不重发已确认通知             |
| billing-meter     | usage-billing   | 可重跑，period key 幂等  | 不跨 period 重复开票        | 差异进 reconciliation case   |
| reconciliation    | reconciliation  | 批次重试 3 次           | 报告拉取超时重试              | 差异进 reconciliation case   |
| outbox-relay§     | outbox          | 瞬时→退避；确定错误→DLQ   | 发布超时保留未发布状态          | 不丢事件；按行重发               |
| inbox-dedup§      | inbox           | 去重幂等，不重复消费        | —                     | 重复事件直接丢弃并记录             |

§ R2 新增。重试分类、超时阈值、DLQ 与人工重放权限的完整规则见 §10。

## 3. 模块依赖关系

> R2 重点修订：重新整理 **Payment / Order / File / Delivery** 的依赖方向，消除原先图里 `payment → file` 的反向连线歧义。核心原则：**Order 是编排者；Payment 不依赖 File/Delivery；Delivery 依赖 Order 与 File；File 是独立资产域**。依赖单向，无环。

```
                    ┌──────────────┐
                    │   identity   │  (被所有模块依赖)
                    └──────┬───────┘
                           │
                    ┌──────▼───────┐
                    │    tenant    │  ( tenant context / RLS 根 )
                    └──────┬───────┘
        ┌──────────────────┼────────────────────┐
        │                  │                    │
┌───────▼──────┐   ┌───────▼────────┐   ┌───────▼────────┐
│  onboarding  │   │     geo/policy │   │   admin/audit  │
└───────┬──────┘   └───────┬────────┘   └────────────────┘
        │                  │  (费率/国家/能力策略)
┌───────▼──────┐   ┌───────▼────────┐
│    store     │   │      fee       │
└───────┬──────┘   └───────┬────────┘
        │                  │
┌───────▼──────┐   ┌───────▼────────┐   ┌────────────────┐
│   catalog    │──►│   checkout     │──►│     order      │◄───┐
└───────┬──────┘   │ (quote/FX)     │   │  (编排者)        │    │
        │          └────────────────┘   └───┬────────┬────┘    │
        │                                   │        │         │
        │                          ┌────────▼──┐  ┌──▼──────┐   │
        │                          │  payment  │  │ delivery│   │
        │                          │ (不依赖    │  │ (依赖    │   │
        │                          │  file/    │  │  order) │   │
        │                          │  delivery)│  └──┬──────┘   │
        │                          └────────┬──┘     │          │
┌───────▼──────┐                            │   ┌────▼──────┐   │
│    file      │◄───────────────────────────┼───│   (file)  │   │
│ (独立资产域)  │   delivery 读取/授权引用资产    │   └───────────┘   │
└───────┬──────┘                            │                  │
        │                          ┌────────▼───┐              │
        │                          │  finance   │◄─────────────┘
        │                          │ (仅经 Ledger)│◄─ reconciliation
        │                          └────────────┘
┌───────▼────────────────────────────────────────────────┐
│ notification · support · subscription · usage · cms    │
│ security · ops · analytics · capability(独立开关)        │
│ (横切，被各模块调用；不反向依赖业务模块)                    │
└────────────────────────────────────────────────────────┘
```

**四类模块依赖规则（R2 明确，R2.1 统一事件语义）**：

1. **Order → Payment**：订单创建后发起支付；Payment 通过权威事件（E-04 PaymentSucceeded）回写 Order 状态（经状态机 reducer），**Payment 不直接调用 Order 内部方法**。
2. **Payment ⊥ File / Delivery / Ledger**：Payment 模块**不依赖** File、Delivery；**PaymentSucceeded 不得直接放行 Delivery，也不得直接写入 Ledger 核心表**。
3. **Order 是履约编排者**：Order 收到权威 Payment 事件（E-04）后，结合**自身状态机**在自己的事务内产生履约放行事件（E-09 FulfillmentReleased）；这是交付放行的唯一权威来源。
4. **Delivery → Order + File**：Delivery **仅**消费 Order 发出的 E-09 权威履约事件，经五项校验（见 §19）后建立 DownloadGrant（E-10）；**Delivery 不消费 E-04**。
5. **Finance/Ledger 经事件处理**：Payment/Refund 事件由 Finance 观察、Ledger 经事件（E-07/E-03）append-only 记账（E-12）；Payment 不直写 Ledger。
6. **File 独立**：文件扫描、存储、授权属独立资产域，不感知订单/支付状态；DB 元数据由 RLS 保护，实际档案由对象存储 IAM 保护（见 §19）。

**权威交付链路**：`Payment(E-04) → Order(E-09，状态机判定) → Delivery(E-10，五项校验) → File(提供字节)`。

依赖原则：单向依赖；领域服务不反向依赖 API 层；所有跨租户操作经 tenant context；财务写入只经 Ledger 服务（append-only）；**无循环依赖**（检查结果见 §15 与最终核验）。

## 4. 多租户隔离架构

| 层     | 隔离机制                                       | 关键规则                                              |
| ----- | ------------------------------------------ | ------------------------------------------------- |
| 入口    | 平台受控域名 + 子域名路由                             | 自定义域名不得作为登录信任依据；Cookie/CORS/OAuth redirect 用平台白名单 |
| 认证    | Session + MFA + 服务端 tenant context         | tenant_id 从身份上下文解析，不信任 header/query/body          |
| 授权    | RBAC + 服务端 scope 检查                        | 每次读写导出下载与后台任务都校验 membership                       |
| 数据    | PostgreSQL RLS（tenant_id 强制谓词）+ 应用层双校验     | 跨租户 IDOR 测试全部拒绝（404/403，不泄露存在性）                   |
| 缓存    | Redis key 前缀含 tenant_id                    | 禁止跨租户命中；Redis 非事实源（§11）                          |
| 文件    | DB 元数据由 RLS 保护；对象存储由 IAM/Bucket Policy/租户路径/短效签名保护 | 两层独立；越租户签名 URL 拒绝；下载前五项校验见 §19             |
| 搜索/导出 | 查询注入 tenant scope；导出审批 + 审计                | 不得通过 filter 注入切换租户                                |
| 后台任务  | Job payload 携带 tenant_id，worker 端再次 RLS 校验 | 防止后台越权                                            |
| 管理员   | 程序化受控路径 + 明确权限、原因、限时授权、maker-checker、完整审计 | 非一般应用任意查询；不放宽 RLS、不给 BYPASSRLS；见 §18        |

隔离验收：至少 2 租户、2 买家、多角色；证书、限流、掩码与审计见 `10_TEST_STRATEGY.md`。

### 4.1 R2 补充 / R2.1 加固：PostgreSQL RLS 具体实施约束

> 以下为**设计约束**（非业务实现代码），migration 必须逐条审查。R2.1 新增管理员跨租户的最小权限边界与上下文非唯一边界声明（详见 §18）。

1. **逐表启用**：所有含 `tenant_id` 的表（含分区子表、继承子表）必须 `ENABLE ROW LEVEL SECURITY` 且 `FORCE ROW LEVEL SECURITY`；只启用父表而漏掉子表视为缺陷。`FORCE` 确保表所有者也受策略约束。
2. **最小权限连接**：应用角色**不得拥有 `BYPASSRLS`**，也**不得是 superuser**；migration/运维高权限角色独立、仅受控使用并全程审计。禁止以"方便查询"为由给应用角色 `BYPASSRLS`。
3. **上下文注入**：事务开始由服务端从身份上下文解析租户，执行 `SET LOCAL app.tenant_id = <id>`（事务级）；**禁止**客户端传入 tenant_id 直接用于 SET；连接归还池前必须清理上下文（见 §18 连接池测试）。
4. **策略语义**：策略 `USING`/`CHECK` 均以 `current_setting('app.tenant_id', true)` 为准；上下文缺失/为空/非法时**默认拒绝**（匹配 0 行），不得回退为"全部可见"。
5. **双校验**：RLS 是最后防线，应用层 Repository 仍强制注入 tenant scope；两处都要有，任一处缺失都阻断合入。
6. **管理员跨租户（R2.1 加固）**：管理员跨租户访问**不得成为一般应用任意查询能力**；走独立受控程序化路径，鉴权、范围、时限、审计齐全（详见 §18）。绝不以降低 RLS 强度或放大应用角色权限来满足管理员查询。
7. **Worker 上下文**：每个 job payload 携带 tenant_id，worker 处理前 `SET LOCAL` 再读写；无 tenant_id 的后台任务拒绝执行。
8. **旁路对象**：物化视图、外键级联、COPY、导出任务不自动受 RLS 保护，须显式注入 scope 并纳入测试。
9. **验证（R2.1 扩充）**：必须测试无 tenant context（0 行）、连接池上下文残留、过期授权、IDOR 矩阵、未授权管理员跨租户；跨租户读/写/导出/下载全部拒绝（404/403，不泄露存在性）。
10. **上下文非唯一安全边界（R2.1 声明）**：`app.tenant_id` 上下文是数据层隔离机制，**不是抵御所有应用入侵（如应用层 RCE、服务端请求伪造、越权 API）的唯一安全边界**；仍依赖认证、RBAC、输入校验、审计等多层防御。不得把"设置了 tenant_id"当作系统整体安全的充分条件。

**4.1.1 SECURITY DEFINER 权限边界（R2.2-02 加固 · 设计声明未实测）**：

管理员跨租户受控路径若采用 `SECURITY DEFINER` 函数，必须满足以下全部约束（缺一视为缺陷、阻断合入）：

1. **拥有者身份**：函数拥有者**不得是 superuser**、**不得拥有 `BYPASSRLS`**；使用专为此路径创建的低权限角色，仅拥有该函数所需对象的最小权限。
2. **三角色分离**：**应用角色**、**函数拥有者角色**、**管理员（调用者）角色**必须互相分离；禁止应用角色同时是函数拥有者，禁止管理员角色拥有底层表直接权限。
3. **禁止通用执行**：禁止通用 SQL 执行接口、禁止任意表名/列名参数、禁止任意 WHERE/查询条件；函数只接受**受限参数**（如特定 entity_type + 明确 id + 操作原因），内部使用**固定 SQL** 与固定 `search_path`（`SET search_path = pg_catalog, <fixed schema>`，避免 search_path 劫持）。
4. **数据库端三重校验**：函数内部必须校验 ① 租户范围（目标对象 tenant_id 在授权范围内）；② 授权有效期（当前时间在限时授权窗口内）；③ 操作原因（非空、符合格式）。三项均在 DB 端执行，不信任应用层传入的判定结果。
5. **maker-checker 不同人**：审批者（maker）与执行者（checker）**不得为同一操作者**；DB 端记录两者身份，禁止绕过。
6. **授权撤销即时生效**：授权撤销后，**旧连接、旧后台任务不得继续使用过期授权**——每次函数调用都在 DB 端复查授权状态（不缓存授权结果于连接/任务）；长任务需在执行中途再次校验，失效即中止。
7. **函数治理**：每个 `SECURITY DEFINER` 函数须有登记（用途、拥有者、参数、搜索路径、权限范围）、代码审查、版本管理（随 migration 版本化）、部署审批与完整审计日志（调用者、maker/checker、租户、原因、时间、结果）；禁止动态生成 SQL 拼接用户输入。
8. **不得降低 RLS 强度**：管理员查询需求**不得**通过放宽 RLS 策略、给应用角色提权或提供通用跨租户查询接口实现；`app.tenant_id` 上下文不是唯一安全边界（见第 10 条）。

**4.1.2 DEFINER 执行上下文与 RLS 适用性（M0 冻结前检查 CHECK-02 · 设计声明未实测）**：

- **租户上下文来源**：`SECURITY DEFINER` 函数以**函数拥有者身份**执行，`current_setting('app.tenant_id')` 继承调用事务的 `SET LOCAL` 值；该函数**不得**自行 `SET` 或重置租户上下文来扩大可见范围。跨租户操作的目标租户 id 作为**受限参数**传入，并在函数内校验"目标租户 ∈ 当前授权范围"（§4.1.1 第 4 条），而非靠切换上下文绕过 RLS。
- **调用者不能伪造上下文**：客户端传入的 tenant_id/header/query/body 一律不作为授权依据（§4.1 第 3 条）；函数从**服务端身份上下文 + DB 端授权记录**解析调用者与授权范围，不信任 `app.tenant_id` 作为"已授权"的证明（它是隔离谓词，不是授权凭证，见第 10 条）。
- **权限边界**：函数拥有者角色仅具该函数所需最小对象权限，**不拥有**底层表的通用读写权限（§4.1.1 第 1–2 条）；管理员调用者无底层表直接权限；三者分离。
- **FORCE RLS 适用性**：租户表逐表 `ENABLE + FORCE ROW LEVEL SECURITY`（§4.1 第 1 条）。**FORCE 对表所有者同样生效**，因此函数拥有者即使是表所有者也受 RLS 谓词约束；函数**不得**以 BYPASSRLS/superuser 身份绕过（拥有者禁忌见 §4.1.1 第 1 条）。跨租户授权范围在函数内以参数化谓词实现，仍受 RLS 框架约束，**不放宽策略本身**。
- **maker-checker 保持**：管理员受控跨租户操作维持审批者≠执行者、限时授权、原因、完整审计（§4.1.1 第 5 条 + §18），不因 DEFINER 执行而跳过。
- **M1 必测安全项（设计声明，未实测；须在实际 PostgreSQL 环境执行，通过前不得宣称安全）**：① 无 tenant context 查询返回 0 行；② 连接池借还后上下文无残留；③ FORCE RLS 对函数拥有者生效（以拥有者身份直查越租户返回 0 行）；④ 伪造 tenant_id/header 无法越权；⑤ DEFINER 函数拥有者确无 BYPASSRLS/非 superuser；⑥ 三角色权限边界（应用/拥有者/管理员互不能越界）；⑦ 过期/撤销授权后旧连接与旧任务被拒；⑧ 未授权管理员跨租户被拒且无存在性泄露；⑨ maker-checker 同人被拒；⑩ search_path 劫持测试；⑪ 通用 SQL/任意表名/任意条件注入被拒；⑫ IDOR 矩阵。测试脚本与结果随 M1 交付，未执行前一律标注"未实测"。

## 5. 技术选型建议（工程起点，非已确认决策）

| 层     | 选型                                       | 理由                             |
| ----- | ---------------------------------------- | ------------------------------ |
| 前端    | Next.js + TypeScript + Tailwind          | SSR 店铺 SEO + 固定模板；与参考包结构一致     |
| 后端    | Node.js/TypeScript（NestJS 模块）            | 唯一业务 API；与参考包 Express 后端兼容      |
| 数据库   | PostgreSQL 16（RLS、JSONB、ULID CHAR(26)）   | 事务、不可变账本、i18n JSONB、RPO/PITR   |
| 缓存/队列 | Redis + BullMQ                           | 队列/缓存/限流；**非核心业务事实源**（§11）   |
| 对象存储  | S3 兼容私有存储 + 版本控制/对象锁                     | 文件安全矩阵、扫描隔离                    |
| 部署    | 容器化 + 环境隔离（local/dev/staging/production） | Secret Manager、Live Gate、CI 门禁 |

> 具体云厂商、公司主体、结算币种为 OPEN_DECISION（EXT 系列），不在本阶段决定。
> **WorkBuddy 沙箱不得默认作为生产数据库或生产密钥存储**（R2 新增，见 §13 与 `15_ENVIRONMENT_AND_DEPLOYMENT_PLAN.md`）。

## 6. 安全与合规横切约束

- Secrets 仅在 Secret Manager；前端/日志/Git/文档/AI 对话不得含真实密钥。
- 金额用整数 minor units 或 Decimal；禁止 IEEE-754；费率用 basis points + half-up。
- 账本 append-only；更正用 reversal/adjustment；禁止 ON DELETE CASCADE 删财务历史。
- Webhook：验签 + 时间窗 + 防重放 + 唯一 event id + 先持久化后 ACK + 异步处理。
- 每个转移与高风险操作写审计；maker-checker 用于 Owner 变更、退款审批、财务核销。
- CI 门禁：typecheck/lint/unit/integration/contract test，关键分支覆盖率 100%，Secret 扫描。
- R2 补充：Geo hint 不作法律判定（§12）、四类币种分列（§9）、能力独立开关（§8）、关键事件 Outbox 保障（§7）、优先级模块隔离（§14）。

## 7. R2 新增：唯一业务 API 与前后端职责边界

**目标**：消除"业务规则多处实现"风险，保证规则单一来源、可审计、可测试。

| 维度 | Next.js 前端 | NestJS 唯一业务 API |
| --- | --- | --- |
| 金额/费率 | 只展示服务端 Quote | 唯一计算与冻结处 |
| 权限/租户 | 只做菜单呈现 | 唯一裁决（RBAC + tenant scope + RLS） |
| 状态流转 | 只展示状态 | 唯一状态机 reducer |
| Provider | 不直连 | 唯一 Adapter 调用点（服务端密钥） |
| 校验 | 前端体验性校验（可绕过） | 服务端权威校验（不可绕过） |
| BFF | 无 | 不存在独立 BFF 业务实现；薄聚合亦须调用本层，禁止复制规则 |

**判定规则**：任何业务规则若同时出现在前端与本 API，或出现在本 API 之外的第二处实现，即视为缺陷。Code review 与 lint 检查"金额计算函数、费率常量、状态转移表"是否只在后端领域层定义。

## 8. R2 新增：Provider Capability Registry 拆分为独立能力开关

> 原 R1 把 capabilities 作为 registry 的 JSONB 子字段集中描述；R2 改为**每个能力一条独立开关记录**，避免"一个总开关误开全部能力"。详表见 `08_PROVIDER_CAPABILITY_MAPPING.md`。

| 设计点 | R2 约束 |
| --- | --- |
| 粒度 | 每个 canonical capability（connected_account / payment_create / fee_allocation / refund / dispute / payout / reserve / negative_balance / settlement_report / webhook）独立一条 `CapabilitySwitch` |
| 独立状态 | 每条独立维护 `approval_status`、`scope`（国家/商户类型/币种/支付方式）、`evidence_refs`、`live_enabled`、`effective_version` |
| 默认 | 全部 `live_enabled=false`；未获证据即 `NOT_EXPOSED`/`NOT_APPROVED` |
| 不联动 | payment_create 获批**不代表** fee_allocation / payout 获批；能力间不自动继承启用 |
| 判定 | `getCapabilities(corridor, merchant)` 返回逐能力状态；任一 `UNKNOWN`/`DISABLED`/`RESTRICTED` → fail closed |
| 审计 | 每次开关变更写 maker-checker + 原因 + 生效时间；旧订单引用快照不受影响 |

## 9. R2 新增：四类币种分离

> 遵循 PRD invariant 12：定价、展示、扣款、结算币种必须分开保存；FX 用报价快照，不重写历史。

| 币种 | 含义 | 使用处 | 规则 |
| --- | --- | --- | --- |
| **Pricing Currency** | 商品/报价的标价币种 | 商品、Quote 标价 | 标价来源，不等于扣款 |
| **Display Currency** | 买家看到的展示币种 | Storefront 呈现 | 由 locale/偏好决定；不用于权威金额计算 |
| **Transaction Currency** | 实际扣款/授权币种 | Quote 冻结、PaymentIntent | 结账前显示实际扣款金额；冻结后不可变 |
| **Settlement Currency** | Provider 与商户结算币种 | Settlement/Payout 报告 | 仅来自 Provider 事实，不本地推导 |

**约束**：数据模型禁止用单一 `currency` 列；四类分列存储。展示币种 ≠ 扣款币种时必须展示实际扣款金额与 FX 快照（rate/source/quoted_at/expires_at/rounding_delta/quote_hash）。FX 快照不可变，历史订单不重算。

## 10. R2 新增：Worker 重试分类、超时、DLQ 与人工重放权限

**重试分类（按错误性质，不一律重试）**：

| 类别 | 例子 | 处理 |
| --- | --- | --- |
| 瞬时错误 | 网络抖动、5xx、429 限流 | 指数退避 + jitter，达到最大次数进 DLQ |
| 确定性/永久错误 | 4xx 校验失败、签名错误、字段不符 | 不重试，直接 DLQ + 告警（重试无意义） |
| 业务状态冲突 | 乱序事件、金额/币种/账户不符 | 不盲目重试；进 `unknown_review`，先 retrieve 权威状态 |

**超时**：支付/退款/账户类操作超时一律**先 retrieve 既有 reference**，禁止在未知状态新建付款或退款；读超时与写超时分别设阈值。

**DLQ**：保留 `original_event_id`、payload hash、失败原因、尝试次数、租户、入队时间；仅授权角色可见；告警分级 P0/P1。

**人工重放权限**：仅 Platform Admin / Finance（按队列授权）+ maker-checker + 填写原因；重放生成 `replay_id` 并保留 `original_event_id` 以维持幂等链；普通商户/客服**禁止**重放支付或财务事件；重放必须幂等，不得产生重复扣款/重复分录。

## 11. R2 新增：Redis 不是核心业务事实源

**定位**：Redis 仅用于队列、缓存、限流、幂等短期令牌。**它可被淘汰、重启、失联后重建，不得是任何权威业务事实的唯一来源**。

| 事实 | 权威来源（不可由 Redis 替代） | Redis 的角色 |
| --- | --- | --- |
| 订单/支付/退款/争议状态 | PostgreSQL（状态机 + 事件历史） | 缓存，可失效回源 |
| 账本余额与分录 | PostgreSQL Ledger（append-only） | 不缓存权威余额 |
| 能力开关状态 | PostgreSQL CapabilitySwitch | 缓存需带版本，失效回源 |
| 文件资产 | 对象存储 | 不存文件内容 |
| 队列任务 | Redis/BullMQ | 队列本身；但**事实**以 DB outbox 为准 |

**约束**：任何仅存在于 Redis 的业务事实视为缺陷；缓存失效后必须能从 DB/对象存储完整重建；Redis 宕机不得导致订单/支付状态丢失或账本不一致。

## 12. R2 新增：Geo hint 与法律所在地判定边界

- Edge 层的 geo hint **仅**用于：CDN 路由、语言/展示币种建议、性能与限流分区。
- **法律所在地 / 司法辖区 / corridor 资格 / KYC / 税务 / 消费者权利 / 费率适用**只能依据已批准的 `CountryPolicy` + `MarketLaunchRecord` + 法务意见（见 EXT 决策与合规登记）。
- 禁止把 IP、`X-Forwarded-For` 等可伪造 header 或 geo hint 作为上述判定的唯一或决定性依据。
- geo hint 与 `CountryPolicy` 冲突时**以后者为准**，并记录差异供审计；未配置市场不进 Live。

## 13. R2 新增：沙箱与生产边界

- **WorkBuddy 沙箱仅用于**：设计、开发、自动化测试与本地预览。
- **禁止**在沙箱存放生产数据、真实密钥、生产数据库连接、Provider 生产凭证。
- 生产 PostgreSQL / Redis / 对象存储 / Secret Manager 部署在独立受控环境，与沙箱凭证隔离，沙箱不可直连生产。
- 部署与密钥治理详见 `15_ENVIRONMENT_AND_DEPLOYMENT_PLAN.md`；沙箱中出现的任何 secret 一律视为泄露并轮换。

## 14. R2 新增：开发计划中 P0 与 P0.5/P1/P2 严格区分

- 首版（M0–M8 的 P0 切片）只含 P0 模块；P0.5/P1/P2 模块**不进首版**，仅在数据模型/接口预留扩展点。
- 模块级优先级与首版包含与否见 `16_MODULE_PRIORITY_MATRIX.md`；Backlog 切片见 `11_P0_BACKLOG.md`。
- 禁止把 P0.5（自订域名、CMS 高级、详细计量、CAT-006/007、NOT/SUP 高级）或 P1/P2 功能以"顺手实现"方式塞入首版。

## 15. R2 修订对照表（12 项）

| # | 修订要求 | 落实位置 | 处理 |
| --- | --- | --- | --- |
| 1 | 明确 Next.js / NestJS 职责 | §1 客户端注释、§2.1、§2.2、§7 | 前端只呈现、后端唯一裁决，职责表固化 |
| 2 | 唯一业务 API，禁 BFF 重复规则 | §1 API 层、§2.2、§7 | 移除独立 BFF 业务实现；薄聚合亦禁复制规则 |
| 3 | PostgreSQL RLS 具体约束 | §4.1 | 9 条实施约束（逐表 FORCE、最小权限、SET LOCAL、默认拒绝等） |
| 4 | Transactional Outbox / Inbox | §1、§2.3、§8 外、§14+ | 新增 outbox-relay/inbox-dedup Worker，详见 14 文档 |
| 5 | 重整 Payment/Order/File/Delivery 依赖 | §3 | Order 编排；Payment 不依赖 File/Delivery；File 独立 |
| 6 | Redis 非核心事实源 | §1、§5、§11 | 明确定位与"事实权威来源表" |
| 7 | Worker 重试分类/超时/DLQ/重放权限 | §2.3、§10 | 错误分类表 + 超时先 retrieve + 重放权限约束 |
| 8 | Capability Registry 拆独立开关 | §1、§8 | 每能力一条 CapabilitySwitch，默认禁用不联动 |
| 9 | 四类币种分开 | §9 | Pricing/Display/Transaction/Settlement 分列 |
| 10 | Geo hint 不作法律判定 | §1、§12 | 仅路由/展示；法律判定依 CountryPolicy |
| 11 | P0 与 P0.5/P1/P2 严格区分 | §14 | 首版只含 P0；见 16 矩阵 |
| 12 | 沙箱非生产 DB/密钥 | §5、§13 | 沙箱仅限开发；生产环境与密钥隔离 |

## 16. R2.1 加固：Outbox/Inbox 语义与可靠性

- 投递语义为 **At-least-once**，明确**不得宣称 Exactly-once**；正确性靠消费端幂等（见 `14_DATA_AND_EVENT_FLOW.md` §2）。
- Outbox Relay 仅在**通道持久化确认**后更新 `published_at`；崩溃/重投/队列丢失/Worker 崩溃的恢复全部以 PostgreSQL outbox 表为事实兜底（14 §3.4）。
- **消息通道持久化尚未确认**：Redis/BullMQ 的持久化配置是否满足要求列为 `OPEN-M0-07/08`，决策前默认以 PostgreSQL outbox 轮询为权威路径，Redis 仅可选加速，**不得假定已满足**。
- Consumer 必须在同一 DB 事务完成 inbox 去重 + 业务状态更新 + 下一个 outbox 写入（14 §3.6）。

## 17. R2.1 加固：Payment/Order/Delivery 事件依赖统一

- **Order 是履约编排者**：E-04 PaymentSucceeded 的消费者为 Order（与 Finance 观察），**不含 Delivery、不含 Ledger**。
- Order 据权威支付事件 + 自身状态机，在自己的事务内产生 E-09 FulfillmentReleased——这是交付放行的唯一权威来源。
- Delivery **仅**消费 E-09 建立 DownloadGrant（E-10），**不消费 E-04**；Payment 不依赖 File/Delivery。
- Finance/Ledger 经事件处理（E-07/E-03→E-12），Payment 不直写 Ledger 核心表。
- 权威链路：`Payment(E-04) → Order(E-09) → Delivery(E-10) → File`。E-01~E-15 全表见 14 §4。

## 18. R2.1 加固：管理员跨租户与 RLS 边界

- 应用角色**无 BYPASSRLS**、非 superuser；租户表逐表 `ENABLE + FORCE RLS`。
- 管理员跨租户**不是一般应用任意查询能力**：走独立受控程序化路径（限定 `SECURITY DEFINER` 拥有者、固定 `search_path`、限定操作范围与 EXECUTE 权限、参数化租户与原因），+ maker-checker + 限时授权 + 原因记录 + 完整审计。
- **不得以降低 RLS 强度**或给应用角色提权来解决管理员查询；无"通用跨租户查询接口"。
- 必测：无 tenant context（0 行）、连接池上下文残留（借还清理）、过期授权失效、IDOR、未授权管理员越权。
- 声明：`app.tenant_id` 上下文**不是抵御所有应用入侵的唯一安全边界**，需认证/RBAC/校验/审计多层防御。
- **R2.2-02 补强**：`SECURITY DEFINER` 拥有者非 superuser、无 BYPASSRLS；应用角色/函数拥有者/管理员三角色分离；禁通用 SQL/任意表/任意条件、固定 search_path；DB 端校验租户范围+授权有效期+操作原因；maker-checker 不同人；授权撤销后旧连接/旧任务失效（每次调用复查授权，不缓存）；函数须登记+审查+版本化+部署审批+审计。详见 §4.1.1 与 ADR-013。**不得以降低 RLS 强度满足管理员查询。**

## 19. R2.1 加固：File 与 Object Storage 隔离责任

- **PostgreSQL 文件元数据**（ObjectAsset、租户关联、ScanResult、DownloadGrant）由 **RLS** 保护；**对象存储实际档案**由 **IAM + Bucket Policy + 租户隔离路径 + 私有访问 + 短效签名**保护。两层独立，互不替代。
- DownloadGrant 建立前**五项强制校验**：① 订单租户归属；② 订单履约状态（须有 E-09，非直接看支付成功）；③ 商品版本与资产关联；④ 资产扫描状态 CLEAN；⑤ Grant 短效/限次/绑定订单/可撤销。
- **File 不自行判定支付成功或订单可交付**；放行权威在 Order，Delivery 执行校验，File 只提供字节。
- **R2.2-04 补强**：撤销边界须区分 DownloadGrant 撤销 / 签名 URL 失效 / CDN 缓存失效 / 进行中下载 / 已下载文件（详见 `14_DATA_AND_EVENT_FLOW.md` §7.4）；默认按"已签发 URL 在 TTL 内可能仍可用、CDN purge 非即时、已下载文件不可撤销"设计，**不宣称即时撤销**；短 TTL + 服务端计数令牌 + 对象版本化 + 扫描状态变更加严；能力限制列 OPEN-M0-10。

## 20. R2.1 修订对照表（5 项）

| 项 | 修订 | 落实位置 | 影响文件 |
| --- | --- | --- | --- |
| R2.1-01 | Outbox/Inbox At-least-once + 完整恢复 | §16、14 §2/§3 | 03, 13(ADR-003), 14, 12(OPEN-M0-07/08) |
| R2.1-02 | 统一 Payment/Order/Delivery 事件依赖 | §3、§17、14 §4/§5 | 03, 13(ADR-004), 14 |
| R2.1-03 | RLS 与管理员跨租户加固 | §4/§4.1、§18 | 03, 13(ADR-002), 12(如需) |
| R2.1-04 | File/Object Storage 隔离责任 | §4、§19、14 §7 | 03, 14 |
| R2.1-05 | P0 Subscription 范围 | 见 16 文档 | 16 |

## 21. R2.2 加固汇总（定点补强）

| 项 | 补强内容 | 落实位置 | 影响文件 |
| --- | --- | --- | --- |
| R2.2-01 | 已发布事件丢失恢复：发布确认 vs 消费确认、Consumer Receipt、五故障恢复、确认缺口检测、超时重投、保留清理与重放审计 | §16 补充、14 §3.8–§3.11 | 03, 14, 12(OPEN-M0-09) |
| R2.2-02 | SECURITY DEFINER 与 RLS 权限边界 | §4.1.1、§18、ADR-002/013 | 03, 13 |
| R2.2-03 | 事件语义/幂等唯一范围/schema_version 兼容 | 14 §4.1、§6 | 14, 03(引用) |
| R2.2-04 | DownloadGrant/URL/CDN/进行中/已下载撤销边界 | §19 补充、14 §7.4 | 03, 14, 12(OPEN-M0-10) |
| R2.2-05 | P0 Subscription 范围与 PRD 双向追溯 | 见 16 §3.4/§8 | 16 |

## 22. R2.2 修订对照表（5 项 · 设计声明未实测）

- 五项均为**设计层加固**，未编写业务代码、未创建数据库、未连接 Provider、未启用 Live Payment。
- 所有运行时正确性（Receipt 写入原子性、DEFINER 安全、CDN 撤销时效、schema 兼容）**未经实际测试**，标注为"设计声明，未实测"。
- 消息通道最终选型（OPEN-M0-07）、确认缺口/重投窗口（OPEN-M0-08/09）、撤销实时性能力（OPEN-M0-10）保持 OPEN，不推测补完。

（配套文档：ERD 见 04，RBAC 见 05，状态机见 06，Provider 映射见 08，B 路径资金流见 09，测试见 10；R2 新增：架构决策 13，数据与事件流 14，环境与部署 15，模块优先级 16；R2.1 审查报告见 17；R2.2 审查报告见 18。）
