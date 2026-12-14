# Phase 3.1 风险分析与控制方案

任务编号：`GCOS-COMMERCIAL-V1-PHASE3-1-OPERATIONAL-P0-DECISION-001`

状态：`PENDING FOUNDER DECISION`。本文只做风险分析，不授权实施。

## 1. 风险等级定义

| 等级 | 含义 |
|---|---|
| P0 | 可能造成错误资金记录、越权、审计不可信或错误解除交付 |
| P1 | 影响运营闭环、可追责性或可维护性 |
| P2 | 体验或效率问题，不直接改变业务正确性 |

## 2. 风险登记

| ID | 风险 | 等级 | 触发场景 | 控制方案 | 残余风险 |
|---|---|---|---|---|---|
| R-P31-01 | 新租户无 KYB 行，平台 decide 报 unknown | P1 | 注册后未 seed | 注册事务内 ensure；平台 get 精确查询 | 低；需防止绕过注册路径 |
| R-P31-02 | 商户写入他人 KYB 行 | P0 | 直接调用 DEFINER 函数 | 校验 `gcos_tenant_id()`、`gcos_user_id()`、membership OWNER；FORCE RLS 不放松 | 低；需 PG16 跨租户测试 |
| R-P31-03 | KYB 决策缺原因码 | P1 | 0026 原函数审计 payload 缺字段 | decide_v2 写 reasonCode；历史缺口显式显示 | 中；历史审计不可回填 |
| R-P31-04 | KYB 终态被绕过 | P1 | 商户重复提交或平台重复决策 | 保留 0026 白名单；`APPROVED/REJECTED` 终态不可变；行锁 | 低 |
| R-P31-05 | KYB 通过被误认为店铺启用 | P1 | 前端展示误导 | UI 明示 `tenant.status` 才是运营状态；API 分字段 | 低 |
| R-P31-06 | 普通 Mock 订单无权威凭证却可退款 | P0 | 直接改 422 绕过 | 保留 `REFUND_AUTHORITATIVE_EVIDENCE_MISSING`；不得放宽 | 低（当前）；若批准新链路须重新评估 |
| R-P31-07 | 伪造 journal/digest | P0 | 测试夹具复制生产、人工插入财务行 | 禁止伪造；只由批准的 settlement 策略同事务生成；binding 唯一约束 | 中；依赖财务政策审批与审计 |
| R-P31-08 | journal 跨订单误归属 | P0 | 使用“租户最新 journal” | binding 按 `(tenant_id, order_id)`；校验 quote/attempt/event/journal 一致 | 低；需负向测试 |
| R-P31-09 | UNKNOWN 任意 64hex 恢复成功 | P0 | 平台输入随机 digest | binding digest 核验 + permission + generation；失败保持 UNKNOWN | 低；需完整 API 测试 |
| R-P31-10 | 重复退款或累计超额 | P0 | 并发申请/重复回调 | order item lock、request idempotency、累计金额、generation | 低；已有 R2 基础 |
| R-P31-11 | 退款成功后权益未撤销 | P0 | ledger 与 entitlement 不同事务 | 沿用 R2 同事务履约桥接；binding 不绕过 | 低；需 E2E |
| R-P31-12 | Definer 函数过度授权 | P0 | 给 app 直接审计表 SELECT 或 PUBLIC EXECUTE | 精确 ACL、固定 search_path、STABLE、只 SELECT 审计表 | 低；需 ACL 验收 |
| R-P31-13 | 审计页跨租户信息泄漏 | P1 | 筛选参数绕过权限 | `platform:audit:read` + token hash 二次校验；merchant 路径不可用 | 低 |
| R-P31-14 | 审计分页漂移 | P1 | OFFSET + append-only 数据 | keyset cursor `(created_at, audit_id, source)` | 低 |
| R-P31-15 | 迁移 Down 丢失必要数据 | P1 | 直接 drop 有依赖的列/表 | 应用先回滚；依赖检查；相关退款存在时 fail-closed | 中；需人工判断 |
| R-P31-16 | 冻结边界被“顺手修改” | P0 | 改 0024/0025/PAY-SM/0026 原函数 | 只用后继对象；冻结 SHA 对账；变更清单审批 | 低 |
| R-P31-17 | 把 SKIPPED 统计为 PASS | P1 | PG16 或运行态测试未执行 | 测试报告分 PASS/FAIL/SKIPPED/NOT_EXECUTED；SKIPPED 不计 PASS | 低 |
| R-P31-18 | 真实资金/Provider 被误接入 | P0 | Mock URL 或配置误用 | 保持 mock-only；不改 provider 配置；不接真实退款 | 低 |

## 3. 资金风险专项结论

最高风险集中在 DR-P31-02 / DR-P31-04：

1. **当前安全状态**：普通 Mock 订单稳定 422，不能退款。这是合规的 fail-closed。
2. **主要变更风险**：为了让新订单可退款，需要引入 journal。若没有财务政策与订单绑定，可能产生“看似合法但来源不实”的凭证。
3. **不可接受做法**：
   - 手工插入 `"0"*64` digest；
   - 随机生成 journal id；
   - 用租户最新 journal 代替订单 journal；
   - 把 observation-only event 冒充 journal；
   - 为历史订单批量补凭证。
4. **可接受前置**：
   - 创始人明确批准 Mock 零费率 journal 策略；
   - 新链路同事务生成；
   - binding 绑定 order/quote/attempt/event/journal；
   - PG16 负向测试全部通过；
   - 不接真实资金。

## 4. 合规风险专项结论

1. KYB 必须保留提交者、审核者、原因码、策略版本、时间戳。
2. 历史 KYB 审计缺 reasonCode 不能被静默填补；统一审计页显示缺口。
3. `APPROVED` 不等于运营启用，避免把 KYB 结果用于绕过平台暂停。
4. 审计统一函数只读，不能改变 append-only 语义。
5. `platform:audit:read` 与 `platform:merchant:read` 分离；不因 KYB 查询扩大审计权限。

## 5. 回滚风险

- KYB 回滚可删除附加列，但会丢失提交轮次展示。
- 退款证据链回滚不能撤销已发生的财务事实；只能关闭未来入口。
- 若 binding 已支持创建退款，Down 必须停止并等待人工处理，不能删除证据。
- 任何回滚都不得删除历史审计或修改 immutable 表。

## 6. 实施前必须关闭的风险闸门

| 闸门 | 判定 |
|---|---|
| 创始人签署决策 | 未签署不得实施 |
| 财务零费率 journal 政策 | DR-P31-02 选 A 时必须明确 |
| POLICY-004 前置备份 | 实际代码变更前必须完成 |
| 隔离 PG16 目标库 | 仅授权隔离库，不用生产 |
| 冻结 SHA 对账 | 实施前后均 PASS |
| 测试分类 | SKIPPED 不统计为 PASS |
| 发布状态 | 保持 `COMMERCIAL RELEASE STATUS: NOT READY` |

## 7. 总体判断

- KYB 与统一审计风险可控，属于后继扩展。
- 退款证据链风险高，但当前 fail-closed 状态是安全的；不应为“看起来能用”而降低门槛。
- 如果创始人未批准零费率 journal 政策，推荐选择 DR-P31-02 方案 B，保持明确不可退款，不视为实现缺陷。

---

# 修订 R2 — 身份核验风险登记

任务编号：`GCOS-COMMERCIAL-V1-PHASE3-1-IDENTITY-VERIFICATION-EXTENSION-001`

文档版本：`REV-R2-20261204`

状态：`DESIGN ONLY / PENDING FOUNDER DECISION`

| ID | 风险 | 等级 | 控制方案 | 残余状态 |
|---|---|---|---|---|
| R-P31-19 | 无依据要求买家 KYC，过度收集敏感资料 | P0 | 买家默认不 KYC；触发需法律/Provider/风控/创始人依据 | LEGAL_OPINION_REQUIRED |
| R-P31-20 | 把多个自然人状态塞入 `merchant_review` 单字段 | P0 | 独立 NaturalPerson / Relationship / Case 模型 | 需 DR-P31-10 批准 |
| R-P31-21 | UBO/董事/授权代表关系遗漏或过期 | P1 | 关系表带角色、范围、有效期、状态；触发重新核验 | 需持续复核设计 |
| R-P31-22 | 身份文件混入商品 MinIO 与下载链路 | P0 | 禁止复用 `file_object`；独立存储、密钥、审计 | 需 DR-P31-11 批准 |
| R-P31-23 | 证件号、文件内容写入日志或错误响应 | P0 | 默认脱敏；禁止 URL/query/log；测试断言 | 需实施时验收 |
| R-P31-24 | 审核人员越权访问身份文件 | P0 | case/purpose 授权、step-up、访问审计、批量导出禁用 | 需权限位设计 |
| R-P31-25 | 证据摘要/版本缺失导致不可追责 | P0 | SHA-256、object version、key ref、policy version 必填 | 需表设计 |
| R-P31-26 | 保留期限与删除策略错误 | P0 | 法务确认期限；法律保全优先；不直接硬删 | LEGAL_OPINION_REQUIRED |
| R-P31-27 | 跨境传输无合法依据 | P0 | 默认禁止；审批、加密、审计、法律依据 | LEGAL_OPINION_REQUIRED |
| R-P31-28 | 把 Provider 假设写入系统 | P1 | 不假定字段/endpoint/能力；合同与技术确认 | PROVIDER_CONTRACT_REQUIRED |
| R-P31-29 | KYC VERIFIED 被误映射为支付/结算/提现权限 | P0 | 明确权限隔离；Provider 合同独立门槛；无钱包/payout | 需 DR-P31-12 批准 |
| R-P31-30 | 身份审计泄漏敏感信息 | P0 | 只记录元数据与摘要；统一审计 `IDENTITY` 来源；无明文 | 需审计设计 |
| R-P31-31 | 测试环境使用真实身份资料 | P0 | 禁止；使用合成数据；上线门禁 | 需实施时验收 |
| R-P31-32 | Provider 结果直接触发资金处置 | P0 | Provider 结果只作身份事实，不触发资金权限 | 需 DR-P31-12 批准 |

## R2 总体判断

- 身份核验扩展的隐私与合规风险高于普通 KYB 摘要扩展。
- 当前 DESIGN ONLY 状态安全：没有真实资料、没有 Provider、没有数据库变更。
- 在 DR-P31-09～12 签署、法律意见和 Provider 合同确认前，不得进入实施。
