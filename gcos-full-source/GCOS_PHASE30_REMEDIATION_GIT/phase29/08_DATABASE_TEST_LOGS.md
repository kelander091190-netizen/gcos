# 08 · 数据库测试原始日志索引

生成：2026-12-12T00:50+08:00

| 日志 | 内容 | 结果 |
|---|---|---|
| `evidence/P29_DB_website_service.log` | 修复前首次 DB 运行 | 2 FAIL（暴露精度缺陷） |
| `evidence/P29_DB_website_service_FIXED.log` | 精度修复后首跑 | 1 FAIL（测试截断 token） |
| `evidence/P29_DB_FULL_SUITE.log` | closure 测试构造中 | 1 FAIL（测试数据构造） |
| `evidence/P29_DB_FULL_SUITE_FINAL.log` | 最终完整套件 | **21/21 PASS** |
| `evidence/P29_DB_FIX_api_build.log` | 修复后 API build | EXIT 0 |

环境：隔离 PG16 postgres:16.6，库 gcos_full_mig_verify_008，RLS FORCE，gcos_app 无 BYPASSRLS。
所有日志为原始 stdout/stderr，未删改；失败日志保留用于独立复核缺陷发现过程。
