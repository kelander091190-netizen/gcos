# evidence/ — 本轮真实证据索引

所有文件均为现场执行或现场复制的原始输出，未伪造。未采集到的项目在报告中标记 NOT_RUN / BLOCKED。

| 文件 | 内容 | 采集方式 |
|---|---|---|
| `API_FINAL_GATE_002.log` | API typecheck / lint / build / 全量测试最终输出：206 files passed / 1871 passed / 21 skipped files / 218 skipped tests，EXIT 0 | `pnpm --filter @gcos/api ...` 重定向 |
| `WEB_GATE_002.log` | Web typecheck / test（323 passed）/ build 输出；默认 distDir 被沙箱 bulk-delete 拦截，独立 distDir 构建成功 | `pnpm --filter @gcos/web ...` 重定向 |
| `DB_0066_VERIFY_002.log` | 隔离 PG16 0066 验证：PASS=108 / FAIL=0，scratch DB 自动 drop | `scripts/next_0066_db_verify.sh` 重定向 |
| `BACKUP_AUTHORITATIVE_VERIFY_002.log` | **最终权威**独立 verify（12:27:53）：68,334 文件、keyHash 44/44、restore 35/35、single PASS、EXIT 0、无临时目录残留；精确字节数与 manifestHash 以 `<BACKUP_ROOT>/BACKUP_METADATA.json` 和 `<BACKUP_ROOT>/SOURCE_HASH_MANIFEST.tsv` 为准 | `gcos_rolling_sync.py verify` 重定向（静止状态） |
| `BACKUP_FINAL_VERIFY_002.log` | 历史 verify（68,328 中间口径）：68,328 文件 / 2,688,810,830 字节，44/44、35/35、manifestHash `2cbf251f…`、single PASS | `gcos_rolling_sync.py verify` 重定向；已被最终权威 verify 取代，保留不删 |
| `GAP_TRIAGE_002.md` | 63 项缺口逐项事实核验：路径存在性、测试存在性、授权/决策阻塞分类 | 现场脚本分析 CSV + 磁盘路径 + API 测试结果 |
| `STEP_UP_002_MULTI_INSTANCE_DECISION_EVIDENCE.md` | Step-up 多实例决策证据（位于 `docs/internal-readiness/final-internal-completion/evidence/`） | P0-3.1 执行体产出 |
| `ACCOUNT_CLOSURE_002_DB_DECISION_EVIDENCE.md` | 账户关闭卖家侧检查调用链/权限/RLS/攻击面/回滚建议（同上目录） | P0-3.2 执行体产出 |
| `GCOS_REPORT_CONSISTENCY_EVIDENCE_002.md` | 5 项报告不一致逐份比对（同上目录） | P0-A 执行体产出 + 总指挥补充更新 |

## POST-PUSH-003 补充证据（推送后审计整改）

| 文件 | 内容 | 采集方式 |
|---|---|---|
| `audit_003/README_AUDIT_PACKAGE.md` | 独立审计包结构与取证原则 | 总指挥编制 |
| `RESTORE_POINT_BEFORE_VERIFY.log` | 恢复点冻结前基线 verify：68,334 文件 / 44/44 / 35/35 / manifestHash `c6c80d8f…` / PASS | `gcos_rolling_sync.py verify` 重定向 |
| `RESTORE_POINT_SYNC.log` | 恢复点冻结同步：13:01:49 PASS、new 0 / modified 0 / 44/44 / 35/35 | `gcos_rolling_sync.py sync` 重定向 |
| `audit_003/REMEDIATION_002_BEFORE_AFTER.diff` | `bc1244df..a66bd830` 修改前后 Diff（55 文件，5334 行） | `git diff` 重定向 |

推送后状态权威来源：`docs/internal-readiness/final-internal-completion/GCOS_POST_PUSH_STATE_003.md`（双快照口径：实施结束 `bc1244df` 未推送 / 推送后 `a66bd830` 本地=远端 delivery、clean、main 未动）。

历史证据（未删除、未改写）：`docs/internal-readiness/final-internal-completion/evidence/`、`evidence/step_up_ticket/`、`evidence/http_ticket/`、`history/20261218_before_REMEDIATION_002/`、`history/20261218_before_POSTPUSH_003/`。

未采集：真实 MinIO 字节下载、真实 ClamAV 扫描、真实 Provider/OAuth/KYC、生产恢复演练、20 项完整浏览器 E2E、修复后 HTTP Ticket 22 项 runner 重跑。以上均保持 NOT_RUN / BLOCKED。
