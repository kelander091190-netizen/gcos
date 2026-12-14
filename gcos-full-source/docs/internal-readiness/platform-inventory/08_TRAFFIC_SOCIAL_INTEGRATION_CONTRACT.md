# 08_TRAFFIC_SOCIAL_INTEGRATION_CONTRACT.md

- 任务：GCOS-PLATFORM-INTEGRATION-AND-CAPABILITY-CLOSURE-001
- 基线 HEAD：1d5b58cda493
- 依据：F_TRAFFIC.md（e8f5b88c…）/ G_SOCIAL.md（1980855c…）/ 04 统一架构

---

## 1. 产品定位（任务书 8/9）

| 板块 | 定位 | 子板块 | 状态 |
|---|---|---|---|
| Traffic / 流量 | GCOS 流量业务入口、分发策略、追踪与效果分析 | ①媒体分发 ②付费广告（仅边界预留） | NOT_IMPLEMENTED（源码 0） |
| GCOS Social | GCOS **原生业务模块**（非独立 SaaS/门户/身份） | 社交账号/内容/互动/分析 | 纯文档阶段，SOC-1 未授权 |

**铁律**：Social 独立工作区仅用于开发隔离；最终原生整合进 GCOS，禁止第二套登录/租户/商户后台。

---

## 2. 职责划分（PROPOSED，供创始人确认）

| 职责 | Traffic | Social | 共享/复用 |
|---|---|---|---|
| 定位 | 流量入口、媒体分发、UTM 归因、广告预留 | 社交业务管理、互动、运营排期 | 均为 Core 原生 |
| 外部成品导入 | ✅ MVP（复用 files） | — | file_object 统一 |
| 多平台发布 | 分发任务/状态/回执 | 内容发布协同（复用适配器） | **发布适配器避免重复实现** |
| 账号授权 | 媒体账号绑定 | 社交账号管理 | OAuth 模块复用（需授权） |
| 媒体资产 | 复用 | 复用 | file_object 统一 |
| 事件/归因 | UTM → 可归因订单 | 互动事件 | Core 事件规范 |
| 付费广告 | 仅边界预留，不接真实预算 | — | 明确 MOCK_ONLY |

---

## 3. 与 Core 的统一集成合同（14 项）

| 合同项 | Core 权威来源 | Social 现状 | 要求 |
|---|---|---|---|
| User | gcos_session / Identity | AWAITING_CORE_BASELINE（草案未冻结） | 复用，禁第二套 |
| Session | SessionGuard + gcos_session | 同上 | 复用 |
| MerchantEntity | merchant_entity_binding | 同上 | 复用 |
| Tenant | tenant + withTenant 双 GUC | 同上 | 复用 |
| RBAC | membership.role + MerchantRoleGuard | 同上 | 复用 |
| API 认证 | SessionGuard / PlatformGuard | 同上 | 复用 |
| 文件服务 | file_object + MinIO | 同上 | 复用（真服务未接） |
| 事件规范 | unified domain events + fact.to | 同上 | 复用 |
| 通知 | ops.notification + outbox | 部分（额度归属 UNKNOWN） | 复用，NOT-003 未接拦截 |
| 订阅/用量 | 0044 + unified mode | 部分（额度归属 UNKNOWN） | 复用，按用量上报 |
| 审计 | 0037 + ops.audit | AWAITING | 复用 |
| 错误码 | api-error.ts:226 | AWAITING | 复用 |
| 运行监控 | health / request_id | AWAITING | 复用 |
| merchant_id | 权威仍 UNKNOWN（不可 == tenant_id） | UNKNOWN | 需创始人澄清 |

**关键发现**：Social 自评 Core 证据 VERIFIED=0，根因是 Core 基线原件未归档进 Social 工作区（`evidence/core-baseline/` 仅 .gitkeep），属**证据可得性问题**而非 Core 无能力。已核验报告引用的 Core 路径真实存在。

---

## 4. Traffic MVP 内部可验证链路

**唯一成立的内部链路**：外部成品导入 → 媒体资产入库
- 复用 `files` 模块：预签名上传（upload-intent/:id/confirm）、SHA256、版本、隔离、ClamAV 超时 fail-closed、下载授权（`file.controller.ts:16-65`）
- `purpose` 当前仅 product_cover/digital_delivery；扩展到媒体资产需回归评估（未改，列待补）

**不成立/需外部授权**：
- 媒体账号 OAuth/Token、多平台发布、平台回执、定时发布、原生浏览互动、UTM 归因 → 全需真实平台 API 授权（BLOCKED_EXTERNAL）
- 付费广告真实预算/扣费 → 需专项授权；旧版 PRD V2.2 明确"不设广告模块"（:23,448,898,959,2155,3931），与本次新授权存在张力，需显式需求编号覆盖

**虚构数据风险**：无 Traffic 假数据（mock-data 仅订单/商户演示），但禁止按 PRD 展示 UTM/归因而未接真实埋点。

---

## 5. SOC-1 待授权清单（9 项，摘要）

1. SOC-1 整体启动授权
2. A 类 Mock 基础设施（内部可验证，不接真平台）
3. B 类真实 Core 集成（硬门槛：Core 证据 VERIFIED=0 + GAP-002 CRITICAL 需先解）
4. C 类真实平台能力（官方 PRIMARY=0，BLOCKED_EXTERNAL）
5. 归档 Core 原件 + 冻结 14 项集成契约
6. 9 项设计未决 GAP-019~027
7. 撤销泄露 PAT + 仓库可见性处理
8. SOC2-GAP-028 Social 表 RLS
9. Traffic 边界确认

**可先行（不需 SOC-1 授权）**：接口合同设计、Core 兼容性方案、集成准备验证。本轮不做 SOC-1 实施。

---

## 6. 不实施声明（本轮严格遵守）

- 未执行 SOC-1 任何实施；未把 SOC-0.1 文档 T1-T10 PASS 当产品功能完成。
- 未建第二套身份/租户/登录系统。
- 未接真实社交媒体平台 API / OAuth / 发布。
- 未接真实广告预算或扣费。
- 未虚构 Traffic 浏览/点击/归因数据。
- 未改官方公共网站独立分支。

---

## 7. UNKNOWN 清单（如实，不猜测）

1. 基线 HEAD 1d5b58cd 与 Social 私有仓库对应关系（本地/远端 refs 均不含该 SHA）
2. Social 远端分支相对本地镜像差异（未 fetch）
3. Traffic 正式需求编号（无 TRAFFIC-*/TRF-*）
4. 通知通道归属（Social vs Core）
5. Social PR 实时状态
6. Core 基线原件是否已归档（evidence/core-baseline 空）
7. 平台官方 API 能力原文（PRIMARY=0）
8. Social 表生产 RLS 是否落地（GAP-028）
