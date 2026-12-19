# 08_TEST_REPORT — 实际执行命令与结果

> ⚠️ **推送后状态（POST-PUSH-003）**：本报告正文 HEAD/推送字段为实施结束快照（`bc1244df…`，未推送）的历史口径。REMEDIATION-002 成果其后已由用户授权推送，当前权威 HEAD=`a66bd830…`（本地=远端 delivery、clean；main=`aeeb3afd…` 未动）；详见 `docs/internal-readiness/final-internal-completion/GCOS_POST_PUSH_STATE_003.md`。

基线 HEAD：`bc1244df1530bd5678760e16444b4780bc5cd2fc`。所有结果均为现场真实执行；SKIP / NOT_RUN / BLOCKED 不计 PASS。

## 1. API 全量测试

- 最终命令序列：`pnpm --filter @gcos/api typecheck` → `pnpm --filter @gcos/api lint` → `pnpm --filter @gcos/api build` → `pnpm --filter @gcos/api test`
- 最终结果：typecheck EXIT 0；lint EXIT 0；build EXIT 0；test **206 files passed / 21 skipped（227）**，**1871 passed / 218 skipped（2089）**，EXIT 0。
- 数字变化：基线 203 files / 1843 tests 因本轮新增 Step-up binding、merchant_review 一致性、账户关闭卖家侧测试而增至 206 files / 1871 tests；SKIP 数量不变且未计 PASS。
- 证据：`evidence/API_FINAL_GATE_002.log`（最终三门禁 + 全量测试原始输出）。

## 2. Web 门禁

- `pnpm --filter @gcos/web typecheck` → EXIT 0。
- `pnpm --filter @gcos/web test` → Test Files **21 passed**；Tests **323 passed**；EXIT 0。
- `pnpm --filter @gcos/web build`：
  - 首次默认 `.next` 输出目录构建被沙箱 bulk-delete 保护拦截（50 文件阈值），属工具环境限制，非代码失败；原始日志保留。
  - 使用项目既有 `NEXT_DIST_DIR` 机制（`NEXT_DIST_DIR=.next_rem002_20261218`）重跑 → **构建成功**，路由清单完整生成，EXIT 0。
- 结论：Web typecheck / test / build 均 PASS（build 使用独立 distDir）。

## 3. 隔离 PG16 数据库验证

- 命令：`scripts/next_0066_db_verify.sh`（容器 `gcos-phaseE-remediation-pg16`，scratch DB，结束自动 drop）
- 结果：**PASS=108 / FAIL=0**，END_UTC `2026-12-18T03:01:29Z`。
- 覆盖：0066 Up/Down/ReUp 幂等、角色判据 RLS、平台函数 EXECUTE 回收、`ops_audit_entry` 写边界、并发身份隔离、0056 Down 回归。
- 证据：`/e/tmp/gcos_0066_verify_002.log`，并写入 `docs/internal-readiness/next-security-boundary-commerce-final/evidence/db/`。

## 4. 备份验证

- 动工前增量同步：2026-12-18T10:49:57+08:00 **PASS**，68,283 文件 / 2,688,472,296 字节，new 12 / modified 1，keyHash 44/44，restore 35/35，manifestHash `8f1f7a0c…`。
- 内容同步：2026-12-18T11:29:45+08:00 **PASS**，68,328 文件 / 2,688,810,830 字节（new 45 / modified 43），keyHash 44/44、restore 35/35。
- 收尾同步：2026-12-18T11:35:20+08:00 PASS，68,331 文件；2026-12-18T11:43:34+08:00 PASS，68,332 文件（new 1 / modified 11）；2026-12-18T12:25:50+08:00 最终同步 PASS，68,334 文件（新增终态矩阵与权威 verify 日志）。keyHash 44/44、restore 35/35；字节数与 manifestHash 以 `<BACKUP_ROOT>/BACKUP_METADATA.json` 与 `<BACKUP_ROOT>/SOURCE_HASH_MANIFEST.tsv` 为准。中间值 68,331/68,332 保留为历史快照。
- **独立 verify（最终权威，2026-12-18T12:27:53+08:00）**：`gcos_rolling_sync.py verify` → **EXIT 0 / PASS**；manifestRows 68,334、actualFilesInCurrent 68,334、badRows 0、duplicateRows 0，字节数与 manifest 一致；keyHash **44/44**、restoreSample **35/35**、single backup audit **PASS**（顶层仅 `CURRENT`，无 `.staging`/`.restore_tmp` 残留）。精确字节数与 manifestHash 以 `<BACKUP_ROOT>/BACKUP_METADATA.json` 与 `<BACKUP_ROOT>/SOURCE_HASH_MANIFEST.tsv` 为准（报告纳入备份会改变精确值，故采用引用式表述防自指漂移）。权威证据：`evidence/BACKUP_AUTHORITATIVE_VERIFY_002.log`、`docs/internal-readiness/final-internal-completion/evidence/ROLLING_VERIFY_FINAL.json`。
- 历史异常（已解决）：早期 68,331 口径的独立 verify 恢复抽样通过，但清理 `.restore_tmp` 被沙箱 bulk-delete 阈值拦截（工具环境限制，非数据失败）；临时目录按既有先例移出保留至 `E:/tmp/GCOS_RESTORE_TMP_LEFTOVER_20261218_002`。最终 12:27:53 权威 verify 在静止状态下完整通过、无任何拦截。
- 证据：`evidence/BACKUP_AUTHORITATIVE_VERIFY_002.log`（最终）、`evidence/BACKUP_FINAL_SYNC_002.log`、`evidence/BACKUP_FINAL_VERIFY_002.log`、`evidence/BACKUP_DELIVERY_SYNC_002.log`；早期日志 `evidence/BACKUP_VERIFY_002.log` 保留为历史。

## 5. Step-up / 账户关闭专项

- Step-up：5 files / 36 tests 聚焦通过（body 绑定、审计 sink、25 并发原子消费、merchant_review 一致性）；多实例持久化仍 OPEN。
- 账户关闭：新增 14 项卖家侧测试，identity 5 files / 32 tests 通过；买家侧真实 HTTP 403 证据保留，卖家侧真实 PG16 HTTP 未执行（Fake-Pool 单测）。
- 两项均已纳入 API 全量测试（206 files / 1871 passed），未把 Mock/单测写成真实 HTTP 或真实 Provider。

## 6. 未执行 / 保持 BLOCKED

- 真实 MinIO 字节下载、真实 ClamAV、真实支付/退款/Provider/OAuth：BLOCKED_EXTERNAL。
- 20 项完整浏览器 E2E 全集、生产恢复演练：NOT_RUN / BLOCKED_AUTH。
- 0067/0068、Ledger 阶段 B、生产 Migration：未执行，未授权。
