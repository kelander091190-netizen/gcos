# 建议实施顺序与验收测试（Phase 3.1 待批准）

任务编号：`GCOS-COMMERCIAL-V1-PHASE3-1-OPERATIONAL-P0-DECISION-001`

状态：`PENDING FOUNDER DECISION`

本文是后继实施建议，不是已执行结果。当前 Phase 3.1 未执行业务源码、Migration、数据库或运行态测试。

## 1. 实施总原则

1. 按包分阶段：KYB → 统一审计 → 退款证据链 → 订单处置（延期）。
2. 每个实际代码变更前执行 POLICY-004 前置正式备份门禁。
3. 同一连续代码任务原则上只创建一份完整备份；普通文档不触发备份。
4. 只用后继 Migration / 函数，不改 0001–0026、PAY-SM、PAY-EI、0024/0025 文本。
5. 所有新权限遵循 Phase 2 矩阵；`platform:refund:resolve` 保持仅 OWNER/ADMIN 专用位。
6. PG16 验证只在隔离授权库执行；不得连接生产。
7. 测试结果必须区分 PASS / FAIL / SKIPPED / NOT_EXECUTED；SKIPPED 不得计为 PASS。

## 2. 阶段 0 — 决策与门禁

| 步骤 | 内容 | 通过标准 |
|---|---|---|
| G0-1 | 创始人签署 DR-P31-01～08 | 每项有 APPROVED/DEFERRED/REJECTED；DR-P31-02 A 需财务政策确认 |
| G0-2 | 确认 PRIMARY WORKSPACE | `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127` 存在且为唯一权威源 |
| G0-3 | 冻结 SHA 基线 | 0006/0013/0014/finalize/PAY-SM/PAY-EI/DR-REF/0024/0025/0026 对账 PASS |
| G0-4 | POLICY-004 备份 | 新 `GCOS_BACKUP_*`，SHA/CRC/restore sample/integrity PASS，CURRENT 成功更新 |
| G0-5 | 目标库身份 | 隔离 PG16 库名、role、当前库、connection 断言 PASS |

未通过任一项停止。

## 3. 阶段 1 — KYB 闭环包（DR-P31-01/05/06）

### 实施顺序

1. 编写 Migration 0027 Up/Down 源文件并登记 SHA。
2. 添加 `merchant_review` 三个附加列与历史回填逻辑。
3. 创建 ensure/submit/get/decide_v2 函数。
4. 精确 ACL：PUBLIC REVOKE，指定角色 GRANT。
5. 应用后端：
   - `auth.service.register` 调用 ensure；
   - `merchant-operations.service` 返回新字段；
   - merchant controller 增加 submit/status；
   - platform controller 改用 get 与 decide_v2。
6. 前端：
   - 商户设置页展示 `SUBMITTED/RESUBMITTED/NEEDS_INFO`；
   - 原因码、提交轮次、审核时间；
   - 平台商户详情精确加载。
7. 离线测试后进入 PG16。

### 验收测试

| 用例 | 场景 | 预期 |
|---|---|---|
| KYB-01 | 新注册租户 | `merchant_review` 自动存在且 `NOT_SUBMITTED` |
| KYB-02 | OWNER 首次提交 | `PENDING`，标签 `SUBMITTED`，`submission_count=1` |
| KYB-03 | 平台 require info | `NEEDS_INFO`，原因码写入审计 |
| KYB-04 | OWNER 补充重提 | `PENDING`，标签 `RESUBMITTED`，`submission_count=2` |
| KYB-05 | 平台 approve | `APPROVED`，reasonCode 完整，`tenant.status` 不变 |
| KYB-06 | 平台 reject | `REJECTED`，终态不可再写 |
| KYB-07 | APPROVED 后 submit | 拒绝，状态不变 |
| KYB-08 | STAFF/FINANCE submit | 拒绝 |
| KYB-09 | 跨租户 submit | `TENANT_ACCESS_DENIED` 或等价 fail-closed |
| KYB-10 | >100 商户时精确 get | 正确返回目标 tenant，不依赖 list 截断 |
| KYB-11 | 审计 payload | 新决策含 reasonCode、actor、policyVersion |
| KYB-12 | 历史审计 | 缺 reasonCode 显示“未记录”，不编造 |
| KYB-13 | ACL | `gcos_app` 无表写权限；PUBLIC 无函数 EXECUTE |
| KYB-14 | RLS | 商户只能读自己行；平台通过 DEFINER 读取 |
| KYB-15 | Down | 应用回滚后新增列/函数可安全移除；表与数据保留 |

## 4. 阶段 2 — 统一审计包（DR-P31-03/08）

### 实施顺序

1. Migration 中新增 `gcos_platform_audit_unified_list`。
2. 授予 Definer 对 `platform_audit_log`、`refund_audit_log` SELECT；不授予 app 底表 SELECT。
3. 后端新增 `/platform/audit/unified` 并保留旧端点。
4. 前端替换审计页数据源，加入筛选与 cursor 加载。
5. 运行 ACL、权限、分页与跨来源一致性测试。

### 验收测试

| 用例 | 场景 | 预期 |
|---|---|---|
| AUD-01 | OWNER/ADMIN 查询 | 返回四类来源 |
| AUD-02 | SUPPORT/VIEWER 查询 | 403，无数据泄漏 |
| AUD-03 | `source=KYB` | 只返回 `MERCHANT_REVIEW*` / `merchant_review` 目标行 |
| AUD-04 | `source=REFUND` | 返回退款审计，含 evidenceSha256 |
| AUD-05 | tenant/actor/action/time 过滤 | 结果严格匹配 |
| AUD-06 | 同时间戳多行 | cursor 不重复、不遗漏 |
| AUD-07 | `limit=501` | fail-closed，不静默放大 |
| AUD-08 | 非法 cursor | `PLATFORM_AUDIT_CURSOR_INVALID` |
| AUD-09 | 直接 SELECT 审计底表 | app 角色被拒绝 |
| AUD-10 | 历史 KYB reasonCode 缺失 | 返回 null，前端显示缺口 |
| AUD-11 | 新 KYB decide | reasonCode 可见 |
| AUD-12 | 审计函数副作用 | 不写任何底表 |

## 5. 阶段 3 — 退款证据链包（DR-P31-02/04）

### 前置

- DR-P31-02 选 A；
- 创始人明确批准零费率 journal 策略；
- 不接真实 Provider/资金。

### 实施顺序

1. 编写 Migration 0028 Up/Down：binding 表、v2 context、verify evidence。
2. 修改公开购买页与 API 调用链，切换到 Cart/Quote/Checkout。
3. 在 settlement adapter 同事务写 journal 与 binding。
4. refund repository 改调用 v2 context。
5. `resolveUnknown` 接 verify evidence。
6. UI 明确旧订单不可退款。
7. 离线测试、PG16 全链路、负向测试、全量回归。

### 验收测试

| 用例 | 场景 | 预期 |
|---|---|---|
| REF-01 | 旧 `createOrder→mockPay` 订单退款 | 422 `REFUND_AUTHORITATIVE_EVIDENCE_MISSING` |
| REF-02 | 新权威链路订单支付 | quote/attempt/anchor/bridge/event/journal/binding 完整 |
| REF-03 | 新订单退款申请 | v2 context 返回完整 quoteSnapshot 与 originalJournalId |
| REF-04 | binding 缺失 | fail-closed，不能退款 |
| REF-05 | journal 跨订单 | 拒绝，不采用“最新 journal” |
| REF-06 | quote 金额/币种不一致 | 拒绝并写冲突审计 |
| REF-07 | journal 已冲正 | 拒绝执行 |
| REF-08 | 重复退款同 idempotency key | 幂等返回原记录 |
| REF-09 | 同 key 不同金额/原因 | `REFUND_STATE_CONFLICT` |
| REF-10 | 累计退款超限 | `REFUND_NOT_ALLOWED` |
| REF-11 | 成功退款 | 同事务过账、状态推进、权益撤销、审计 |
| REF-12 | UNKNOWN + 正确 binding digest | 允许恢复 |
| REF-13 | UNKNOWN + 任意 64hex | 拒绝，状态保持 UNKNOWN，无过账无撤权 |
| REF-14 | UNKNOWN + 错误 generation | 拒绝 |
| REF-15 | SUPPORT 调 resolve | 403；无 alias 绕过 |
| REF-16 | 跨租户 refund/evidence | 拒绝 |
| REF-17 | Down 且已有 binding 支持的退款 | fail-closed，不删除 binding |
| REF-18 | 冻结 SHA | PAY-SM/PAY-EI/0024/0025/finalize 全部不变 |

## 6. 阶段 4 — 商户订单处置（DR-P31-07）

本阶段 DEFER。若未来批准，必须先单独提交：

- 允许动作与状态机；
- 已支付订单取消与退款联动；
- 幂等键与 audit 设计；
- 未支付取消的边界；
- 对 0006 的影响评估。

## 7. 集中回归

实施完成后必须执行：

| 项目 | 判定 |
|---|---|
| API 全量测试 | PASS/FAIL/SKIPPED 分项；SKIPPED 不计 PASS |
| Web 全量测试 | PASS/FAIL/SKIPPED 分项 |
| API/Web typecheck | PASS |
| API/Web build | PASS |
| 关键业务链路 API | 可执行用例 PASS；不可执行明确 SKIPPED |
| 定向 Web 运营链路 | PASS |
| 冻结边界脚本 | 0 FAIL；intentional changes 需逐项说明 |
| SHA-256 清单 | 无 unexpected；变更文件与授权清单一致 |
| PG16 运行态 | PASS/FAIL/NOT_EXECUTED 分明 |
| 备份证据 | CURRENT、SHA、CRC、restore sample 可追溯 |

## 8. 验收输出

每个实施阶段结束后输出：

1. `SOURCE_CLOSURE` 状态；
2. `PG16_RUNTIME_ACCEPTANCE` 状态；
3. 测试统计（PASS / FAIL / SKIPPED / NOT_EXECUTED）；
4. 冻结 SHA 对账；
5. 备份 CURRENT 与验证结果；
6. 未解决 P0/P1；
7. `COMMERCIAL V1 RELEASE READINESS`；
8. `COMMERCIAL RELEASE STATUS`。

默认结论必须保持：

```text
COMMERCIAL V1 RELEASE READINESS: NOT READY
COMMERCIAL RELEASE STATUS: NOT READY
```

除非创始人另行批准完整发布门禁。

---

# 修订 R2 — Identity Verification Extension 实施顺序与验收测试

任务编号：`GCOS-COMMERCIAL-V1-PHASE3-1-IDENTITY-VERIFICATION-EXTENSION-001`

文档版本：`REV-R2-20261204`

状态：`DESIGN ONLY / PENDING FOUNDER DECISION`

本修订只追加设计阶段要求，不授权实施。DR-P31-01～08 的顺序保持原文不变。

## R2-1. 分阶段顺序

身份核验体系不得假定全部属于同一个 Migration。建议顺序：

1. **KYB 企业主体核验**：沿用 DR-P31-01 企业摘要闭环，仅处理 MerchantEntity 层。
2. **KYC 自然人身份核验**：建立 NaturalPerson 与 VerificationCase 最小模型。
3. **UBO 及关联人员管理**：建立 Relationship 模型，覆盖董事、法定代表人、授权代表。
4. **身份文件安全**：独立存储、加密、摘要、访问审计；不得接入商品文件体系。
5. **风险筛查与持续复核**：策略触发、到期、重新核验、风险暂停与人工处置。
6. **Provider 适配与外部责任边界**：仅在法律意见、合同、技术评估与创始人批准后启动。

每阶段必须独立设计、独立验收；不得把 Provider 适配提前当作内部能力完成。

## R2-2. R2 前置门禁

| 门禁 | 要求 |
|---|---|
| DR-P31-09～12 签署 | 未签署不得实施身份体系 |
| 法律意见 | 适用范围、保留期限、跨境传输、UBO 阈值、买家 KYC 等必须明确 |
| Provider 合同 | 任何真实 Provider 字段/API/能力必须来自合同与技术确认 |
| 身份资料授权 | 未授权不得上传、传输或处理真实身份证明资料 |
| 存储隔离设计 | 未确认独立 bucket/prefix、密钥与访问审计不得上线 |
| POLICY-004 | 实际代码变更前按制度创建正式备份 |

## R2-3. 身份体系验收测试（未来实施时）

| 用例 | 场景 | 预期 |
|---|---|---|
| ID-01 | 新商户注册 | 创建 Tenant；KYB 案件/摘要为未提交；不自动 VERIFIED |
| ID-02 | 适用范围判定缺规则 | fail-closed 进入人工复核，不自动放行 |
| ID-03 | 买家普通下单 | 默认不触发 KYC |
| ID-04 | 已批准买家 KYC 触发 | 创建独立买家 KYC 案件，不进入商户 KYB |
| ID-05 | UBO 多层级关系 | 每个 UBO 独立 NaturalPerson + Relationship + Case |
| ID-06 | 一个自然人关联多个企业 | 多 Relationship 独立有效，状态不合并 |
| ID-07 | 同人同企业多角色 | 每角色独立关系记录 |
| ID-08 | 授权代表过期/撤销 | 关系失效，不沿用旧核验结果 |
| ID-09 | 身份文件上传 | 进入独立身份存储；不进入 `file_object` 商品体系 |
| ID-10 | 公开下载路径访问身份文件 | 拒绝 |
| ID-11 | 证件号日志/响应 | 默认脱敏，日志无明文 |
| ID-12 | 文件 SHA/version 缺失 | case 不得通过 |
| ID-13 | 审核查看文件 | 记录 `identity_access_audit`，含 actor/purpose/requestId |
| ID-14 | 批量导出 | 默认拒绝；例外需审批与审计 |
| ID-15 | KYC VERIFIED | 不自动激活商户、不自动授权支付/结算/提现 |
| ID-16 | KYB APPROVED | 只更新企业摘要，`tenant.status` 不变 |
| ID-17 | Provider 结果不可信 | 不写入 VERIFIED，进入人工复核 |
| ID-18 | 资料过期 | case `EXPIRED`，要求重新核验 |
| ID-19 | 删除请求 | 进入受控流程，不直接硬删 |
| ID-20 | 跨境传输 | 无法律依据时拒绝 |
| ID-21 | 审计来源 `IDENTITY` | 统一审计可查元数据与摘要，不含证件明文 |
| ID-22 | 测试环境 | 无真实身份证明资料 |
| ID-23 | 冻结边界 | PAY-SM/PAY-EI/0024/0025/0001–0026 未改 |
| ID-24 | SKIPPED 统计 | 明确列出，不计 PASS |

## R2-4. 当前执行状态

```text
IDENTITY_SOURCE_ANALYSIS: COMPLETE
IDENTITY_SCHEMA_DESIGN: COMPLETE_DESIGN_ONLY
IDENTITY_SOURCE_IMPLEMENTATION: NOT_STARTED
IDENTITY_MIGRATION_CREATED: NO
IDENTITY_MIGRATION_EXECUTED: NO
REAL_IDENTITY_DOCUMENT_UPLOADED: NO
IDV_PROVIDER_CONNECTED: NO
PAYMENT_PROVIDER_CHANGED: NO
LEGAL_OPINION_OBTAINED: NO
AUTHORIZATION: PENDING FOUNDER DECISION
```
