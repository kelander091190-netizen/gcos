# 02 · A 并发与版本一致性（真实 PG16）

生成：2026-12-12T00:50+08:00 · 原始日志：`evidence/P29_DB_FULL_SUITE_FINAL.log`

## 环境
隔离 PG16 + RLS FORCE + gcos_app（无 BYPASSRLS），TEST_DATABASE_URL 指向 `gcos_full_mig_verify_008`。

## 执行的测试（全部 PASS）
| 用例 | 验证内容 | 结果 |
|---|---|---|
| P28-A2 stale base → 409 | 旧版本保存被拒、DB 保留先写内容 | PASS |
| P29-A1 requireVersion 无基线 → 400 | fail-closed，不静默覆盖 | PASS |
| P29-A1 双会话同基线 | A 先成功、B 409、DB=A 内容 | PASS |
| A2-CONCURRENT | 同上（独立 closure 测试复核） | PASS |
| A2-PRECISION | 连续保存用返回的微秒 token 均成功 | PASS |

## 关键发现与修复
修复前日志 `P29_DB_website_service.log`：2 FAIL（正常保存误报 409）。
根因：JS Date.toISOString 毫秒 vs PG timestamptz 微秒。
修复：微秒 token 全链路（详见 `07_SOURCE_DIFF_AND_FIXES.md`）。
修复后：`P29_DB_FULL_SUITE_FINAL.log` 21/21 PASS。

## 结论
A1/A2 在真实 DB 层通过。前端状态机另有 25 项单测 PASS（`CLOSURE_web-tests.log`）。
