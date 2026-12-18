> **版本口径（GCOS-PHASE-EVIDENCE-CLOSURE-AND-FINAL-VERIFICATION-001）**：本阶段起始 HEAD = `86b9750189a289ece6a569eb26e77f22946ae837`；本阶段测试 HEAD 与最终 HEAD 见 `FINAL_IMPLEMENTATION_REPORT.md` / `VERSION_CORRESPONDENCE_REPORT.md` 的终态栏。下文出现的 `cc74e17b`/`b162f789`/`98a4e708`/`cb31952` 均为**历史基线或历史证据**，不代表本阶段最终 HEAD；历史记录保留不删。

# GCOS_PRD_REAL_COMPLETION_REPORT — PRD 136 项独立核验结论

- 任务书：`GCOS-NEXT-PLATFORM-COMPLETION-AND-COMMERCIAL-CLOSURE-001` §2.2 / §17.4
- 核验执行：security-lead（READ_ONLY，逐条人工复核，非照抄旧矩阵）
- 结构化证据（本目录）：`PRD_136_REAL_COMPLETION_MATRIX.csv`、`FRONTEND_BACKEND_API_ALIGNMENT.csv`、`UNRESOLVED_REQUIREMENTS_REGISTER.csv`、`FULL_PLATFORM_BASELINE_AUDIT.md`

## 1. 136 项状态（真实核验后）
| 状态 | 旧矩阵 | 本轮独立核验 | 变化 |
|---|---:|---:|---|
| DONE | 51 | **57** | +6（上一轮 5 项人工复核升级：TEN-005、STORE-002、ORD-004、PAY-007、ADM-007；**本轮最终代码再升 ONB-002、SUP-001**） |
| PARTIAL | 66 | **60** | −6 |
| NOT_IMPLEMENTED | 2 | **2** | 不变 |
| BLOCKED_EXTERNAL | 8 | **8** | 不变 |
| BLOCKED_AUTH | 9 | **9** | 不变 |
| 合计 | 136 | **136** | — |

CSV 共 **143 行** = 136 base + **7 个 NEW_GAP**（统计仅取 136 base）；未决登记 **83 行**。本轮最终 HEAD `b162f789c9c59a6c0962287c8935187f163ddcca` 上完成版本对应与安全脚本重跑，详见 `VERSION_CORRESPONDENCE_REPORT.md`。

## 2. 新发现的缺口（NEW_GAP，不计入 136 统计）
| 编号 | 内容 | 现状 |
|---|---|---|
| NEW_GAP-001 | 租户 GUC 可伪造 | 0066 后平台分支已改为角色判据（`gcos_app` 伪造平台 GUC 读平台表 0 行）；普通租户 GUC 分支仍属应用层隔离范畴 |
| NEW_GAP-002 | 16 个 `migadmin` 属主 SECURITY DEFINER 函数 | 未迁 owner；db-lead 建议并入 0068 单独授权，待 ChatGPT 决策 |
| NEW_GAP-003 | `ops_sla_rule`(7) / `media_channel_provider`(3) 两条早于 0066 的 `USING(true)` SELECT 策略 | 非 GUC 漏洞但可任意角色读目录表；是否收紧需决策 |
| NEW_GAP-004 | `gcos_reconciliation_case_list_v2` 仍可由 `gcos_app` 执行且函数体读 GUC | 0067 候选之一 |
| NEW_GAP-005 | Media 仪表盘 `formatMinorMoney()` 固定 `/100` + 写死 `zh-CN` | **本轮修复 → DONE**：`apps/web/src/lib/media-format.ts:1-19` 委托 `formatMoney → presentMoney`（ISO-4217 指数 USD=2/JPY=0/KWD=3），USD/JPY/KWD 展示测试通过 |
| NEW_GAP-006 | Media 分发 retry 分类 bug + UNKNOWN_RESULT/fencing/DRAFT HTTP | **本轮修复+验证 → DONE**：retry `!isDefinite`；真 PG16 3/3 PASS；DRAFT HTTP D1–D5 PASS；历史 NOT_RUN 记录保留在 `MEDIA_FAULT_INJECTION_AND_RETRY_REPORT.md` |
| NEW_GAP-007 | Outbox v3 并发 / HTTP 权限矩阵 / replay 审计链路 | **本轮验证 → DONE**：真 PG16 28 PASS/0 FAIL；HTTP 401/201/200/201 + 审计 `PLATFORM|真实 actor_id|request_id|REPLAY`；历史口径更正保留在 `REPLAY_V3_PRIVILEGE_SEMANTICS.md` |

### 2.1 最终 HEAD `b162f789` 上的状态重核（逐项，保留历史失败记录）

| ID | 上轮状态 | 本轮状态 | 依据 / 不变原因 |
| --- | --- | --- | --- |
| ONB-002 平台审核工作流 | PARTIAL | **DONE** | 本轮修复：新增 `/platform/(console)/merchant-reviews` 真页面 + `POST /platform/merchant-reviews/:tenantId/decide`（reasonCode + step-up + CSRF）+ 0026 状态机 + append-only 审计；web vitest 21 files/320 passed（`GCOS_MERCHANT_PLATFORM_ADMIN_REPORT.md §8`） |
| SUP-001 支持工单 | PARTIAL | **DONE** | 本轮修复：商户工单由只读补为建单/详情/回复/重开真实写操作（本店 RLS + CSRF + 审计），同批验证通过 |
| ADM-006 功能开关与紧急关闭 | DONE | **DONE（不变）** | 本轮修复 Feature Flags 接错端点（真实 CRUD/事件/评估 + step-up），本就 DONE，保持；历史 PARTIAL 记录不删 |
| ORD-007 验收与自动完成 | PARTIAL | **PARTIAL（不变）** | 本轮修复订单列表 fail-open（缺失状态不再显示绿色“已支付”，改为“状态未知（服务端未返回）”），但**自动验收完成定时器/规则仍未在源码发现**，故不升 DONE |
| AN-001/002/003 业务与经营报表 | PARTIAL | **PARTIAL（不变）** | 本轮修复 `reporting.service.ts` dashboard 回归（保留共享池；仅 `gcos_platform_report_aggregates` 走平台池），但 14 个 token 自认证平台函数仍 gcos_app-only、待 0067 授权决策，无新分析能力，故不升 DONE |
| NEW_GAP-005 | PARTIAL | **DONE** | 见 §2 表；历史 `/100` 命中记录保留在本报告 §4 与本目录 `FULL_PLATFORM_BASELINE_AUDIT.md` |
| NEW_GAP-001~004 | PARTIAL | **PARTIAL（不变）** | 租户 GUC、16 个 migadmin-owned 函数、2 条 read-all 策略、`gcos_reconciliation_case_list_v2` 残余：最终 HEAD 审计脚本重跑仍存在（见 `VERSION_CORRESPONDENCE_REPORT.md §4`），无源码修复 |

## 3. 基线与口径差异（如实记录，不假称一致）
1. **Git HEAD**：任务书给出已知基线 `cc74e17ba7e124c0246b70b03af86b04ba038a4f`；本执行阶段在核验开始前已推送 `409d1570`（retry bug 修复 + worker 平台池）与 `c03f803a`（reporting 回归修复 + 测试/脚本）。security-lead 核验时实测远端 `delivery/full-source-20261214` = **`c03f803ad8457ad3014c4438e1c6a086a95a3371`**，`main` = `aeeb3afde795c2aa420bf9b8df99c031f2bffa6c`（未变）。按任务书 §2.1 规则，**以最新 HEAD 为实施与核验基线**。
2. **路由口径**：任务书“77 条路由清单”实际是历史构建快照 `apps/web/.next.bak.1796645246/app-path-routes-manifest.json`；较新 `.next-87-media-real` manifest 有 119 键（含 route handler / _not-found）；当前源码 `apps/web/src/app/**/page.tsx` 实测 **116** 个（任务书口径 115）。三者维度不同，不可直接相减当缺口。
3. **Controller 口径**：57 个 Controller 文件 / 405 个方法装饰器（Post 197 / Get 182 / Patch 20 / Delete 5 / Put 1）；前端 `API_PATHS` 声明 291 端点、正式页面实际调用 145。对齐 CSV 423 行：OK_STATIC 275、BACKEND_UNUSED_BY_WEB 130、FRONTEND_ONLY 16、ERROR_CODE_REVIEW 2。静态“后端未被 Web 使用”**不是**缺陷结论。

## 4. 特别核对（静态实证，不冒充运行时 PASS）
- `API_UPSTREAM`（`next.config.mjs:2,8`）、`/api/v1`（`api-client.ts:32`）、`credentials:'include'` + `cache:'no-store'`（`api-client.ts:74-75`）、request_id 合同与 UI 展示（`api-client.ts:13-27`、`response.ts:77-89`、`CheckoutForm.tsx:358`）已实证；
- 主交易页无客户端权威金额换算（`lib/utils.ts:16-19` + `phaseE-currency-and-trust.test.ts:38`），但当次核验漏检 Media 仪表盘固定 `/100`（NEW_GAP-005，已更正）；
- 无客户端决定租户/买家信任状态（`order/[orderNo]/page.tsx:93-120`）；正式页无 mock-data import；空操作按钮 grep 0；
- 支付/服务订单明确 MOCK_ONLY / NOT_IMPLEMENTED；所有静态结论未标运行时 PASS。

## 5. 结论
PRD 136 项在最终 HEAD `b162f789` 上的真实完成度为 **DONE 57（42.0%）/ PARTIAL 60（44.1%）/ NOT_IMPLEMENTED 2 / BLOCKED_EXTERNAL 8 / BLOCKED_AUTH 9**；较上一轮（55/62）因本轮已验证的后台 Top-3 修复中 ONB-002、SUP-001 两项升 DONE，**历史失败/旧状态记录全部保留在 CSV `reason` 列并标注「本轮修复」**。另有 7 个 NEW_GAP（其中 NEW_GAP-005/006/007 本轮闭合为 DONE，001~004 仍 PARTIAL）。**内部工程部分完成 ≠ 商业闭环完成 ≠ 商业发布 READY**；最终版本对应关系见 `VERSION_CORRESPONDENCE_REPORT.md`。
