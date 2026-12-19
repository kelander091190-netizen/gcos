# 14 · UTC / 微秒精度测试（FR-002）

生成：2026-12-12T02:20+08:00

## 缺陷实证
隔离 PG16 `SET timezone='Asia/Shanghai'`：
- 旧 `to_char(updated_at, '...US"Z"')` → `2026-01-02T11:04:05.123456Z`（错误：本地时间标 Z）
- 新 `to_char(updated_at AT TIME ZONE 'UTC','...US"Z"')` → `2026-01-02T03:04:05.123456Z`（正确）

## 修复
统一 token 生成 SQL（getPage SELECT / saveDraft SELECT / UPDATE RETURNING 三处）：
`to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS updated_at_iso`。
toPageView 优先采用该字段；未使用 JS Date.toISOString 重新生成 CAS token；微秒不截断。

## 真实 DB 测试（FR_DB_FULL_SUITE_FINAL.log，全部 PASS）
- token 匹配 `\.\d{6}Z$`（六位微秒）✅
- UTC 与 Asia/Shanghai 会话读取同一行的 token 完全一致 ✅
- 非 UTC 会话下连续两次保存成功（用返回的微秒 token 作下一次基线）✅
- stale token 仍返回 409 ✅

结论：FR-002 CLOSED。
