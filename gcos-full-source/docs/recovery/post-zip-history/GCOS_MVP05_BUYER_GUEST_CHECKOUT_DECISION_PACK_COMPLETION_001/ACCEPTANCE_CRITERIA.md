# 验收标准与完成门禁（ACCEPTANCE_CRITERIA）

| 字段 | 内容 |
|---|---|
| 任务编号 | `GCOS-MVP05-BUYER-GUEST-CHECKOUT-DECISION-PACK-COMPLETION-001` |
| 文档版本 | `DRAFT-1.0` |
| 生成时间 | `2026-12-01 18:43 +0800` |
| 性质 | 本决策包验收 + 后续实施阶段门禁 |
| 当前结论 | 设计包可交付；实施与商业发布均 `BLOCKED / PENDING FOUNDER DECISION` |

---

## 1. 本决策包文件完整性

必须存在以下 13 份文件，且不得覆盖上一轮八份架构评估文件：

1. `ARCHITECTURE_ASSESSMENT_SUPPLEMENT.md`
2. `BUYER_GUEST_SESSION_DESIGN.md`
3. `CART_QUOTE_CHECKOUT_SEQUENCE.md`
4. `ORDER_FINALIZE_AND_DELIVERY_DESIGN.md`
5. `MULTI_ITEM_QUOTE_INTEGRITY_DESIGN.md`
6. `CHECKOUT_IDEMPOTENCY_AND_RECOVERY.md`
7. `SECURITY_AND_RLS_IMPACT.md`
8. `DECISION_REQUEST.md`
9. `ADR_DRAFT.md`
10. `IMPLEMENTATION_BREAKDOWN.md`
11. `SOURCE_AND_SCHEMA_IMPACT.csv`
12. `ACCEPTANCE_CRITERIA.md`
13. `EVIDENCE_MANIFEST.sha256`

验收方式：文件计数、CSV 列结构、SHA-256 清单逐文件比对。

---

## 2. C-1～C-9 逐项处理检查

| 差距 | 必须出现的内容 | 当前状态 |
|---|---|---|
| C-1 | 30min 冻结默认；DEC-002 PROPOSED；业务值与重开 0013 分离 | 已覆盖 |
| C-2 | Buyer Session 生命周期；hash/Cookie/过期/撤销/轮换/风控；不削弱 quote_access | 已覆盖 |
| C-3 | 禁止交易硬删除；仅撤销临时凭证；权限面 ≠ 执行面 | 已覆盖 |
| C-4 | DR-004 三种表述、行为差异、风险、推荐；明确不裁决 | 已覆盖 |
| C-5 | Checkout 幂等键、fingerprint、attempt 状态机、崩溃恢复 | 已覆盖 |
| C-6 | Guest Principal 独立身份；`req.buyer`；Tenant 正交 | 已覆盖 |
| C-7 | finalize 断点；同事务编排；不改门面签名/intent；替代方案 | 已覆盖 |
| C-8 | quote_line；v2 hash；全 item 校验；客户端零可信金额 | 已覆盖 |
| C-9 | buyer_ref 服务端派生；email 非凭证；认领与身份映射 | 已覆盖 |

---

## 3. 冻结边界检查

| 检查项 | 通过标准 | 当前状态 |
|---|---|---|
| 未修改应用源码 | 源码 SHA 与证据基线一致 | PASS（本包未写源码） |
| 未修改冻结 PRD / Migration / 历史决策 | 对应证据 SHA 与清单一致 | PASS |
| 未创建/执行/回滚 Migration | 无 Migration 写操作 | PASS |
| 未连接真实 PG / Redis / Provider | 无连接与支付操作 | PASS |
| 未改 RLS / 权限 / definer | 未执行 DDL/DCL | PASS |
| 未读取/轮换凭证 | 未输出 DSN/口令/token | PASS |
| 未把 Mock 或静态检查写成真实验收 | 所有运行态项标注 NOT RUN | PASS |
| 未覆盖上一轮八份文件 | 本包为独立目录 | PASS |

---

## 4. 方案可拆分性检查

每个 S0～S8 阶段必须包含：

- 修改文件；
- 数据库影响；
- Migration 需求；
- 前置条件；
- 具体实现内容；
- 单元测试；
- 集成测试；
- 安全测试；
- 验收标准；
- 回滚或恢复方式；
- 需要额外创始人授权的操作。

验收标准：`IMPLEMENTATION_BREAKDOWN.md` 中 S0～S8 全部具备上述字段，且 `SOURCE_AND_SCHEMA_IMPACT.csv` 可映射到阶段。

---

## 5. 后续实施阶段通用门禁

### 5.1 源码与测试

- typecheck PASS；
- 定向单测 PASS；
- 全量离线 API 测试 PASS；
- 新增测试不得只测 mock 而绕开真实 service 路径；
- 秘密扫描 0 命中；
- 新增源码必须逐文件 SHA 记录。

### 5.2 数据库与 RLS

- 新表按设计启用 RLS 或明确为精确键信任域；
- `gcos_app` 不获得 BYPASSRLS / SUPERUSER；
- 跨 tenant / 跨 buyer / 跨 store 读写拒绝；
- 不新增业务硬删除路径；
- Migration 只在单独授权后创建和执行。

### 5.3 安全

- Buyer Cookie Secure/HttpOnly/SameSite；
- token 明文不落库、不进 URL、不进日志；
- CSRF、限流、代理链、fail closed 验证；
- 越权统一错误，防枚举；
- 错误响应不泄露凭证、连接对象或敏感诊断。

### 5.4 幂等与恢复

- 同 key 同请求返回首结果；
- 同 key 不同请求 409；
- 一 Quote 一 Order；
- W1～W7 故障注入；
- Commit 后响应丢失不产生重复订单；
- 重放不重复写 order_item / order_access / entitlement。

### 5.5 支付与交付

- 生产 Mock 支付保持 fail closed；
- 真实 Provider 未授权前不接入；
- 一单一 Intent；webhook 幂等；
- 权威成功状态且金额/币种/商户匹配才释放交付；
- 数字商品 entitlement 与文件版本/hash/扫描状态匹配；
- 数字服务不默认静默自动验收。

---

## 6. 运行态验收前置（当前未关闭）

| 前置项 | 当前状态 | 影响 |
|---|---|---|
| E13 | UNKNOWN | 不得声称 D-21 runtime four-tuple 已验证 |
| `gcos_app` 真实认证 | 历史 AUTH_FAIL | 不得连接生产库验证 |
| Cart PG 集成 T1～T12 | BLOCKED / NOT RUN | 不得声称 Cart 持久化集成通过 |
| 真实 Redis | NOT RUN | 不得声称限流运行态通过 |
| 真实支付 Provider | NOT CONNECTED | 不得声称支付链路可用 |
| D-1～D-13 | PENDING | 实施不得开始 |

---

## 7. 创始人裁决检查

- D-1～D-13 全部有书面裁决；
- D-3 的业务值与 0013 重开授权分别记录；
- D-7 明确编排方案是否被认定为旁路；
- D-10 明确 DR-004 是否保持不裁决；
- D-13 明确硬删除边界；
- 裁决不等于实施授权；S1～S8 仍需逐阶段授权。

---

## 8. 最终裁决口径

```text
DESIGN PACKAGE COMPLETION: PASS（13 份文件完整后）
C-1～C-9 COVERAGE: PASS
FROZEN BOUNDARY COMPLIANCE: PASS
READY FOR IMPLEMENTATION: NO
READY FOR COMMERCIAL RELEASE: NO
FOUNDER DECISIONS: PENDING D-1～D-13
REAL DATABASE / REDIS / PAYMENT RUNTIME: NOT RUN
```

---

## 9. 停止声明

本文件只定义验收门禁。未执行任何实施或运行态验收。完成后立即停止，等待创始人裁决与后续授权。
