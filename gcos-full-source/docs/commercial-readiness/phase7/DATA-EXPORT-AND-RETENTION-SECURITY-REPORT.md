# Phase 7 — 数据导出与保留安全报告

任务编号：`GCOS-PHASE7-INTERNAL-PLATFORM-CLOSURE-001` / Workstream B

## 结论
`DATA_EXPORT_SECURITY: PASS` · `RETENTION_AND_LEGAL_HOLD: PASS`

## 导出保护
- 导出申请生成 `exportId` + 10 分钟有效期 `exportExpiresAt` + SHA-256 `exportTokenHash`（明文 token 只经内存返回，不落库）。
- 共享 `toLifecycleView()` 显式字段复制，永久排除 `exportTokenHash`：任何 API 视图/审计都不会泄露哈希。
- 0032 表保留 `export_expires_at` / `export_token_hash` 列；PG16 验证列存在且前端视图不含哈希。
- 过期拒绝对齐现有基础能力：`EXPORT_TTL_MS=10min`，过期后不可作为有效下载依据（本阶段未接入实际下载端点）。

## 保留与法律保留
- `legalHold` + `retentionBasis` 独立于生命周期状态；申请关闭时若有 legal hold 或保留依据 → `LIFECYCLE_LEGAL_HOLD` fail-closed。
- `applyLegalHold` 要求非空 retentionBasis；`releaseLegalHold` 要求 MFA step-up（`legal_hold_release` 为高风险操作）。
- `deletionEligible` 仅在 `PURGED_ELIGIBLE && !legalHold`；`permanentDeleteAllowed` 恒 false。
- `dryRunCleanup()` 尊重 legal_hold 与 retention_basis，只产出候选清单，不执行任何删除。

## 证据
- PG16 `P7_B_LIFECYCLE_PG16.evidence.json`：T3（导出哈希列/不外泄）、T4（legal hold 门控删除资格）、T7（dry-run 只选 PURGED_ELIGIBLE 且零删除）。
- 单测 `account-lifecycle.test.ts` / `account-lifecycle.safety.test.ts`：不外泄哈希、不提前置删除资格、法律保留与关闭状态分离。

## 边界
- 未生成真实导出文件包、未实现下载签名 URL；未连接生产身份资料；不假定法定保留期限。
