# 05 — 上一轮审计发现与整改状态

> 输入：`docs/internal-readiness/final-internal-completion/GCOS_FINAL_SECURITY_REMEDIATION_REPORT.md`、`GCOS_FINAL_ACCOUNT_LIFECYCLE_REPORT.md`、`GCOS_FINAL_W3_ACCEPTANCE_REPORT.md`、`STEP_UP_HTTP_TICKET_REPORT.md`、`GCOS_FINAL_ARCHITECTURE_DECISIONS.md`，及 `next-platform-completion-commercial-closure/GCOS_FINAL_REMAINING_GAPS.md`（G-01…G-17）。
> 口径：已修 = 有源码 + 测试/HTTP 证据；仍 OPEN = 需下一代任务或 ChatGPT 决策；文档不一致 = 必须在新一轮收口。

## 1. 已实际修复的明确缺陷（9 项，均有证据）

| # | 缺陷 | 修复 | 证据 |
|---|---|---|---|
| 1 | Media retry `retryable: definite ? false : true`（数组恒 truthy → 永不重试） | `retryable: !isDefinite` + 14 项回归测试 | media vitest 13 files / 364 tests |
| 2 | Media worker 用共享 `DATABASE_POOL` | 改 `PLATFORM_DATABASE_POOL`，fail-closed | 真 PG16 故障注入 3/3 |
| 3 | reporting 平台 dashboard 走平台池 42501 | token 自认证 dashboard 留共享池；`gcos_platform_report_aggregates` 走平台池 | tsc 0 / vitest 1827 |
| 4 | `formatMinorMoney()` 固定 /100 + 写死 locale | 委托 `presentMoney`（USD/JPY/KWD，非法 fail-closed） | NEW_GAP-005 单测，Web 323 passed |
| 5 | 订单页缺失状态默认 `PAID` | 改 `UNKNOWN` + slate 中性展示 | tsc 0、vitest 21/323 |
| 6 | KYB 审核误用 `privilege_elevation` | 新增 `merchant_review_decision` operation + policy + 前端 challenge / `x-step-up-token` | web 322 passed、HTTP Ticket |
| 7 | provider 端点缺权限声明致 Ticket 门不可达 | 补 `@RequireMerchantPermission(SETTINGS_MANAGE)` | HTTP 3/3 |
| 8 | `GCOS_STEP_UP_TTL_MS` env 不生效 | `resolveStepUpTtlMs(env, injected?)`，正整数生效 | `step-up-ttl.test.ts` 7 例 + HTTP 1ms `MFA_STEP_UP_EXPIRED` |
| 9 | 账户关闭 `verifyClosure` 名实不符（不查订单/争议/未结款） | `postgres-account-lifecycle.store.ts:287 assertClosurePrerequisites` 同事务 GUC + 订单/退款/争议查询；`gcos_refund_list_by_buyer()` DEFINER 绕过 SELECT 权限；结构化错误码 | 真实 HTTP 403 `ACCOUNT_CLOSURE_OPEN_ORDERS`；identity vitest 71 |

## 2. D-001 平台数据库信任边界（核心，PASS_WITH_GAPS）

- 0066：独立登录角色 `gcos_platform_app`、角色判据 RLS（37 条 GUC 分支改写，残留 0）、11 平台函数 EXECUTE 回收、`ops_audit_entry` ENABLE+FORCE RLS、48 表最小授权、DELETE 31→19。隔离 PG16 `next_0066_db_verify.sh` **PASS=108 / FAIL=0**。
- 平台池 fail-closed：缺 `PLATFORM_DATABASE_URL` 拒绝启动，无共享池回退；真实 HTTP 平台登录/Outbox/Media 200，商户/伪造 GUC 401。
- **仍 OPEN**：14 个 token 自认证平台函数（0067）、16 个 migadmin-owned DEFINER、35 张无 RLS 表、19 张可 DELETE 表、2 条历史 `USING(true)` 读策略、`gcos_reconciliation_case_list_v2` 残余。均需 DEC-01/02/03 决策，不得擅自写迁移。

## 3. Step-up HTTP Ticket（PASS_WITH_GAPS）

- 真实 HTTP 三操作：PASS 22 / FAIL 0 / BLOCKED 6 / SKIP 0，`RUNNER_EXIT=0`；未登录 401、无 Ticket `MFA_STEP_UP_REQUIRED`、错误 context `MFA_STEP_UP_CONTEXT_MISMATCH`、重放 `MFA_STEP_UP_REPLAY`、合法 Ticket 到 Controller；DB `auth_security_event` MFA_VERIFY_SUCCESS 46 / FAILED 1。
- 终版日志 `evidence/http_ticket/run_20261217T234016Z.log`，此前 6 次运行（含失败）全部保留。
- 测试 HEAD 为 `86b97501…`（中途快照）；最终 HEAD `bc1244df…` 含修复后的台账/备份证据提交。**下一轮必须把 HTTP Ticket 证据绑定到最终 HEAD 重跑或说明版本覆盖关系**。
- **仍 OPEN（DEC-04/05）**：Ticket 不绑定 body 关键参数（改参数仍可消费）、签发/消费无 DB 审计 sink（`onAuditEvent` 未接）、进程内 Map 非原子 consume 且跨实例不共享（实测 `MFA_STEP_UP_INVALID`）、无服务不可用运行时开关。`merchant_review_decision` 的 operation 元数据与专项测试需补齐。

## 4. 账户 / 身份 / 隐私（33 项核验）

- 合计 33 项：DONE 9 / IMPL_UNVERIFIED 11 / PARTIAL 10 / NOT_IMPL 2 / BLOCKED 0 / DEFECT 1（团队离职撤销 G5）。
- 关键缺口：商户 Refresh Token 轮换 NOT_IMPLEMENTED（依赖未执行 0030）；关闭前检查 L8 已由本轮修复但报告仍写 DEFECT（报告滞后，见第 6 节）；关闭后删除范围/法务保留期（DEC-06）；多租户主租户选择（冲突 C）；MFA enforce 生产默认值（冲突 D）。
- 数据删除边界：`account-lifecycle.ts:118-123` 服务"never deletes data"，`permanentDeleteAllowed=false`；不可变审计/交易记录不因账户关闭删除。

## 5. 其他审计数字与残留

- lockfile `21fe3d13…`，audit critical 0 / high 0 / moderate 4 / low 0（3 条 prod 可达 moderate：file-type×2、@nestjs/core；1 条 dev-only）；未删依赖、未关扫描。
- 敏感扫描 21 条经分诊为 BENIGN（历史示例/测试夹具），真实凭据 0。
- 遗留 G-01…G-17：G-01 0067（P0）、G-02 16 DEFINER（P0）、G-03 无 RLS（P1）、G-04 DELETE（P1）、G-05 USING(true)（P1）、G-07 文件安全 F5/F6 BLOCKED_AUTH、G-08 Ledger 未登记、G-09 Commerce A–M 未全链、G-10 浏览器覆盖不足、G-11 双后台 11 PARTIAL+2 NOT、G-12 W2/W3 缺口、G-13 Media 事件去重、G-14 审计字段与隐私、G-15 部署监控、G-16 依赖 moderate、G-17 测试资产债务。**G-06（Step-up 三处缺失）标注"已修复，保留历史"** —— 指代码两处缺陷已修，但 DEC-04/05 的架构性缺口仍 OPEN，两者不矛盾。

## 6. 文档不一致（必须在下一轮收口，当前不伪造）

1. **HEAD 字段过期**：`final-internal-completion` 多份报告写 `GIT_BASELINE=86b97501…`、`GIT_FINAL_HEAD=340f253b…`；真实最终 HEAD 为 `bc1244df…`（见 `03`）。下一轮报告须区分任务基线 HEAD 与最终交付 HEAD。
2. **W3 验收报告滞后**：`GCOS_FINAL_W3_ACCEPTANCE_REPORT.md` §1.1 称"W2 模板复制无一键 API（grep 0 命中）"，但当前源码 `website.controller.ts:376 POST templates/:templateId/duplicate`、`template.service.ts:254 duplicateTemplate`、`apps/web/.../templates/page.tsx:143` 接线、`template-compat-matrix.test.ts` 均已存在（最终提交 `340f253b` 实现）。报告是只读核验时的快照，后续实现未被报告反映。下一轮须更新 W3 报告并统一测试数口径（Web vitest 322→323）。
3. **账户关闭 L8 状态**：`GCOS_FINAL_ACCOUNT_LIFECYCLE_REPORT.md` 表仍标 L8 DEFECT / 决策冲突 B"verifyClosure 无条件通过"，但源码已实现 `assertClosurePrerequisites` 并有 HTTP 403 证据。须更新报告并保留历史版本，不删除原缺陷记录。
4. **备份报告口径**：`GCOS_FINAL_RELEASE_READINESS_REPORT.md` 写"67,443 文件 / 2,686,805,982 B"，最终备份实测为 **68,271 文件 / 2,688,416,624 B**（`bc1244df` 提交已含该证据，manifestHash `6be7f0ff`）。下一轮报告须统一到最终数字，保留历史快照。
5. **`REPORT_CONSISTENCY_STATUS: PASS` 的证据要求**：最终报告声称 PASS，但上述 1–4 项口径漂移客观存在。下一轮必须以"实际逐份比对 + 修正记录"重新取证，不能直接沿用 PASS 字样。

## 7. 安全判定（交接时点）

`SECURITY_STATUS: PASS_WITH_GAPS`；无未闭合的可伪造平台 GUC 漏洞，但存在需 ChatGPT 决策的 P0/P1 安全架构项（`05` 第 2/3 节 + DEC-01…DEC-05）。`COMMERCIAL_RELEASE=NOT_READY`。
