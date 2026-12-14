# GCOS Social ↔ Core 集成验收矩阵

- 任务：`GCOS-CORE-SOCIAL-INTEGRATION-BASELINE-001`
- 性质：只读盘点产出。定义**未来** Social 接入 Core 时必须满足的验收标准（当前均未执行，属目标定义）。
- 说明：每条含验收项、通过标准、证据要求、当前状态（基线缺口）。PASS 不得由源码搜索或单测替代，须真实运行验证。
- 产品形态约束（创始人修正）：Social 为 **GCOS 原生业务板块**，非独立 SaaS/独立登录门户；独立仓库仅开发隔离。以下所有验收项以"同应用原生模块 + 统一后台进入"为通过前提，任何独立登录/第二套身份方案均判不通过。

### 原生板块产品形态专项验收（NF 组，PROPOSED 目标）

| # | 验收项 | 通过标准 | 当前状态 |
|---|---|---|---|
| NF-1 | 统一后台进入 | 商户从 GCOS 后台菜单进入 Social，无独立 URL/门户 | Social 页面 0（NOT_IMPLEMENTED，见 10 §5）；IA 见 10 §6 |
| NF-2 | 无第二套身份 | 无 social 注册/登录/会话/用户表；复用 gcos_session | 全仓 grep 0 命中（见 11 §5），NOT_IMPLEMENTED |
| NF-3 | RBAC/RLS 复用 | Social 菜单/操作挂 Core 静态 RBAC + 同租户 RLS | 静态矩阵 EXISTS_VERIFIED；动态 social:* NOT_IMPLEMENTED |
| NF-4 | 37 实体隔离 | Social 实体均有 tenant_id + FORCE RLS（若实现时） | 当前源码无实体（见 12），NOT_IMPLEMENTED |
| NF-5 | SOCIAL_WEBHOOK_EVENT 风险 | 关联 tenant_id 或登记平台意图例外，无跨租户泄露 | 当前源码无该表（见 12），风险登记 Gap |
| NF-6 | 订阅/队列/文件复用 | 复用 Core 权益判定/同 Redis-BullMQ/文件授权 | PROPOSED；计费未就绪（见 13） |
| NF-7 | 独立仓库并入 | 代码并入 apps/web/src + apps/api 同构建，可回滚 | PROPOSED（见 10 §8）；仓库交付阻塞登记于 14 |

---

## 1. 身份与会话（A）

| # | 验收项 | 通过标准 | 证据要求 | 当前基线状态 |
|---|---|---|---|---|
| A-1 | 同源免二次登录 | Social 菜单内访问不触发第二次登录；复用 `gcos_session` | 浏览器两页面跳转录屏/截图 + 网络请求 Cookie | Core 同源链路 EXISTS_VERIFIED；Social 未实现 |
| A-2 | 当前用户身份一致 | Social 展示的 userId/tenantId/role 与 `GET /auth/me` 一致 | 双端响应 diff 日志 | 同域可复用；跨进程 NEEDS_BRIDGE |
| A-3 | 跨进程身份校验（若独立服务） | `PROPOSED /internal/auth/verify` 正确校验；无效 token 401 | 正向+负向 E2E + 安全评审记录 | NOT_IMPLEMENTED / PROPOSED |
| A-4 | MFA/Step-up（若涉及高风险） | 真实因子触发；ticket 持久化不可重放 | 真实因子测试 + 重放负向 | BLOCKED_AUTH / PARTIAL |
| A-5 | 会话撤销传播 | Core 登出/撤销后 Social 立即失效 | 撤销前后访问日志 | 同域共享 app_session 可验证 |

---

## 2. 租户与成员（B）

| # | 验收项 | 通过标准 | 证据要求 | 当前基线状态 |
|---|---|---|---|---|
| B-1 | tenant_id 类型一致 | 全链路 CHAR(26) ULID；越界/非 ULID 被拒 | schema 检查 + 负向请求 | Core EXISTS_VERIFIED |
| B-2 | 租户隔离 | A 租户无法读 B 租户 Social 数据；空 GUC 返回 0 行 | 跨租户负向测试（真实 PG） | Core RLS 核心表已验证；Social 未建 |
| B-3 | 成员角色一致 | Social 读 `membership.role` 与 Core 一致 | 双端角色对照日志 | EXISTS_VERIFIED |
| B-4 | 团队邀请（若启用） | 邀请真的投递到自然人；生产 transport 可用 | 真实邮件/短信记录（授权环境） | BLOCKED_AUTH（投递 SUPPRESSED） |
| B-5 | 不得假设 merchant_id | 代码中无 `merchant_id == tenant_id` 硬编码 | 源码 grep + 评审 | UNKNOWN（merchant_id） |

---

## 3. 权限（C）

| # | 验收项 | 通过标准 | 证据要求 | 当前基线状态 |
|---|---|---|---|---|
| C-1 | 静态能力位对齐 | Social 路由声明的能力位在 Core `merchant-permissions.ts` 存在 | 能力位清单比对 | EXISTS_VERIFIED（Core 静态矩阵） |
| C-2 | 域内细粒度权限 | Social 细粒度权限在 Social 域内校验，未触碰 `membership.role` | 源码评审 + 负向测试 | PROPOSED |
| C-3 | 越权防护 | STAFF 不能执行 OWNER-only 操作；平台权限不泄漏到商户侧 | 权限矩阵负向 E2E | Core MerchantRoleGuard 14/14（测试文件） |
| C-4 | 动态命名空间（若启用 0047） | `social:*` permission_key 正确注册与校验 | 0047 执行 + 账本登记 + 测试 | BLOCKED_AUTH / NOT_IMPLEMENTED |

---

## 4. 数据与 Migration（D）

| # | 验收项 | 通过标准 | 证据要求 | 当前基线状态 |
|---|---|---|---|---|
| D-1 | 无重建 Core 表 | Social Migration 中不创建 04 §2 任何表 | Migration diff 评审 | Social 未建 |
| D-2 | 独立编号空间 | Social 迁移使用 `S0001…`，不占 0001–0055；自有账本含 SHA-256 | 账本文件 + 编号检查 | PROPOSED |
| D-3 | 共用库前置（若共用） | Core 0023–0055 账本缺口闭合后才冻结共用方案 | 账本登记证据 + Phase B 授权 | BLOCKED_AUTH（GF-SOC-001） |
| D-4 | tenant_id 一致性 | 分库时用约定+同步保证 tenant 根一致；有明确机制 | 同步设计文档 + 对账测试 | UNKNOWN（无机制） |
| D-5 | RLS 与 GUC | Social 表 FORCE RLS + 同款 GUC + fail-closed | 真实 PG 跨租户测试 | Core 规范 EXISTS_VERIFIED |

---

## 5. 文件与媒体（E）

| # | 验收项 | 通过标准 | 证据要求 | 当前基线状态 |
|---|---|---|---|---|
| E-1 | 媒体隔离 | 商户 A 不能读商户 B 媒体；fileId 非凭证 | 越权下载负向测试 | Core 下载授权强绑 product；Social NOT_IMPLEMENTED |
| E-2 | 身份文件隔离 | 身份文件走 `identity_encrypted_object`，与媒体物理隔离 | schema + 访问路径评审 | Core 0028 设计存在（未执行）；Step-up 陷阱见 05 §5 |
| E-3 | 扫描链（若复用） | 上传文件经 ClamAV 扫描，clean 才可用 | 真实例扫描日志 | BLOCKED_EXTERNAL（无实例） |
| E-4 | 视频/缩略图（若需要） | 视频可上传、转码、生成缩略图 | 真实媒体处理 E2E | NOT_IMPLEMENTED |

---

## 6. 队列与计费（F/H）

| # | 验收项 | 通过标准 | 证据要求 | 当前基线状态 |
|---|---|---|---|---|
| F-1 | 任务幂等 | 重复发布不重复执行；确定性 jobId/dedupeKey | 重复投递测试 | Core 模式 EXISTS_VERIFIED；Social PROPOSED |
| F-2 | 任务持久化 | 任务状态落 PG；崩溃恢复；死信 | 重启恢复测试 | 默认 memory；PROPOSED |
| H-1 | 购买判定 | "商户是否购买 Social"由服务端套餐目录权威判定 | 目录 API + 负向（未购买）测试 | NOT_IMPLEMENTED（PLAN_CATALOG=0） |
| H-2 | 用量幂等 | Social 用量上报 eventId 重复被去重 | PG UNIQUE(tenant_id,event_id) 测试 | Core 幂等模式 EXISTS_VERIFIED（默认 memory） |
| H-3 | 不建冲突资金体系 | Social 无支付状态机/钱包/二次清算 | 源码评审 | Core 冻结；Social 禁建 |

---

## 7. API 规范与前端（G/I）

| # | 验收项 | 通过标准 | 证据要求 | 当前基线状态 |
|---|---|---|---|---|
| G-1 | 信封/错误码一致 | Social 用 ok/err 信封 + `SOCIAL_*` 错误码不冲突 | 响应样例 diff | Core 约定 EXISTS_VERIFIED |
| G-2 | 幂等键与追踪 | `x-request-id` 贯穿；`Idempotency-Key` 分离 | 请求/响应头日志 | Core EXISTS_VERIFIED |
| G-3 | CORS（若独立包） | 显式 CORS + 跨站 Cookie 正确配置 | 跨域 E2E | NOT_IMPLEMENTED / BLOCKED |
| I-1 | 原生菜单呈现 | Social 出现在 `config/navigation.ts` 菜单，`cap` 正确 | 浏览器截图 + 菜单 diff | PROPOSED（Core 静态注册机制 EXISTS_VERIFIED） |
| I-2 | UI 组件复用 | 使用 primitives/ResourceState/api-client/capability | 源码评审 | 复用能力 EXISTS_VERIFIED |
| I-3 | 响应式 | 桌面+移动布局通过 | 多分辨率截图 | Core 有响应式规范 |

---

## 8. 部署与监控（J）

| # | 验收项 | 通过标准 | 证据要求 | 当前基线状态 |
|---|---|---|---|---|
| J-1 | 独立开发/测试环境 | Social 有独立可启动环境，不依赖 Core 生产 | 启动命令 + health 200 | Core 无应用 Dockerfile；Social 自建 |
| J-2 | 健康检查 | readiness 真实检查 DB/redis 依赖，非 skipped | 依赖故障时 ready 失败测试 | Core health ready skipped |
| J-3 | 监控告警 | 指标端点 + 告警规则 | 监控截图/配置 | NOT_IMPLEMENTED |
| J-4 | 备份（ Social 自有数据） | Social 业务数据有备份与恢复演练 | 恢复样本 PASS | Core 源码镜像不含生产数据 |

---

## 9. 验收总原则

1. 所有 PASS 必须由**真实运行证据**（E2E 日志、截图、负向测试）支撑；源码搜索、单测通过、架构文档不作为通过依据。
2. SKIP 不计 PASS；失败日志保留；不得改断言/删测试制造 PASS。
3. 基线状态为 `NOT_IMPLEMENTED`/`PROPOSED`/`BLOCKED_*` 的项，在 Core 侧完成并验收前，Social 不得将其写入生产调用路径。
4. 本矩阵为**目标定义**，当前全部未执行；实际验收需在 Social 独立工作区开发完成后另行组织。
