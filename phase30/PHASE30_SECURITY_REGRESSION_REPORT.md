# GCOS Phase30 安全回归报告

- TASK_ID: `GCOS-PHASE30-W3-CREATOR-BUILDER-FULL-PRODUCTIZATION-001`
- Gate: SECURITY_GATE = **PASS_WITH_GAPS**（本阶段变更范围 PASS；外部依赖/未授权项仍 BLOCKED）

## 1. 冻结边界核验 — PASS

三冻结文件哈希与 Phase29 基线一致，未变：
- `apps/api/src/auth/session.guard.ts` = `ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de`
- `apps/api/src/platform/platform.guard.ts` = `1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81`
- `packages/contracts/src/payment-state-machine.ts` = `b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9`

未修改 `payment.ts` / `webhook.ts` / `amount.ts`，未改 0006/0013/0014/finalize 签名、intent 白名单与退款语义；`fact.to` 唯一履约出口未变。

## 2. 租户隔离与 RLS — PASS（本阶段范围）

- E2E 步骤 11：指定 Release 回滚后，`publish` 指针与公开站 blocks 一致，未发生跨租户污染。
- E2E 步骤 19：登出后受保护 website API 返回 `401 AUTH_UNAUTHENTICATED`，权限检查通过。
- Phase29 已验证的 RLS FORCE 与 tenant isolation 未回退（21/21 baseline、54/54 ledger 全 PASS）。

## 3. 模板导入安全契约 — PASS

- 导入 body 只含 `websiteId`（`phase30-template-center.test.ts` test 4），模板 ID 只走 URL，防止客户端伪造模板来源。
- 导入前校验 9 项（schemaVersion/version/pageCount/homePage/blocksPerPage/blockCount/maxDepth/unknownTypes/slugs），校验阶段不写库（E2E 步骤 15 断言 no POST /import）。
- 未知类型、超深度、重复 slug、错误 schema 版本被正确标记。

## 4. 发布完整性 — PASS

- Release 不可变：preview 只读 `website_version` 快照，不回退 Draft（`release-view.ts`）。
- 公开站只读当前不可变 Release 快照（`w3/api.ts` 删除 draftBlocks/content 回退）。
- 回滚使用真实 `releaseId`，preview id 与 rollback target 严格一致（回归测试覆盖缺失 id/非对象输入 fail-closed）。

## 5. 敏感信息扫描 — PASS

- Phase30 变更文件中无生产密钥、真实凭证、真实资金/PII 数据写入。
- E2E 明确不存储凭证（config.note：Credentials are not stored in artifacts）。
- 测试账号、站点、订单均为隔离虚构数据，标记 `演示环境 · 所有数据为模拟，支付为 Mock，COMMERCIAL_RELEASE: NOT_READY`。

## 6. 保留与阻断项（GAPS → NOT_READY 依据）

| 项 | 状态 | 说明 |
|---|---|---|
| MinIO / ClamAV / BullMQ 镜像 | BLOCKED_EXTERNAL | 隔离环境缺镜像，真实文件扫描/对象存储/队列未验证 |
| Migration 0043 / 0044 / 0046 | 未授权/未执行 | 无单独授权，不得执行 |
| 退款权威证据 | 未闭合 | 隔离 E2E 中退款仍 422，权威证据缺失 |
| 生产 DB / Provider / 真实资金 / KYC / 生产部署 | 未授权 | 硬边界，未触碰 |
| 商业 MFA enforce | 未授权 | 仍为 off/shadow |
| 限流（auth-login limit=5/15min） | 测试副作用 | E2E 期间隔离 Redis `rl:auth-login:*` 累计触发 429；通过清理隔离 key 恢复，非产品缺陷 |

## 判定

SECURITY_GATE = **PASS_WITH_GAPS**：本阶段源码变更与运行链路的安全回归全部 PASS，冻结边界未动；但外部依赖镜像、未授权 Migration、退款权威证据、生产/资金/KYC 等仍阻断商业发布。`COMMERCIAL_READINESS: NOT_READY`。
