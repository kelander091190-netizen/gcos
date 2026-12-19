# Phase36 迁移变动检测（D6/D7/D8 执行后）

UTC: 2026-12-13T15:35Z
发现：D14 只读备份核对时察觉 db-lead (#8) 在 D6/D7/D8 执行窗口之后改动了 infrastructure/db：
- 重命名：`0053_subscription_lifecycle.sql` → `0053_phase33_subscription_lifecycle.sql`（含 .down.sql）
- 新增：`0054_phase36_webhook_audit.sql`（+.down.sql）、`0055_phase36_account_lifecycle_dual_guc.sql`（+.down.sql）
- 迁移计数由 up60/down55 变为 up62/down57。

影响：
1. 本轮 D6/D7/D8（phase33_isolated_verify.sh，日志 baseline_20261213_pg16_rls_crosstenant.log）验证的是含旧 0053 的迁移集（MIGRATIONS_APPLIED=56）；**未覆盖新增的 0054/0055**。
2. 新 0055 涉及 account_lifecycle dual-GUC，属 RLS 相关，必须在终审重跑隔离全迁移验证后才能对 Phase36 RLS 收敛出 PASS 结论。
3. 备份 CURRENT 在 23:29 同步时尚无 0054/0055（expected lag，非备份缺陷）；各组落地后需增量同步并复验。

处置：终审阶段（#8 完成后）重跑 phase33_isolated_verify.sh 或等效脚本，确认 0054/0055 Up/Down/Re-Up 与 dual-GUC fail-closed，再更新 03_DATABASE_AUDIT.md 与 08 终审报告。本轮不声称对 Phase36 新迁移的验收。
