# Phase 20 文件变更索引

工作区非 Git 仓库，无法提供 `git diff`。以下为文件级权威索引；完整 SHA-256 见 `evidence/P20_FILE_HASHES.sha256`。

## 1. 数据库

- `infrastructure/db/0043_phase20_core_persistence_and_buyer_commerce.sql`（新增，未执行）
- `infrastructure/db/0043_phase20_core_persistence_and_buyer_commerce.down.sql`（新增，未执行）

## 2. API — 持久化与模式

- `apps/api/src/fulfillment/fulfillment-persistence-mode.ts`（新增）
- `apps/api/src/fulfillment/postgres-fulfillment.repository.ts`（新增）
- `apps/api/src/fulfillment/fulfillment.module.ts`（修改）
- `apps/api/src/identity/merchant-entity-binding.ts`（修改）
- `apps/api/src/identity/merchant-entity-binding-persistence-mode.ts`（新增）
- `apps/api/src/identity/postgres-merchant-entity-binding.ts`（新增）
- `apps/api/src/identity/identity.module.ts`（修改）

## 3. API — B-01 / B-02 / B-03 / B-05

- `apps/api/src/website/public-website.dto.ts`（修改）
- `apps/api/src/website/public-website.service.ts`（修改）
- `apps/api/src/buyer/buyer-order-resolver.service.ts`（新增）
- `apps/api/src/buyer/buyer-fulfillment.service.ts`（新增）
- `apps/api/src/buyer/buyer-fulfillment.controller.ts`（新增）
- `apps/api/src/buyer/buyer-cart-recovery.service.ts`（新增）
- `apps/api/src/buyer/buyer-scoped-cart.controller.ts`（修改）
- `apps/api/src/buyer/buyer.module.ts`（修改）
- `apps/api/src/refund/refund-buyer.controller.ts`（修改）
- `apps/api/src/common/api-error.ts`（修改，additive API-local codes）
- `apps/api/src/buyer/buyer.errors.ts`（修改，optional explicit status）

## 4. Web

- `apps/web/src/lib/public-website-api.ts`（修改）
- `apps/web/src/lib/public-render-context.ts`（修改）
- `apps/web/src/components/website-editor/block-renderer.tsx`（修改）
- `apps/web/src/lib/buyer-refund-api.ts`（修改）
- `apps/web/src/app/refunds/page.tsx`（修改）
- `apps/web/src/lib/buyer-cart-api.ts`（修改）
- `apps/web/src/lib/buyer-fulfillment-api.ts`（新增）
- `apps/web/src/app/cart/recover/page.tsx`（新增）
- `apps/web/src/app/cart/[cartId]/page.tsx`（修改）
- `apps/web/src/app/order/[orderNo]/page.tsx`（修改）

## 5. 测试

- `apps/api/src/buyer/phase20-buyer-services.test.ts`（新增，7 tests）
- `apps/api/src/phase20-persistence.test.ts`（新增，3 tests）
- `apps/api/src/phase20-http-contracts.test.ts`（新增，3 tests）
- `apps/api/src/buyer/buyer-scoped-cart.test.ts`（修改以适配 recovery 依赖）
- `apps/api/src/website/public-website.controller.test.ts`（修改以覆盖 store_slug）
- `apps/web/src/lib/phase20-buyer-static.test.ts`（新增，4 tests）

## 6. 文档与追踪

- `docs/internal-readiness/phase20/` 下 10 份正式交付 + `P20_REQUIREMENT_TRACEABILITY_MATRIX.json/.md` + evidence。
- `docs/audit/full-platform-function-asset-audit/09_REMAINING_DEVELOPMENT_BACKLOG.md` 追加 §7 Phase 20 状态更新，未覆盖原审计结论。

## 7. 备份

- 实施前正式备份：`GCOS_BACKUP_20261208_232910`，CRC PASS，12/12 恢复样本，NON_DESTRUCTIVE；当前 `show-current` 仍指向该备份。
- 收尾完整备份尝试：执行 `gcos_backup.py backup --code-change --no-prune` 时因 I 盘剩余空间 90MB 失败（`OSError: [WinError 112] 磁盘空间不足`），未产生可验证的收尾备份。
- 失败暂存目录 `<BACKUP_ROOT>/.staging/FAILED_GCOS_BACKUP_20261209_003725`（约 2.6GB）为不完整快照；后续清理被批量删除安全门禁阻挡（`SAFE_DELETE_BULK_CONFIRM_REQUIRED`），未删除。保留现状并如实披露，避免误删备份区内容。
- 真实代码与 Phase20 交付物已同步桌面预览副本；抽样 SHA-256 一致。
