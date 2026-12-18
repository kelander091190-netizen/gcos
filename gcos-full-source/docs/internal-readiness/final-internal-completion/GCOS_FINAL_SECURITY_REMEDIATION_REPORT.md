# GCOS_FINAL_SECURITY_REMEDIATION_REPORT — 安全整改与遗留

- 起点 HEAD `86b9750189a289ece6a569eb26e77f22946ae837`；所有结论基于最终磁盘代码与隔离 PG16 实测，历史失败日志保留。

## 1. 本轮已修复的明确缺陷
| # | 缺陷 | 修复 | 证据 |
|---|---|---|---|
| 1 | Media distribution retry：`retryable: definite ? false : true`（数组恒 truthy → 永不重试） | `retryable: !isDefinite`；新增 14 项回归测试 | `MEDIA_FAULT_INJECTION_AND_RETRY_REPORT.md`，vitest 364 passed（media） |
| 2 | Media worker 用共享 `DATABASE_POOL` | 改 `PLATFORM_DATABASE_POOL`，fail-closed | `MIGRATION_0066_REPORT.md` §5；真 PG16 故障注入 3/3 |
| 3 | reporting 平台 dashboard 走平台池会 42501（函数未授权） | 按函数授权分流：token 自认证 dashboard 回共享池，聚合函数走平台池 | `INFRASTRUCTURE_FINAL_REVERIFICATION.md`；tsc 0 / vitest 1827 |
| 4 | Media `formatMinorMoney()` 固定 /100 + 写死 locale | 委托 `presentMoney`，USD/JPY/KWD 正确，非法 fail-closed | NEW_GAP-005 单测，Web 323 passed |
| 5 | 订单页缺失状态默认 `PAID` | 改 `UNKNOWN` + slate 中性展示；dashboard 页同步 | `tsc` 0、vitest 21/322/323 |
| 6 | KYB 审核决策用 `privilege_elevation`（要求 `platform:role:manage`）与路由 `platform:merchant:suspend` 语义不符 | 新增 `merchant_review_decision` operation + 独立 policy；前端补 challenge + `x-step-up-token` | `STEP_UP_SOURCE_VERIFICATION.md`、web 322 passed |
| 7 | provider 端点缺权限声明，Guard 先 fail-closed 导致 Ticket 门不可达 | 补 `@RequireMerchantPermission(SETTINGS_MANAGE)` | `STEP_UP_DEFECT_FIX_REPORT.md`，HTTP 3/3 |
| 8 | `GCOS_STEP_UP_TTL_MS` env 不生效（TTL 恒 5min，无法验过期） | `resolveStepUpTtlMs(env, injected?)`，env 正整数生效；HTTP 1ms 实测 `MFA_STEP_UP_EXPIRED` | 同上 + `step-up-ttl.test.ts` 7 例 |
| 9 | 账户关闭 `verifyClosure` 名实不符（不查订单/争议/未结款） | 见下方状态 | 由 `GCOS_FINAL_ACCOUNT_LIFECYCLE_REPORT.md` 发现，派单修复中；若未完成则在最终报告标 DEFECT OPEN |

## 2. D-001 平台数据库信任边界（核心）
- 0066：独立登录角色 `gcos_platform_app`、角色判据 RLS（37 条 GUC 分支改写，残留 0）、11 个平台函数 EXECUTE 回收、`ops_audit_entry` append-only、48 表最小授权、DELETE 31→19。
- 隔离 PG16 `next_0066_db_verify.sh` **PASS=108 / FAIL=0**；最终 HEAD 重跑审计脚本仍是 0 GUC 平台策略 / 39 角色判据 / `gcos_app` 可执行 DEFINER 103→92。
- 平台池 fail-closed：缺 `PLATFORM_DATABASE_URL` 直接拒绝启动；无共享池回退。真实 HTTP 平台登录/Outbox/Media 200，商户/伪造 GUC 401。
- **安全判定 PASS_WITH_GAPS**：核心 GUC 伪造路径已闭合；仍 OPEN：14 个 token 自认证平台函数（0067 决策）、16 个 migadmin-owned DEFINER、35 张无 RLS 表（其中租户表需逐表策略）、19 张可 DELETE 表、2 条历史 `USING(true)` 读策略、`gcos_reconciliation_case_list_v2` 残余。

## 3. Step-up HTTP Ticket
- 真实 HTTP 三操作：**PASS 22 / FAIL 0 / BLOCKED 6**，未登录 401、无 Ticket `MFA_STEP_UP_REQUIRED`、错误 operation/scope `MFA_STEP_UP_CONTEXT_MISMATCH`、重放 `MFA_STEP_UP_REPLAY`、合法 Ticket 到达 Controller；DB `auth_security_event` MFA_VERIFY_SUCCESS 46 / FAILED 1。
- 两项代码缺陷已修并聚焦重跑 3/3（见上）。
- 仍为 ChatGPT 决策（`GCOS_FINAL_ARCHITECTURE_DECISIONS.md` DEC-04/05）：Ticket 不绑定 body 关键参数（改参数后仍可消费）、Ticket 签发/消费无 DB 审计、进程内 Map 非原子且跨实例不共享、服务不可用无运行时开关。

## 4. 依赖与密钥
- 本轮 lockfile `21fe3d13…`，audit 稳定在 critical 0 / high 0 / moderate 4 / low 0；3 条 prod 可达 moderate（file-type×2、@nestjs/core），1 条 dev-only；无删依赖/关扫描。
- 敏感扫描 21 条经分诊为 BENIGN（历史示例/测试夹具），真实凭据 0；不写死密钥。

## 5. 未修复 P0/P1（需决策或外部条件）
见 `GCOS_FINAL_REMAINING_GAPS.md` 与 `GCOS_FINAL_ARCHITECTURE_DECISIONS.md`；账户关闭删除范围、0067/0068、多实例 Ticket 存储、真实外部服务均不得擅自实施。

**SECURITY_STATUS: PASS_WITH_GAPS**（无未闭合的可伪造平台 GUC 漏洞，但存在需 ChatGPT 决策的 P0/P1 安全架构项）。
