# 关键证据索引 — UNIFIED-FULL-COMPLETION-AND-IMPLEMENTATION-VERIFICATION-001

| 证据 | 路径 / 值 |
|---|---|
| 基线 HEAD（本地=远端） | `e1fafa5eae8e54f22cdca98e12771d4d0f7dcf97` |
| 分支 | `delivery/full-source-20261214` |
| 全量测试日志 | 本轮终端执行：`node node_modules/vitest/vitest.mjs run` → 206 passed / 21 skipped / 1886 passed / 218 skipped / EXIT 0 |
| typecheck / lint / build | 均 EXIT 0（本轮终端执行） |
| Step-up 绑定实现 | `apps/api/src/auth/step-up.service.ts`（StepUpTarget / canonicalStepUpTarget / parseStepUpTarget / boundTargetHash / consume 校验） |
| Step-up 服务端目标构造 | `apps/api/src/auth/mfa-enforcement.interceptor.ts`（serverStepUpTarget） |
| Step-up 绑定测试 | `apps/api/src/auth/step-up-binding.test.ts`（AUDIT-5.1 describe，9 tests） |
| 账户关闭同事务守卫 | `apps/api/src/identity/postgres-account-lifecycle.store.ts`（assertClosurePrerequisitesOnClient / applyTransition preCommit / closeUnretained） |
| 账户关闭竞态测试 | `apps/api/src/identity/account-closure-seller.test.ts`（AUDIT-5.2，2 tests） |
| 验收脚本退出码修复 | `scripts/account_closure_003_seller_http_verify.sh`（尾部显式 exit） |
| 备份同步成功日志 | `GCOS_BACKUP_SYSTEM/ROLLING_BACKUP_20261216/sync_run_task001_final2.log`（PASS / 68552 文件 / 2,690,430,599 字节 / keyHash 44/44 / restore 35/35 / manifest PASS / single PASS） |
| 备份陈旧修复过程日志 | `sync_run_task001_prechange.log`（首次失败：改文件并发）、`sync_run_task001_retry.log`（沙箱删除阈值）、`sync_run_task001_final_state.log`（同）、`verify_task001.log`（失败态诊断） |
| staging 残留保留（未删除） | `E:/tmp/gcos_task001_staging_hold/`（.staging / .staging_round2_* / .staging_final_*） |
| 桌面预览 | `<USER_HOME>\Desktop\GCOS實時預覽\gcos-preview`（Web 3000 / API 3102，本轮未改其脚本/账号） |

历史权威核验（本轮复用，未重做）：
- `docs/delivery/GCOS_DELIVERY_..._REMEDIATION-002_20261218/evidence/GAP_TRIAGE_002.md`
- `docs/internal-readiness/final-internal-completion/GCOS_FINAL_INTERNAL_COMPLETION_MATRIX.csv`（143 项基线）
