# 17 · 真实 PG16 测试日志索引

生成：2026-12-12T02:20+08:00

| 日志（仓库相对路径） | 内容 | 结果 |
|---|---|---|
| `evidence/FR_DB_FULL_SUITE_FINAL.log` | 5 个测试文件 / 46 项的最终运行 | **46/46 PASS** |
| `evidence/FR_DB_FULL_SUITE.log` | 首次运行（D9 测试 SQL 参数类型问题） | 45/46，1 FAIL（测试构造） |
| `evidence/FR_PG16_ENV.log` | PG 版本、角色、RLS 状态 | PostgreSQL 16.6 / gcos_app BYPASSRLS=false / 4 表 RLS FORCE |
| `evidence/FR_web-tests.log` | Web 单测 | 25/25 PASS |
| `evidence/FR_web-typecheck.log` | Web typecheck | EXIT 0 |
| `evidence/FR_web-lint.log` | Web lint | 0 error / 38 warnings, EXIT 0 |
| `evidence/FR_web-build.log` | Web build | EXIT 0 |
| `evidence/FR_integrity.log` | baseline / ledger / 冻结哈希 | 21/21、54/54、三哈希未变 |
| `P29_FR_BUILD4.log`（工作区） | API build（最终） | EXIT 0 |

环境：隔离库 `gcos_full_mig_verify_008`，容器 `gcos-migverify-pg16`（postgres:16.6），
`RUN_DB_TESTS=1` + `TEST_DATABASE_URL`/`APP_DB_PASSWORD`。所有测试经 gcos_app 应用角色连接；
admin 角色仅用于 seed、raw DB 断言与负向构造，未被误认为应用角色 RLS 测试。
失败日志保留用于复核，未删改。
