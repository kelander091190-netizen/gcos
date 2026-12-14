# Implementation Authorization Matrix — Phase 3.1 Unified Package

任务编号：`GCOS-COMMERCIAL-V1-PHASE3-1-UNIFIED-FOUNDER-DECISION-PACKAGE-001`

状态：`PENDING FOUNDER DECISION / IMPLEMENTATION NOT AUTHORIZED BY THIS PACKAGE`

## 1. 本文件性质

本文件只把后续工作拆分为独立实施授权阶段，不执行任何阶段，不创建正式完整备份包，不创建或执行 Migration，不连接数据库，不修改源码、权限、RLS 或 DEFINER。

所有实际实施必须另行取得创始人实施授权。即使创始人批准架构决策，也不自动获得源码、数据库、Provider、真实身份资料或真实资金操作权限。

所有实际代码变更前必须执行 `GCOS-INFRA-DUAL-AREA-BACKUP-POLICY-004` 前置正式完整备份门禁。

Migration 编号必须由授权实施阶段重新核对 Migration Ledger / Registry 后确定。本文件中的“预计 Migration 范围”不是合法编号结论，也不是创建授权。

## 2. 阶段总表

| 阶段 | 内容 | 需 DB 授权 | 需单独创始人实施授权 | 主要前置 |
|---|---|---:|---:|---|
| A | KYB 自助提交、补充及重提 | 是 | 是 | DR-P31-01/05/06 批准；备份门禁；Migration 编号确认 |
| B | KYB/KYC 身份主体与关联关系模型 | 是 | 是 | DR-P31-09/10 批准；法律范围意见；备份门禁 |
| C | 身份核验案件、决策和历史 | 是 | 是 | DR-P31-10 批准；B 阶段完成；备份门禁 |
| D | 身份资料独立存储与访问审计 | 是 | 是 | DR-P31-11 批准；法律意见；存储隔离确认 |
| E | Mock 退款权威证据链 | 是 | 是 | DR-P31-02 批准；FIN-P31-ZERO-JOURNAL-01 单独批准 |
| F | UNKNOWN 退款恢复验证 | 是 | 是 | E 阶段 binding；DR-P31-04 批准；DR-REF 白名单确认 |
| G | 平台统一审计 | 是 | 是 | DR-P31-03/06/08 批准；权限矩阵不变 |
| H | 隔离 PG16 Runtime Acceptance | 是 | 是 | 授权隔离库；不得连生产 |

## 3. 阶段 A — KYB 自助提交、补充及重提

- **允许修改的源码范围**：
  - `apps/api/src/auth/auth.service.ts` 中注册事务调用 ensure。
  - `apps/api/src/merchant/merchant-operations.service.ts`。
  - 商户 KYB controller/DTO。
  - 平台商户详情 controller/service/page。
  - 与 KYB 状态显示、原因码和提交轮次直接相关的前端页面。
- **预计 Migration 范围**：
  - `merchant_review` 附加列。
  - ensure / submit / get / decide_v2 函数。
  - 精确 GRANT。
  - 编号待 Migration Ledger / Registry 确认。
- **是否需要数据库授权**：是，仅隔离目标库。
- **测试范围**：KYB-01 至 KYB-15；跨租户、终态、原因码、ACL、RLS、Down。
- **禁止事项**：
  - 不改 0026 文件和原函数签名。
  - 不改 0026 枚举。
  - 不改 Phase 2 权限矩阵。
  - 不把 `APPROVED` 映射为 `tenant.status=active`。
  - 不授予 `gcos_app` 底表写权限。
- **验收证据**：
  - `SOURCE_CLOSURE`。
  - 隔离 PG16 `RUNTIME_ACCEPTANCE`。
  - API/Web 全量测试与 SKIPPED 分项。
  - 冻结 SHA 对账。
  - POLICY-004 备份证据。
- **是否需要单独创始人授权**：是。

## 4. 阶段 B — KYB/KYC 身份主体与关联关系模型

- **允许修改的源码范围**：
  - 新增 Identity Subject Module。
  - `MerchantEntity` / `NaturalPerson` / `PersonRelationship` 对应 service、repository、DTO。
  - 关系角色、范围、有效期、状态相关 API。
- **预计 Migration 范围**：
  - 企业主体表、自然人主体表、关系表。
  - 只读/受控写入 DEFINER 函数。
  - 精确 ACL。
  - 编号待 Registry 确认；不得合并 Provider 配置或资金权限。
- **是否需要数据库授权**：是，仅隔离目标库。
- **测试范围**：ID-01、ID-02、ID-05 至 ID-08、ID-23；多企业多关系、角色有效期、fail-closed、冻结边界。
- **禁止事项**：
  - 不把自然人状态写入 `merchant_review`。
  - 不把 `merchant_profile` 作为身份事实来源。
  - 不处理真实身份文件。
  - 不自动授予资金权限。
  - 不假定 Provider 字段或能力。
- **验收证据**：
  - 源码 closure。
  - 关系模型 PG16 验证。
  - 跨租户和角色有效期负向测试。
  - 冻结边界 PASS。
- **是否需要单独创始人授权**：是。

## 5. 阶段 C — 身份核验案件、决策和历史

- **允许修改的源码范围**：
  - Verification Case Module。
  - Decision / ReviewHistory service、repository、API。
  - 平台身份复核队列最小实现。
- **预计 Migration 范围**：
  - `verification_case`、`verification_decision`、`identity_review_history`。
  - 状态转换和审计写入函数。
  - 编号待 Registry 确认。
- **是否需要数据库授权**：是。
- **测试范围**：ID-02、ID-04、ID-12、ID-15 至 ID-18、ID-21、ID-24。
- **禁止事项**：
  - 不覆盖历史案件。
  - 不把 KYC VERIFIED 映射为支付、结算或提现权限。
  - 不把 Provider 结果直接写入 VERIFIED，除非合同与技术评估完成且另案授权。
  - 不删除 ReviewHistory。
- **验收证据**：
  - 状态机测试。
  - append-only 历史验证。
  - 权限隔离验证。
  - 统一审计 `IDENTITY` 来源元数据投影验证。
- **是否需要单独创始人授权**：是。

## 6. 阶段 D — 身份资料独立存储与访问审计

- **允许修改的源码范围**：
  - Identity Evidence Module。
  - 独立对象存储 adapter。
  - 受控上传、预览、下载、导出、删除请求 API。
  - `IdentityAccessAudit` 写入与只读投影。
- **预计 Migration 范围**：
  - `verification_evidence` 元数据表。
  - `identity_access_audit`。
  - 受控 DEFINER 函数。
  - 编号待 Registry 确认。
- **是否需要数据库授权**：是。
- **是否需要存储授权**：是，独立 bucket/prefix、密钥和审计配置。
- **测试范围**：ID-09 至 ID-14、ID-19 至 ID-22。
- **禁止事项**：
  - 不复用 `file_object`。
  - 不进入商品 presigned download。
  - 不记录证件号明文、文件内容或原始 URL。
  - 不默认开启批量导出。
  - 不使用真实身份证明资料做测试数据。
  - 未取得法律意见前不定义保留期限、删除例外或跨境传输。
- **验收证据**：
  - 存储隔离证明。
  - 加密与摘要完整性验证。
  - 访问审计全量验证。
  - 脱敏测试与日志泄漏负向测试。
- **是否需要单独创始人授权**：是；且需法律意见和身份资料处理授权。

## 7. 阶段 E — Mock 退款权威证据链

- **允许修改的源码范围**：
  - 公开购买页下单链路。
  - Cart/Quote/Checkout 调用。
  - `OrderSettlementLedgerAdapter.markPaidOnce`。
  - 退款 repository context 调用。
  - 订单绑定证据写入逻辑。
- **预计 Migration 范围**：
  - `refund_settlement_evidence_binding`。
  - `gcos_refund_load_order_context_v2`。
  - 必要 GRANT。
  - 编号待 Registry 确认；原建议编号 0028 不可直接采用。
- **是否需要数据库授权**：是。
- **测试范围**：REF-01 至 REF-11、REF-16、REF-17、REF-18。
- **前置**：
  - DR-P31-02 批准。
  - `FIN-P31-ZERO-JOURNAL-01` 单独批准。
  - `DR-M1A2-002` 继续 OPEN。
- **禁止事项**：
  - 不伪造 journal/digest。
  - 不回填旧订单。
  - 不使用租户最新 journal。
  - 不改 PAY-SM、PAY-EI、0024、0025、finalize 签名。
  - 不接真实 Provider 或真实资金。
- **验收证据**：
  - 新订单权威链路端到端证据。
  - 跨订单/冲正/金额不一致负向测试。
  - 冻结 SHA 对账。
  - 隔离 PG16 运行态。
- **是否需要单独创始人授权**：是。

## 8. 阶段 F — UNKNOWN 退款恢复验证

- **允许修改的源码范围**：
  - `resolveUnknown` 服务逻辑。
  - 平台退款恢复 controller/DTO。
  - 证据核验函数调用。
  - 失败审计字段。
- **预计 Migration 范围**：
  - `gcos_refund_verify_evidence`。
  - 若与 E 同 Migration，必须在实施授权中显式写明；不得默认合并。
- **是否需要数据库授权**：是。
- **测试范围**：REF-12 至 REF-16。
- **禁止事项**：
  - 任意 64hex 不得恢复成功。
  - 失败不得过账或撤权。
  - `platform:refund:resolve` 仍仅 OWNER/ADMIN，无 alias。
  - 不改 DR-REF 状态机。
- **验收证据**：
  - 正确 digest 恢复。
  - 错误 digest / 错误 generation / 跨租户 / SUPPORT 拒绝。
  - 失败状态与审计验证。
- **是否需要单独创始人授权**：是；建议与 E 同批裁决，但必须单独验收。

## 9. 阶段 G — 平台统一审计

- **允许修改的源码范围**：
  - 平台 audit service/controller。
  - 平台 audit 前端页面。
  - 统一 filters 与 cursor UI。
- **预计 Migration 范围**：
  - `gcos_platform_audit_unified_list`。
  - Definer 对必要审计底表 SELECT。
  - 精确 GRANT 和 REVOKE。
  - 编号待 Registry 确认。
- **是否需要数据库授权**：是。
- **测试范围**：AUD-01 至 AUD-12；未来 ID-21。
- **禁止事项**：
  - 不授予 app 审计底表 SELECT。
  - 不修改 `gcos_platform_audit_list` 签名。
  - 不修改 Phase 2 权限矩阵。
  - 不输出 token、密钥、证件号明文或身份文件内容。
  - 不把 SKIPPED 来源混入 PASS。
- **验收证据**：
  - 跨来源查询。
  - cursor 稳定性。
  - ACL 负向测试。
  - 数据最小化测试。
- **是否需要单独创始人授权**：是。

## 10. 阶段 H — 隔离 PG16 Runtime Acceptance

- **允许修改的源码范围**：
  - 仅有隔离运行态验证脚本、测试夹具和报告文件；不得改业务语义。
- **预计 Migration 范围**：
  - 不新增 Migration；验证已授权阶段产生的后继 Migration。
- **是否需要数据库授权**：是，且仅授权隔离库。
- **测试范围**：
  - 对应阶段的 Up / Down。
  - RLS、owner、DEFINER、ACL。
  - 跨租户、并发、幂等、失败回滚。
  - 关键业务链路。
  - SKIPPED 分项。
- **禁止事项**：
  - 不连生产。
  - 不手工改账本伪造 PASS。
  - 不处理真实身份资料。
  - 不接真实 Provider 或真实资金。
  - 不把 UNKNOWN / NOT_EXECUTED 写成 PASS。
- **验收证据**：
  - `PG16_RUNTIME_ACCEPTANCE`。
  - attempt/generation/result 记录。
  - 结构、RLS、ACL、审计、Down/fail-closed 证据。
- **是否需要单独创始人授权**：是。

## 11. 共同禁止事项

```text
NO_BUSINESS_SOURCE_CHANGE_WITHOUT_IMPLEMENTATION_AUTH: REQUIRED
NO_MIGRATION_CREATE_REGISTER_EXECUTE_WITHOUT_IMPLEMENTATION_AUTH: REQUIRED
NO_DATABASE_CONNECTION_WITHOUT_IMPLEMENTATION_AUTH: REQUIRED
NO_SQL_EXECUTION_WITHOUT_IMPLEMENTATION_AUTH: REQUIRED
NO_RLS_ROLE_PERMISSION_DEFINER_CHANGE_WITHOUT_IMPLEMENTATION_AUTH: REQUIRED
NO_FROZEN_SEMANTICS_CHANGE: REQUIRED
NO_REAL_IDV_PROVIDER: REQUIRED
NO_REAL_PAYMENT_PROVIDER: REQUIRED
NO_REAL_IDENTITY_DOCUMENT: REQUIRED
NO_REAL_FUNDS: REQUIRED
NO_PRODUCTION: REQUIRED
NO_NEW_FORMAL_FULL_BACKUP_BY_THIS_PACKAGE: REQUIRED
```

## 12. 签署栏

```text
阶段 A：____________________
阶段 B：____________________
阶段 C：____________________
阶段 D：____________________
阶段 E：____________________
阶段 F：____________________
阶段 G：____________________
阶段 H：____________________

签署人：____________________
签署日期：____________________
```

空白表示未授权实施。
