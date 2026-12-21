# 09 工程回归

## 测试统计

| 包 | PASS | FAIL | SKIP |
|---|---:|---:|---:|
| API | 2363 | 0 | 273 |
| Worker | 26 | 0 | 0 |
| Shared | 81 | 0 | 0 |
| Contracts | 76 | 0 | 0 |
| Web | 344 | 0 | 0 |
| **合计** | **2890** | **0** | **273** |

本轮新增专项：16/16 PASS（8 Worker 实际执行 + 8 跨租户前置条件）。

## 构建与静态检查

| 检查 | 结果 |
|---|---|
| API build | EXIT 0 |
| Worker build | EXIT 0 |
| API typecheck | EXIT 0 |
| API lint | EXIT 0 |
| Shared typecheck | EXIT 0 |
| Contracts typecheck | EXIT 0 |
| Web typecheck | EXIT 0 |
| Web lint | EXIT 0，9 warnings（既有未使用变量，0 errors） |

Web build 沿用 R1.3.3.5 的 `PASS_WITH_GAPS` 记录：本地 safe-delete guard 阻断 `.next` 批量清理；本轮没有关闭护栏、没有强制删除、没有伪造 build PASS。

证据：`evidence/08_api_full_test.log` 至 `evidence/18_web_lint.log`。
