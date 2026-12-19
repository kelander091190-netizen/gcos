# 07 · 缺陷记录、修复与 diff

生成：2026-12-12T00:50+08:00

## P29-AD-001（真实缺陷，已修复）
- **现象**：正常首次保存返回 409（修复前 DB 测试 2 FAIL）。
- **根因**：`updated_at` 在 PG 为 microsecond timestamptz；`new Date(row.updated_at).toISOString()`
  截断为 millisecond，前端回传的毫秒 token 在 CAS `updated_at = $4::timestamptz` 中与微秒值不等。
- **证据**：`'...123456+00'::timestamptz` 经 toISOString 得 `...123Z`；
  `...123Z::timestamptz = ...123456+00` → false；微秒 ISO 往返 → true。
- **修复**（最小必要）：
  1. `getPage` / `saveDraft` 的 SELECT 增加 `to_char(updated_at,'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS updated_at_iso`；
  2. `toPageView` 优先使用 `updated_at_iso`；
  3. `saveDraft` 前置比较改用微秒 token；
  4. `UPDATE ... RETURNING *, <微秒列>`，保证连续保存基线不退化。
- **回归**：测试改用服务端 token 原值（不再 new Date 截断）；新增 closure 集成测试 A2-PRECISION。
- **结果**：修复前 `P29_DB_website_service.log`（2 FAIL）→ 修复后 `P29_DB_FULL_SUITE_FINAL.log`（21/21 PASS）。

## diff 索引
- 上一轮修改：`evidence/diffs/`（8 份，相对 before_snapshot）
- 本轮精度修复后：`evidence/diffs_fixed/`（8 份，含微秒 token 修复）
- 修改前快照：`before_snapshot/`（9 份；轻量快照，非完整备份）

未删除任何安全检查，未降低断言标准；修复仅提升版本 token 精度。
