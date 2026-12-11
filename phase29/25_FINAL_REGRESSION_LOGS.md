# 25 · 最终回归日志索引

生成：2026-12-12T02:38+08:00

| 日志 | 内容 | 结果 |
|---|---|---|
| `evidence/CORR_api-build.log` | API build (`nest build`) | EXIT 0 |
| `evidence/CORR_DB_FULL_SUITE.log` | 真实 PG16，5 测试文件 | **50 passed** |
| `evidence/CORR_fr001_dto-test.log` | FR-001 DTO 契约（无 DB gate） | 3 passed |
| `evidence/CORR_web-tests.log` | Web 单测 | 25 passed |
| `evidence/CORR_web-typecheck.log` | Web typecheck | EXIT 0 |
| `evidence/CORR_web-lint.log` | Web lint | 0 error |
| `evidence/CORR_web-build.log` | Web build | EXIT 0 |
| `evidence/CORR_integrity.log` | baseline/ledger/冻结哈希 | 21/21、54/54、三哈希未变 |

## 保留的历史证据（未删改）
- `evidence/FR_DB_FULL_SUITE_FINAL.log` — 上一轮 46/46 PASS。
- `evidence/FR_DB_FULL_SUITE.log` — 上一轮首次运行 45/46（D9 SQL 参数类型失败），如实保留。
- `evidence/FR_*.log`、`evidence/fr_diffs/`、`evidence/fr_before/` — 上一轮补证材料保留。

## 环境
隔离 PostgreSQL 16.6，库 `gcos_full_mig_verify_008`，容器 `gcos-migverify-pg16`，
`gcos_app` 无 BYPASSRLS，website_* 表 RLS FORCE。新增 FR-002-POOL 使用
`options=-c timezone=Asia/Shanghai` 启动参数创建专用非 UTC 服务 Pool（非独立 client SET）。
