# 真实变更文件清单 — UNIFIED-FULL-COMPLETION-AND-IMPLEMENTATION-VERIFICATION-001

本轮实际修改的源码/脚本文件（均在权威工作区 E:，已纳入最终备份）：

| # | 文件 | 用途 | 审计项 |
|---|---|---|---|
| 1 | `apps/api/src/auth/step-up.service.ts` | StepUpTarget 类型、canonicalStepUpTarget、parseStepUpTarget、ticket boundTargetHash、challenge/consume 完整目标绑定与校验 | 5.1 |
| 2 | `apps/api/src/auth/mfa-enforcement.interceptor.ts` | serverStepUpTarget 服务端权威目标构造；consume 传入 target | 5.1 |
| 3 | `apps/api/src/auth/account-security.controller.ts` | 商户 challenge DTO/控制器支持 target 声明与 fail-closed 解析 | 5.1 |
| 4 | `apps/api/src/platform/platform-auth.controller.ts` | 平台 challenge DTO/控制器支持 target 声明与 fail-closed 解析 | 5.1 |
| 5 | `apps/api/src/common/api-error.ts` | 新增 MFA_STEP_UP_TARGET_REQUIRED / MFA_STEP_UP_TARGET_MISMATCH | 5.1 |
| 6 | `apps/api/src/auth/step-up-binding.test.ts` | 新增 9 个完整目标绑定测试 | 5.1 |
| 7 | `apps/api/src/identity/postgres-account-lifecycle.store.ts` | assertClosurePrerequisitesOnClient 同事务检查；applyTransition preCommit；closeUnretained 同事务重检 | 5.2 |
| 8 | `apps/api/src/identity/account-closure-seller.test.ts` | 新增 2 个竞态回归测试 | 5.2 |
| 9 | `scripts/account_closure_003_seller_http_verify.sh` | 显式退出码传播（FAIL>0→1 / PASS<=0→2 / 否则 0） | 5.3 |
| 10 | `docs/delivery/GCOS_DELIVERY_UNIFIED-FULL-COMPLETION-AND-IMPLEMENTATION-VERIFICATION-001_20261218/*` | 本轮精简交付文档 | 交付 |

未修改：数据库 schema / migration（无 0028/0042/0043/0067/0068）；main 分支；任何前端业务页面逻辑（仅新增后端能力，保持向后兼容）；桌面预览目录（本轮未改）。

未推送：Git 工作区（克隆）未提交、未推送；本轮改动仅在 E 盘权威工作区与备份中，等待独立审计后再决定是否提交。
