# PAY-EI Postgres 持久化 — 证据索引

| 文件 | 说明 |
|---|---|
| `FINAL_ACCEPTANCE_REPORT.md` | 最终验收报告、结论、验证汇总、状态标记 |
| `FILE_MANIFEST.md` | 新建 / 修改文件清单与冻结边界 |
| `INTERFACE_IMPLEMENTATION.md` | `PaymentIntakeStore` 各方法实现映射 |
| `FROZEN_SHA_COMPARISON.md` | 7 项冻结文件 SHA 对比，全部 MATCH |
| `OPEN_ITEMS.md` | 未解决事项与授权边界 |
| `FROZEN_SHA.log` | 当前冻结文件 SHA 原始命令输出 |
| `root-typecheck.log` | 全仓 typecheck：6/6 workspace 项目 PASS |
| `pay-ei-targeted-tests.log` | PAY-EI 定向测试：34/34 PASS |
| `contracts-tests.log` | contracts 全量测试：76/76 PASS |
| `api-tests.log` | API 全量测试：384 passed / 159 skipped / 543 total |
| `SHA256_MANIFEST.txt` | 本目录交付文件 SHA-256 清单（不含清单自身与备份日志） |

## 明确未产生的证据

- 无 PostgreSQL 连接日志；
- 无 Migration / SQL 执行日志；
- 无 Docker 启动或容器操作日志；
- 无真实 Provider 请求 / 响应日志；
- 无真实资金、退款、结算证据。

这些均属于后续单独授权范围。
