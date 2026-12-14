# Phase34 启动准备报告（Unified KYC/KYB Identity Compliance）

TASK_ID: `GCOS-PHASE33-CLOSEOUT-AND-PHASE34-READINESS-001`
日期: 2026-12-13
性质: 只读准备；本任务不启动 Phase34 实施，不接入真实 Provider，不处理真实身份证件，不执行生产 Migration。

## 1. 最终判定

| 字段 | 判定 | 解释 |
|---|---|---|
| **PHASE33_CLOSEOUT** | **PASS_WITH_GAPS** | 三方交付文件字节一致；CURRENT metadata 静态滞后、TSV 末行异常为可修复缺口。 |
| **PHASE34_READINESS** | **READY_WITH_GAPS** | 已有足够源码/API/迁移草案进入 Phase34 设计阶段；但不具备直接进入真实身份核验、生产迁移或商业发布的就绪度。 |

本判定不等于 GCOS 商业发布就绪。`COMMERCIAL_READINESS` / `REAL_PROVIDER_READINESS` / `PRODUCTION_READINESS` 仍为 **NOT_READY**。

## 2. 为什么是 READY_WITH_GAPS

支持进入设计阶段的事实：

- 13 类身份合规对象在源码或 `0028_identity_persistence.sql` 中均有对应类型/表/端点草案。
- 商户 KYB、身份关系、KYC case、平台 decision、access audit 均已有 API 骨架。
- 加密身份存储代码存在：AES-256-GCM、独立 `identity-db://` 引用、无公开下载 URL、批量导出拒绝、append-only 审计设计。
- Phase33 的支付/订阅/费用/对账基础可继续复用；身份体系不应另起炉灶。

不能进入真实实施/发布的原因：

- `0028_identity_persistence.sql` 明确 FILE CREATION ONLY / NOT EXECUTED / NO DATABASE CONNECTION，且权威账本无注册。
- `IdentityService` 与 `review-policy` 明确 `INTERNAL_SIMULATION`、`PROVIDER_VERIFICATION = NOT_PERFORMED`。
- 触发规则（主体/国家/业务/风险/Provider/交易运营风险）未见源码实现。
- 买家 KYC 默认关闭尚未固化成规则；只有 `NOT_REQUIRED` 状态。
- 身份证据 retention / legal hold / 导出与删除流程未闭合。
- 前端身份页把内部模拟 KYB 写成 `Provider authoritative`，必须修正。
- 完整浏览器 E2E 与身份场景 E2E 未跑。
- 真实 Provider / 真实身份证件 / 生产 DB / 生产部署均未授权。

## 3. Phase34 必须统一覆盖的范围

根据任务书，Phase34 不得只做 KYB，必须同时覆盖：

1. MerchantEntity 商户主体
2. NaturalPerson 自然人
3. UBO 最终受益所有人
4. Directors 董事
5. Legal Representative 法定代表人
6. Authorized Representative 授权代表
7. KYC 自然人身份核验
8. KYB 企业及商户主体核验
9. VerificationCase 验证案件
10. Evidence 身份证据
11. Decision 审核决定
12. ReviewHistory 审核历史
13. IdentityAccessAudit 身份资料访问审计

并要求个人商户与企业商户差异化身份路径；买家 KYC 默认关闭，不得无条件要求所有买家身份认证。

## 4. 身份核验触发规则设计约束

Phase34 设计方案必须明确以下输入对 KYC/KYB 路径的影响：

| 输入 | 当前状态 | 设计要求 |
|---|---|---|
| 商户主体类型 | 枚举已存在 | ENTITY → KYB + UBO/Director/Legal Rep；SOLE_PROPRIETOR / INDIVIDUAL_CREATOR → KYC + 必要企业信息 |
| 国家/地区 | 字段存在，政策缺失 | 只接已批准政策草案；未知地区 fail-closed，不自行判定准入 |
| 业务类型 | 缺失 | 增加业务类型维度；高风险业务提升 KYC/KYB 要求 |
| 风险等级 | 缺失 | 与交易/退款/争议/封禁等风险信号联动 |
| Provider 要求 | Mock 能力声明 | 未确认能力一律 PENDING，LIVE DISABLED |
| 交易及运营风险 | 缺失 | 作为动态触发/复核输入，不得绕过 fail-closed |

身份资料必须独立于商品文件存储与下载流程：沿用/修正 `identity-db://` 独立对象、AES-256-GCM、独立访问控制、SHA-256、版本与审计；Phase34 补齐 retention、legal hold、删除请求与平台审计检索。

## 5. Phase34 实施依赖

### 5.1 必须前置授权（BLOCKED_AUTH）

- 权威迁移账本 V2 Phase B 授权，注册 0028 与 Phase34 新增迁移。
- 隔离 PG16 验证环境；生产 DB 不在默认授权内。
- 身份文档加密密钥管理机制与轮换策略。
- 在线 cutover（若需要）单独授权；禁止非原子双写冒充原子。
- CURRENT 备份索引/metadata 修正的写入授权（仅收尾，不属于身份功能）。

### 5.2 外部依赖（BLOCKED_EXTERNAL）

- 真实 KYC/KYB Provider 合同、Sandbox、能力书面确认。
- 国家/地区、corridor、法律角色、税务责任确认。
- 真实身份证件上传/处理授权；未授权前只能用合成 fixture。
- MinIO/ClamAV 等镜像可用（若身份文件扫描纳入 Phase34）。

### 5.3 工程可先行（FIX_IN_PHASE34）

- 统一 13 对象领域模型与状态机。
- 触发规则引擎与 fail-closed 策略。
- Webhook 审计 PG 持久化。
- 前端事实标注修正与真实端点接线。
- 浏览器 E2E 编排与合成身份 fixture。
- 身份 evidence retention/legal hold 设计。

## 6. 主要风险

1. **事实误标风险**：前端 `Provider authoritative` 会把内部模拟包装成真实 Provider；Phase34 首轮必须修正。
2. **PII 风险**：真实身份证件未授权之前禁止上传、收集、存储；测试只用合成数据。
3. **过度收集风险**：买家 KYC 默认关闭，规则未命中不得要求身份资料。
4. **权限越界风险**：身份审核通过不得自动授予支付、结算、提现或资金能力。
5. **租户隔离风险**：0028 的 FORCE RLS、双 GUC、append-only 必须在隔离 PG16 实测，不能只看 SQL。
6. **账本风险**：0028/0052/0053 未注册前不得标 APPLIED；生产执行需独立授权。
7. **保留策略风险**：没有 retention/legal hold 时不应引入真实证件。
8. **恢复/备份风险**：当前 TSV 末行异常与 metadata 滞后应在 Phase34 收尾前修复，不能继续滚动累积。

## 7. 建议 Phase34 目标边界

允许：

- 设计并实现身份统一领域模型与 API（隔离环境）。
- 使用合成自然人/企业资料跑通 KYC/KYB、关系、证据、审核、审计闭环。
- 扩展 E2E harness，验证拒绝下载、越权访问、跨租户、append-only。
- 在授权后注册/执行隔离迁移；生产仍另授权。

禁止：

- 真实 Provider LIVE 接入。
- 真实身份证件上传或处理。
- 生产 DB Migration。
- 生产部署。
- 真实支付/退款/资金动作。
- 把 Mock/Sandbox 结果写成真实身份认证或商业就绪。

## 8. 交给下一轮设计任务的输入

- `PHASE33_FINAL_CLOSEOUT_VERIFICATION.md`：Phase33 三方一致性与备份/迁移真实状态。
- `PHASE34_EXISTING_STATE_INVENTORY.md`：13 对象、触发规则、存储、API、前端现状。
- `PHASE34_CARRYOVER_REGISTER.md`：可修复/阻塞分类。
- 本报告：就绪度、依赖、风险与边界。

下一轮应先由独立审查方确认本报告，再形成 Phase34 完整设计方案与统一实施任务书；本任务到此停止。
