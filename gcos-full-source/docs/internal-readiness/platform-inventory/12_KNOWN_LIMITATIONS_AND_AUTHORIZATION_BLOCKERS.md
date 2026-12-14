# 12_KNOWN_LIMITATIONS_AND_AUTHORIZATION_BLOCKERS.md

- 任务：GCOS-PLATFORM-INTEGRATION-AND-CAPABILITY-CLOSURE-001
- 基线 HEAD：1d5b58cda493
- 依据：8 板块盘点 + 07 缺口登记表

---

## 1. 授权阻塞（BLOCKED_AUTH，9 项原 PRD + 本任务新增）

| 项 | 阻塞原因 | 未做的后果 |
|---|---|---|
| 默认 InMemory → postgres cutover | 任务书明令禁止切换默认 | 8 领域默认仍 memory；PG 能力已实现未启用 |
| 0052/0053/0054/0055 账本注册与生产执行 | FILE_CREATION_ONLY，未授权注册账本 | 隔离 PG16 UP ok，但权威账本 V2 未注册 |
| 0043/0044/0046 Migration Up/Down | 未授权执行 | 相关表结构未落地生产 |
| MFA enforce | 保持 shadow | 不宣称生产强制 MFA |
| SOC-1（Social 实施） | 未授权，且 Core 证据 VERIFIED=0 硬门槛 + GAP-002 CRITICAL | Social 12 项功能全 NOT_IMPLEMENTED |
| 生产密钥轮换 / KMS | 需授权 | 生产密钥管理未验证 |
| 真实 Provider / KYB / 资金接入 | 需专项授权 | FEE-006/PAY-008 等 C 类不可闭合 |
| 付费广告真实预算/扣费 | 需专项授权；旧 PRD V2.2 明确不设广告模块，与本次新授权有张力 | 仅边界预留 |
| OPS-005 灾备连续性 | 需定义 RTO/RPO 并授权演练 | 完全缺失 |

---

## 2. 外部依赖阻塞（BLOCKED_EXTERNAL，10 项原 PRD + 新增）

| 项 | 缺失的外部服务 |
|---|---|
| 真实支付/退款 Provider | 受监管 Provider 未接，GCOS 只观察状态，Mock 标 MOCK_ONLY |
| 真实 KYB/KYC 身份服务 | merchant_review 仅摘要，不保存/伪造真实身份文件 |
| 真实邮件/短信渠道 | NOOP sink，LOCAL_DELIVERED 标记，NOT-003 未接拦截 |
| 真实 MinIO/S3 | 内部接口完备，真对象存储未接 |
| 真实 ClamAV | 超时 fail-closed 已测，真扫描服务未接 |
| 常驻 Redis / BullMQ Worker | health redis skipped，真运行态未验证 |
| 社媒平台 OAuth / 发布 API | PRIMARY=0，Traffic/Social 无法真实发布 |
| 流量分析原生数据 | 平台原生浏览/互动量无数据源，禁止虚构 |
| 广告账户/预算 API | 仅边界预留 |
| 买家支付页凭证传递 | accessToken 设计缺失（见 §4） |

---

## 3. 能力真实性限制（不得包装为真实商业能力）

| 标记 | 范围 | 说明 |
|---|---|---|
| INTERNAL_SIMULATION | FEE-007、subscription renewals、onboarding、identity payout/cases | 内部模拟，无真实资金/身份动作 |
| MOCK_ONLY | refund-buyer×5、fulfillment service-profiles | Mock 支付/履约，不伪造成功 |
| OBSERVATION_ONLY | reconciliation-differences、fee-snapshot | 只读观察，不产生权威事实 |
| UNVERIFIED | TEN-007 eligibility、ORD-007 evaluate | 无权威数据源，fail-closed，不给可信判定 |
| NOT_IMPLEMENTED | TEN-007 export/closure-request | 无获准持久化路径，申请未被记录 |
| IN_MEMORY_PROCESS_LOCAL | NOT-003 | persisted:false / volatile / restartLoss / deliveryInterception:NOT_WIRED |
| NOT_CONFIGURED | robots/sitemap base URL | 占位域名，不冒充正式域名 |

---

## 4. 需产品设计决策（本轮不擅自实现）

**买家支付页金额硬编码**：`(buyer)/pay/[orderNo]/page.tsx:5-9` 的 `amount="299.00"`。
- 后端金额权威：`POST /public/orders/:orderNo/query`（public-order.controller.ts:101）
- 但该端点需 `accessToken` 凭证（`BuyerOrderQueryDto.accessToken`, order.dto.ts:61-65），支付页 URL 只有 orderNo 无凭证
- 真实金额由后端 `/pay` 端点权威决定，前端展示不符会被拒，但展示假金额仍是缺陷
- **本轮不擅自设计凭证传递机制**，列为产品设计决策阻塞

**merchant_id 权威**：Social 集成合同中标 UNKNOWN，不可等同 tenant_id，需创始人澄清。

---

## 5. 测试覆盖限制（SKIP 不冒充 PASS）

| 限制 | 说明 |
|---|---|
| API 200 skipped | PG/schema fixture 未开闸、MinIO/ClamAV/BullMQ、MFA 未授权、诊断性夹具 |
| PG16 8/8 单独跑 | 用容器凭据开闸；常规回归仍 8 skip，两处证据不混用 |
| Web 135/135 是静态/单元 | 非浏览器 E2E |
| HTTP 21/21 guard 被 stub | 非生产 Guard；生产 Guard 由源码与负向测试保证 |
| 测试态 DTO 校验绕过 | vitest/esbuild 不发射 file-local DTO 元数据，生产正常 |
| 8 条 E2E | B 基本覆盖；A/C/D/F 部分；E 仅领域/Repository；G/H 未覆盖 |

---

## 6. 技术债（不属本轮授权范围）

| 项 | 说明 |
|---|---|
| 平台侧双 GUC 三套并存 | 0032/0038/0041/0042 旧单值、0024 financial_platform、新式 platform_ops_scope；收敛需新迁移 |
| 无 RLS 例外表 | buyer_identity_link(0017)、product_category_policy(0030)、ops_outbox_entry(0031)，需审计确认 |
| FeeSnapshot 0054 | 无 UNIQUE/ON CONFLICT（append-only） |
| BE_ONLY 18 端点 | 后端有前端无，多为 internal 运维端点，属正常但可评估前端入口 |
| 8 个孤儿前端配置 | teamPage/disputesPage/financePage 等无页面引用 |
| support/tickets 死链 | 列表项全 Link 到新建页 |

---

## 7. 商业发布状态

**`COMMERCIAL_RELEASE = NOT_READY`** —— 本轮为内部工程实施，未新增 Phase，未改变 Phase36/37 已关闭状态（工程 PASS_WITH_GAPS / 产品 PASS_WITH_GAPS / 内部 READY）。内部工程完成不等于商业发布就绪，商业发布需完整、独立的商业验收授权与证据。
