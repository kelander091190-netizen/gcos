> **UPDATED VERSION — 2026-12-03 — GCOS-MVP05-REFUND-FOUNDER-DECISION-ARCHIVE-001**
> Supersedes: `GCOS_MVP05_REFUND_LIFECYCLE_DESIGN_AND_CHANGE_PROPOSAL_001/REFUND_ENTITLEMENT_REVOCATION_DESIGN.md` (SHA-256 `13f9153c8290ba27c4b15ff4f7b4295c4b704105db45631a1061c8fa1016b0ac`).
> 原始版本保留于原目录，未覆盖、未删除。本版依据创始人已批准 DR-REF-001…013 更新；批准 ≠ 实施授权。
> 实施授权 PENDING；不授权 SQL/Migration/数据库/Provider/真实资金/生产变更。

# Refund Entitlement Revocation Design — GCOS-MVP05-REFUND-LIFECYCLE-DESIGN-AND-CHANGE-PROPOSAL-001

生成时间：2026-12-03
性质：**设计完成，未实现**。基于现有 `delivery_entitlement` / `order_access` / presigned URL / Quote revoke 骨架；不重建交付模块。

## 0. 必须明示的能力边界（不可夸大）

1. 数据库 `delivery_entitlement.status='revoked'` **只阻止新的下载授权**，**不能收回买家已下载到本地的文件**。仓库中无「已下载文件自动收回」机制，任何实现都无法做到。
2. 已签发的 presigned URL（900s TTL）**无服务端即时失效机制**：AWS SigV4 预签名 URL 无服务端状态，代码中无撤销入口/黑名单/key 轮换触发点。撤销后旧链接在剩余 TTL 内仍可能可用，只能靠 900s TTL 收敛。
3. `order_access` 表无 RLS、无过期、无撤销字段；`resolveAccess` 仅 token_hash 等值查询，access token 本身**不可撤销**。撤销下载能力依赖 `delivery_entitlement.status` 在 `getBuyerDownload` 中的二次校验。
4. Delivery Bridge（`0021`）状态无 `revoked`（仅 pending/ready/fulfilled），因此**退款撤销不改 bridge 状态**；bridge 是履约事实记录，保持不可变。

## 1. 触发状态与幂等

| 项 | 设计 |
|----|------|
| 触发点 | **【DR-REF-002=C】仅全额退款 `PROCESSING→SUCCEEDED` 成功后**触发全部 entitlement revoke；部分退款成功**不撤销**。若在 `APPROVED/PROCESSING` 阶段撤销，会导致"钱未退先断权"，故禁止 |
| 精确顺序 | 与财务 posting 的关系见 §4；推荐：先 `postRefundSucceeded`（成功/observation-only）→ 同事务写退款成功状态 → 提交后触发 revoke（outbox/retry） |
| 幂等 SQL | `UPDATE delivery_entitlement SET status='revoked', updated_at=now() WHERE order_id=$1 AND tenant_id=$2 AND status='active'`，0 行视为成功（已撤销），不报错 |
| 可恢复 | revoke 失败/退款被人工翻转为未成功时可 `SET status='active'` 恢复；恢复同样幂等（`WHERE status='revoked'`），必须写审计并需平台授权。**【DR-REF-009】entitlement 恢复与账务反向冲回分开处理；本阶段不支持自动反向冲回** |
| 范围 | **【DR-REF-002=C】仅全额退款成功后撤销全部 entitlement；部分退款不撤销**。禁止"按比例降级"或"部分退款全撤" |

## 2. 下载请求的处理

- `order.service.ts:511` `getBuyerDownload` 已有 `JOIN delivery_entitlement ... status='active'` 校验；revoke 后新请求返回 `ORDER_NOT_PAID`（建议新错误码 `ENTITLEMENT_REVOKED` 更精确，需 API 契约同步）。
- **正在下载的请求**：presigned URL 签发后即与服务端解耦，无法中途撤回。设计上：
  1. revoke 与签发在同一 DB 事务中 CAS：签发前必须 SELECT entitlement FOR SHARE / 校验 status；若 revoke 已提交，后续签发被拒。
  2. 已签发 URL 的剩余 TTL 风险由 §0.2 明示，产品层需在退款成功页面提示。
  3. file key 轮换使旧 URL 失效需重签所有有效订单 URL，成本/影响大，**DR-REF-007 已批准接受 900s TTL 限制，本阶段不实现 key 轮换**；不得虚假承诺远程收回。

## 3. 重试与审计

- 新增 `entitlement_revoke_task`（Migration 0025 提案）记录：`refund_id / order_id / entitlement_id / tenant_id / state(PENDING/IN_PROGRESS/DONE/DEAD_LETTER) / attempts / next_attempt_at / last_error_code / generation`。
- Worker 幂等重试：状态 DONE 跳过；同一 `refund_id` 唯一键保证不重复建 task。
- 参考 `ledger_recovery_task`（0024）的状态机与 generation fencing 模式。
- 每次 revoke/恢复写 `financial_audit_log`（或退款专用审计表）不可变记录，含 actor、reason、refund_id、tenant、evidence。

## 4. 退款成功但撤销失败 / 账务成功但撤销失败

- **账务成功 + revoke 失败**：资金已退，但不能让买家继续访问。处理：
  1. revoke task 进入重试，DeAD_LETTER 告警平台人工介入；
  2. 期间临时阻断下载：在 `getBuyerDownload` 增加 `refund_success_pending_revoke` 检查（退款单 SUCCEEDED 但 task 未 DONE → 拒绝下载），作为兜底；
  3. 人工修复后标记 DONE 并恢复一致性检查。
- **账务失败（NEEDS_REVIEW）+ revoke 未触发**：不撤销 entitlement（钱未退），退款单停留 UNKNOWN/NEEDS_REVIEW，平台裁定。
- **恢复路径**（退款被人工判定无效）：平台授权 `status='revoked'→'active'` 写审计；**【DR-REF-009】entitlement 恢复与账务反向冲回分开处理，本阶段不支持自动反向冲回**；账务如需反向须另行裁定与授权。

## 5. 与账务 posting 的顺序一致性

- 推荐"先账务、后撤销"，两者通过退款单状态串联：
  `SUCCEEDED(业务) 提交 → outbox 事件 → (a) postRefundSucceeded 幂等；(b) entitlement revoke 幂等`；两者互不阻塞，各自可重试，最终一致性。
- 不采用"同事务强一致"的理由：Financial Ledger 的 posting 是独立模块，跨模块同事务会耦合冻结边界；现有 Delivery Bridge 的同事务是支付履约路径，退款方向无对应冻结契约。
- 冻结边界：不改 `order-settlement-ledger.adapter.ts` 的履约逻辑；不在 PAY-SM/PAY-EI 中加退款事件。

## 6. 审计要求汇总

- revoke / 恢复 / 重试 / 失败均写 append-only 审计，引用 `refund_id`。
- 审计含 `entitlement_id`、`tenant_id`、`from_status`、`to_status`、`actor`、`reason_code`、`evidence_sha256`、`created_at`。
- 禁止硬删除；Down Migration 对非空 revoke 审计 fail-closed。

## 7. 结论

`ENTITLEMENT REVOCATION DESIGN: COMPLETE（设计完成）；实现状态：NOT IMPLEMENTED。`
能力边界已充分披露：撤销仅阻断新下载授权，不收回本地文件、不立即使已签发 presigned URL 失效。
