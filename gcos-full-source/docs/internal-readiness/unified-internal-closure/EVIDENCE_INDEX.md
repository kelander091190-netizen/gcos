# EVIDENCE INDEX & CROSS-CUTTING RISK — GCOS-UNIFIED-INTERNAL-CAPABILITY-CLOSURE-001

- 初版生成：2026-12-14 21:49；**最终一致性修订：2026-12-15**
- 历史阶段（已结束）：初版统一执行曾修正 ChatGPT 审查问题 1/2/3/6，当时问题 4/5（23 个 B? 行号级实证、六组逐项证据）尚未闭合。**该阶段已结束**。
- **当前状态（本文件最终口径）**：六组 EVIDENCE 已全部落盘、内容核验通过并已提交 GitHub；56 项已逐项完成最终分类（A=0/B=54/C=2，23 个 B? 全部消除）；8 项产品级 E2E 实测 8/8 SKIP、内部实现全判 B；PG 28P01 根因为凭据不匹配、具体原因未定；9 项 BLOCKED_AUTH 仍为未获授权阻断状态。以上均以 §5、§9、§10 为准。仍需 ChatGPT 独立审计，不自行宣布盘点通过。

## 1. 本阶段产出文件（含本轮修订）

| 文件 | 状态 |
|---|---|
| `UNIFIED_136_BASELINE.md` | 修订版：136/136 对账闭合（本轮实测脚本复核：矩阵 136、基线表格 136，缺失 0、多出 0）；状态分布 52/8/56/1/10/9 与官方口径一致；本轮补入 11 项（STORE-001~008、USAGE-001~003）；SUB-001~004 源码实证纠正；已完成项标 DONE |
| `PARTIAL_56_CLASSIFICATION.md` | **最终版：56 项逐项重判**（依据六组已提交 EVIDENCE，非仅改汇总数字）：**A=0 / B=54 / C=2 = 56**；23 个 B? 全部消除；ONB-004、STORE-007 原判 A 已修正为 B |
| `PARTIAL_56_RECONCILIATION.md` | 本轮新增：56 项唯一 ID 对账，找出缺的 2 项 |
| `IMPLEMENTED_NOT_VERIFIED_8_ACCEPTANCE.md` | 8 项全 ID 实证 + **qa-lead 实测回填（8/8 SKIP、0 项提升）** + **分类按判据重判：8 项内部实现全部 B**；真实计费/渠道单独记 C；PG 28P01 根因修正为「凭据不匹配，原因未定」 |
| `BLOCKED_ITEMS_REGISTER.md` | 19 项阻断登记：BLOCKED_EXTERNAL 10 项 + BLOCKED_AUTH 9 项。**9 项创始人授权仍为阻断状态（未获授权不得实施）**，与登记表一致；本索引不得写成"已批准" |
| `OPS-005_DISASTER_RECOVERY_TASK_CHARTER_DRAFT.md` | 本轮新增：唯一未实现项任务书草案 |
| `GITHUB_SNAPSHOT_INTEGRITY_REPORT.md` | 本轮新增：GitHub 快照补正核验（根级 11 文件补齐 + pyc 清理 + 远端 HEAD 389b378 一致）→ PASS |
| `BACKEND_EVIDENCE.md` | **已落盘 + 内容核验（team-lead 接管，11197 B）**：SUB-001~004/USAGE-001~003/TEN-007(GAP)/OPS-003/ORD-007/AUTH-002 等 23 项 B? 后端行号实证；SHA-256 见 §9 |
| `FRONTEND_EVIDENCE.md` | **已落盘 + 内容核验（41070 B）**：64 项覆盖，STORE-006/007 行号级实证闭合；SHA-256 `f56501a1…5dad41c1` |
| `DATABASE_EVIDENCE.md` | **已落盘 + 内容核验（47642 B）**：64 项覆盖，迁移四态区分、InMemory 未冒充 PG；SHA-256 `d33d1994…9106bd14` |
| `SECURITY_EVIDENCE.md` | **已落盘 + 内容核验（24452 B）**：15 主责 ID + 三哈希 MATCH；SHA-256 `20f8b5c2…129b3e1` |
| `QA_EVIDENCE.md` | **已落盘 + 内容核验（17327 B）**：8/8 SKIP、45/45 单元 PASS、PG 28P01 阻断；SHA-256 `35460311…c45a6e65c` |
| `ARCHITECTURE_EVIDENCE.md` | **已落盘 + 内容核验（40192 B）**：64 项覆盖，6 项 B?→B 收敛；SHA-256 `048ec805…fce4221f` |
| `EVIDENCE_INDEX.md` | 本文件 |

> 三级状态口径：**A=本地已生成 / B=内容核验通过 / C=已提交到 GitHub 目标分支**。上表 A、B 均成立；C（GitHub 提交）以 §10 提交记录为准，提交前一律不算 C。

## 2. 权威资料哈希（本阶段开始时记录）

| 文件 | SHA-256 |
|---|---|
| docs/internal-readiness/phase36-37/PHASE37_PRODUCT_ACCEPTANCE_REPORT.md | 92d1fd3a6e495c0f852ab1e6ed7b732db0a0e4dab0b1071470efe4bc0b06cf23 |
| docs/internal-readiness/phase36-37/PHASE37_PRODUCT_ACCEPTANCE_MATRIX.md | 8aa3cb6e01fcd6ac1fd28b412d4e5201ad4a9fc7346d6788e8049eacd8354ea0 |
| docs/internal-readiness/phase36-37/FINAL_DELIVERY/02_FINAL_DELIVERY_SUMMARY.md | 43d7dfb4646fbe34cffbb6f5dd3442f302ae33d9f96c66a66f08a86ae371e0f9 |
| docs/internal-readiness/phase36-37/FINAL_DELIVERY/01_GAP_CLOSURE_AND_BLOCKERS.md | 3dd5d4c1e421c9d9d207708c5950449aec0cd58f36532765b5329dba3ee0e5ff |
| docs/unified-completion-input/UNIFIED_COMPLETION_INPUT_MANIFEST.md | 9db98ea386b7106c5501f20469af7925743327fc56210f4e1363d2dd0aa3888a |

## 3. 冻结三哈希（已校验 MATCH）

| 文件 | 基线哈希 | 当前校验 |
|---|---|---|
| `apps/api/src/auth/session.guard.ts` | ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de | MATCH |
| `apps/api/src/platform/platform.guard.ts` | 1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81 | MATCH |
| `packages/contracts/src/payment-state-machine.ts` | b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9 | MATCH |

## 4. 本轮统一执行的真实动作（可追溯）

1. 脚本解析矩阵 136 行唯一 ID，六状态 = 52/8/50(+6 FIX=56)/7(-6=1)/10/9，与官方口径逐项对账闭合。
2. 找出初判漏收的 2 项：STORE-006 SEO 与搜索、STORE-007 品牌主题，已补入分类报告。
3. 实证 8 项 IMPLEMENTED_NOT_VERIFIED 的完整 ID（含初版漏的 USAGE-001/002/003）。
4. 源码实证推翻初判 SUB-001~004「SaaS 订阅未实现」误判：`apps/api/src/unified/subscription.{ts,service.ts,controller.ts,repository.ts,dto.ts}` 存在，8 态状态机 + 9 个 `/merchant/subscription/*` 路由（@Get current/entitlement/events，@Post createTrial/transitions/renewals/plan-change/plan-preview）。
5. 源码实证 USAGE-001~003：`apps/api/src/unified/usage-{metering,controller,repository,service}.ts` 存在。
6. 修正 47 项已完成项的「未分类」标记为 DONE（内部隔离环境已验证，非商业可用）。
7. 基线表格实测补入 11 个缺失 ID（STORE-001~008、USAGE-001~003），脚本复核矩阵 136 ↔ 基线表格 136，缺失 0、多出 0，状态分布 52/8/56/1/10/9。
8. PARTIAL_56_CLASSIFICATION 汇总表按逐项表重新点算，闭合到 56（此前汇总表仍写 54，为 ChatGPT 审查点）。
9. GitHub 交付快照补正：根级 11 文件（此前从未被 git 跟踪）已补提交、7 个误跟踪 pyc 已删除；commit 389b378，远端 ls-remote HEAD 与本地一致；Phase37 矩阵与 Phase20 追踪矩阵经 HTTP 200 + API 复核到位；冻结三哈希 MATCH。详见 GITHUB_SNAPSHOT_INTEGRITY_REPORT.md。

## 5. 状态收敛与仍然阻断项（如实标注，不冒充完成）

### 5.1 已闭合项（本轮实证）
| 项 | 状态 | 证据 |
|---|---|---|
| 56 项最终分类 | **已逐项闭合** | `PARTIAL_56_CLASSIFICATION.md` 依据六组 EVIDENCE **逐项**重判（非仅改汇总）：**A=0 / B=54 / C=2 = 56**。23 个 B? 全部消除。判据：缺 HTTP API/前端入口/DB 持久化落地者不得判 A；本项目默认持久化 memory（`unified-persistence-mode.ts:20`），无一具备 DB 落地，故 A=0 |
| 8 项产品级 E2E 实测 | **已执行并回报** | qa-lead：8/8 SKIP、0 项提升；45/45 单元 PASS；PG16 8/8 FAIL_ENV（28P01，凭据不匹配原因未定）。详见 QA_EVIDENCE.md |
| 8 项验收分类 | **已按判据重判** | 8 项内部实现全部判 **B**（FEE-007 缺独立 API；USAGE-002 缺前端入口；USAGE-001/003 缺 DB 落地；TEN-007 租户级 API 与前端均不存在=GAP）；真实计费/渠道单独记 **C**，不混合 |
| STORE-006/007 行号级实证 | **已闭合** | FRONTEND + ARCHITECTURE 均实证 sitemap.ts/robots.ts 全库 0 命中；两项最终均判 **B**（主题架构完整但缺产品级浏览器证据与 DB 落地，原判 A 已修正） |
| 六组 EVIDENCE 文件 | **A+B+C 全部成立** | 六份全部落盘、内容核验通过、**已提交 GitHub（远端 blob SHA 逐一 MATCH）**，见 §10 |

### 5.2 仍然阻断项（不得标 PASS）
| 项 | 阻断类型 | 准确原因 |
|---|---|---|
| 8 项产品级 E2E | 环境/授权 | PG16 集成 8/8 FAIL_ENV：测试 `unified-postgres.integration.test.ts` 实际读取 `UNIFIED_PG_RUNTIME`（:26）、`UNIFIED_PG_HOST`（:29）、`UNIFIED_PG_PORT`（:30，默认 55432）、admin 用 `UNIFIED_PG_ADMIN_USER`（:45）/`UNIFIED_PG_ADMIN_PASSWORD`（:46）、**app pool 密码取 `APP_DB_PASSWORD`（:57，用户固定 `gcos_app`）**。QA 命令**已提供 `APP_DB_PASSWORD`**，故 **28P01 根因记录为「凭据不匹配，具体原因尚未确定」**，不再断言环境变量未提供。未确定项：`APP_DB_PASSWORD` 值与容器内 `gcos_app` 角色实际密码是否一致、目标库 `gcos_phase8_e2e_pg16_rt_001` 内角色密码是否与容器初始化一致，均未经核实。未重置密码、未关闭认证、未绕 RLS、未接触生产库 |
| 隔离 PG16 容器 | 环境 | `gcos-mvp05-s2-pg16-test` healthy（127.0.0.1:55432）；`gcos-migverify-pg16`/`gcos-phase33-migverify-pg16` Exited(255)——测试目标为前者，容器本身可用，问题在凭据 |
| 真实资金/Provider/计费 | 外部/授权 | FEE-007、USAGE-002/003 真实计价、PAY-008、FEE-006 受 Provider 合同/Sandbox/corridor/资金授权阻断（逐项标注 C 成分） |
| 真实邮件/短信送达 | 外部 | AUTH-002/005、NOT-003 真实渠道未接（逐项标注 C 成分） |
| 9 项创始人授权 | 授权 | **仍为 BLOCKED_AUTH 阻断状态，未获授权不得实施**（CAT-006/007/008、CMS-001/002/003、GEO-002、PAY-013、STORE-003）；与 BLOCKED_ITEMS_REGISTER.md 一致 |
| MFA enforce / 默认 InMemory 切换 / Migration 注册账本 | 授权 | 均未授权，保持 shadow/memory/未注册；冻结三哈希未变 |

### 5.3 组间分类冲突裁决（team-lead 统一裁决）
| ID | 冲突 | 最终裁决 | 依据 |
|---|---|---|---|
| AUTH-002 邮箱验证 | DATABASE 标 B? vs SECURITY 标 A | **B**（内部）+ 真实邮件 **C** | 按"缺前端验证入口/DB 落地不得判 A"重判；端点+token+限流齐但验证前端入口未接、token 表无 FORCE RLS、默认 memory |
| AUTH-004 MFA | SECURITY 标 A 内核 vs ARCHITECTURE 标 A | **B**（内核）+ enforce **授权阻断** | `mfa-enforcement-mode.ts:31` 默认 shadow，商业 enforce 未授权；缺产品级 E2E 与 DB 落地 |
| STORE-006 SEO | FRONTEND/ARCHITECTURE 标 B vs 初判 B? | **B** | sitemap/robots 0 命中，内部可补路由 |
| STORE-007 品牌主题 | ARCHITECTURE 标 A vs FRONTEND 标 B | **B**（原判 A 修正） | 架构完整但缺产品级浏览器证据与 DB 落地，不满足 A 判据 |
| ORD-009 真实退款 | BACKEND 标 B(入口)/C(真实) vs 初判 B? | **B**(入口) + 真实资金 **C** | `refund-buyer.controller.ts:49/62/92` 入口真实，真实资金属 C |
| ONB-004 商品类别准入 | 原判 A | **B**（原判 A 修正） | `product_category_policy` 无 FORCE RLS，缺产品级验证 |
| 8 项验收（FEE-007 等） | 原各组标 A（内部） | **全部 B** | 缺 HTTP API / 前端入口 / DB 持久化落地，按判据不得判 A |

> 说明：本轮六组证据 A+B 已成立、8 项已实测、B? 全部收敛；但产品级 E2E 因环境阻断为 SKIP，不谎称 PRD 完成。提交 ChatGPT 独立审查前不进入实施。

## 6. 跨模块依赖与文件冲突风险

| 风险项 | 领域交叉 | 当前状态 |
|---|---|---|
| 订阅/用量/费用统一数据模型 | backend ↔ db ↔ frontend | subscription 8 态+9 路由 / usage 3 路由源码已实证；默认 InMemory，真实计费=授权阻断 |
| 财务审批/期间锁定/对账差异 | backend ↔ db ↔ frontend | financial-ledger 59 TS 实证；真实 Provider 对账=C；0006/0013/0014 冻结 |
| 通知队列/偏好/退订 | backend ↔ db ↔ frontend | outbox 默认 memory（`outbox-mode.ts:12-18`）；真实渠道=C |
| 团队邀请/角色分配 | frontend ↔ backend ↔ security | 0046 durable 表在、角色写 authority 默认内存；无独立 invite-accept=F-29 → B |
| 文件授权/数字交付 | frontend ↔ backend ↔ security | 复合 FK+FORCE RLS 已闭合（CAT-004）；ClamAV 真实 clamd 未接入=C |
| 运营看板/事故/SLA | frontend ↔ backend ↔ db | incident 领域+写门 13/13 ENFORCED 实证；ready 探针假阳性=B；产品级 E2E=SKIP |
| RLS 双 GUC 与跨租户负向 | db ↔ security ↔ qa | 0055 双 GUC 隔离验证；PG16 集成 28P01 环境阻断，跨租户端到端负向未重跑 |

## 7. 必须保持冻结的项目

- 冻结三文件（见 §3）；`payment.ts`/`webhook.ts`/`amount.ts`。
- 0006/0013/0014/finalize 签名、intent 白名单、退款语义、`fact.to` 唯一履约出口。
- 默认 InMemory 持久化不得切换为 PostgreSQL（需书面授权）。
- 0052/0053/0054/0055 迁移不得擅自注册权威账本。
- 真实 Provider / 真实资金 / 生产 DB / 生产部署 / 未授权 MFA enforce。

## 8. 阶段边界声明

- 本轮统一执行只读：未修改任何业务源码、Migration、DB、配置；仅修改/新增 `docs/internal-readiness/unified-internal-closure/` 下的报告文件。
- 未执行 Migration Up/Down，未连接生产，未操作真实 Provider 或资金。
- 未把 SKIP 计为 PASS；未把 Mock/Sandbox/内部模拟当作真实商业能力。
- `COMMERCIAL_RELEASE = NOT_READY` 不变。
- 修订版报告提交 ChatGPT 独立审查，审查前不进入代码实施。

## 9. 六组证据文件 SHA-256（team-lead 实测，最终版）

| 文件 | 字节 | SHA-256 |
|---|---:|---|
| BACKEND_EVIDENCE.md | 11197 | `057a427f1aea12ebd2e38128347eaca8b10954c42c7ab3b46db382850788f402` |
| FRONTEND_EVIDENCE.md | 41070 | `f56501a11a7f86fc72f7ebba686b59523b616d2be5dad41c1ccc27935be27d41` |
| DATABASE_EVIDENCE.md | 47642 | `d33d199480c081a5b545789fad67a6be1e35b5da147847a77c8357c09106bd14` |
| SECURITY_EVIDENCE.md | 24452 | `20f8b5c2031f0ad6a8889ee4ff176199b57a35317d2cbe00401efaf79129b3e1` |
| QA_EVIDENCE.md | 17327 | `3546031151f40863b66a5afb5cf5c11e281e23e25bb5931e56457f5c45a6e65c` |
| ARCHITECTURE_EVIDENCE.md | 40192 | `048ec805ec6bf206ce02a6428fec281ac526e45c405e018652bce1a4fce4221f` |
| QA_EVIDENCE_UNIT_DOMAIN.log | 6637 | `efccb3457109637f0c1b053eed5a470dc31075b1d4951e041d5153cd08a5e0ff` |
| QA_EVIDENCE_PG_INTEGRATION.log | 11611 | `8a6e818eacd6c7e2f37a24f18277bc89970ccda1d4d991f51d67e6ac65f5a63d` |

## 10. GitHub 提交记录（C 级状态 — 已成立）

- 仓库：`kelander091190-netizen/gcos`，分支：`delivery/full-source-20261214`（未建新分支/新 Phase，未开 PR，未合并 main）。
- **当前分支 HEAD：不在本文件写死**。以提交后实时读取 `git ls-remote` / GitHub API `GET /commits/{branch}` 的结果为准，并在交付回复中报告实际 SHA。以下均为**历史阶段提交**，不得误作当前 HEAD。

### 10.1 提交关系（按时间顺序，历史记录）
| 阶段 | commit SHA | 内容 |
|---|---|---|
| 快照基线 | `b272dc5f489bf62da536daed7f95f477ccdf23fd` | 根级文件补齐、pyc 清理、基线/分类初修；六组 EVIDENCE 提交前的分支 HEAD |
| **六组证据主提交** | `5a46a25e980b95a00febdfa6d0103aff70d88ecc` | 六组 EVIDENCE + 8 项验收回填 + 分类报告 + QA 日志首次提交（REST Git Data API） |
| 索引状态回填 | `50e5b9681e57d29cfab784eefe7e97fe7ac2d1d6` | EVIDENCE_INDEX §10 回填实际提交 SHA |
| **ChatGPT 第一轮审查修正** | `08bc63afa578521fb472d9734823daedfdc4c1ae` | 56 项逐项重判（A=0/B=54/C=2）、8 项改判 B、PG 根因修正、INDEX 状态清理 |
| 本轮文档一致性修正 | 提交后读取 | 仅修订 PARTIAL_56_CLASSIFICATION.md 第 6 行阶段说明与 EVIDENCE_INDEX.md 过期表述/提交关系；SHA 提交后实测报告 |

> 说明：git 传输层持续不可用（本地代理 502 / 直连超时），上述提交均经 GitHub REST Git Data API 完成并由 `list_commits` + blob SHA 双重核验。本地 git 仓库另有 `e4f162a`/`8cc1a0a` 等未推送的等价内容 commit，**不作为交付依据**。

### 10.2 六组证据 C 级判定（与历史主提交对应）
- 提交清单：`BACKEND_EVIDENCE.md`、`FRONTEND_EVIDENCE.md`、`DATABASE_EVIDENCE.md`、`SECURITY_EVIDENCE.md`、`QA_EVIDENCE.md`、`ARCHITECTURE_EVIDENCE.md`（均在 `gcos-full-source/docs/internal-readiness/unified-internal-closure/`）。
- QA 原始日志：`evidence/QA_EVIDENCE_UNIT_DOMAIN.log`、`evidence/QA_EVIDENCE_PG_INTEGRATION.log`（原被 `.gitignore:24 *.log` 排除，经 API 强制写入远端，SHA-256 见 §9）。
- 六组证据远端 blob SHA（在主提交 `5a46a25` 处 API 实测 vs 本地 git blob，全部 MATCH）：BACKEND `ddafcbd8e043`、FRONTEND `b02ae422d478`、DATABASE `0de650f013d9`、SECURITY `7548f0018551`、QA `b55845cf50c7`、ARCHITECTURE `dc3538ce66f2`。
- C 级判定：六份证据 A=本地生成 ✓、B=内容核验 ✓、C=已提交到 GitHub 目标分支 ✓（`5a46a25` 已入库且 blob SHA 一致；该 SHA 为历史主提交，非当前 HEAD）。

### 10.3 当前最终口径（与 §5 一致）
- 56 项分类：A=0 / B=54 / C=2；8 项验收：全部 B、E2E 8/8 SKIP、PG 集成 FAIL_ENV（凭据不匹配，原因未定）；9 项 BLOCKED_AUTH 仍为未获授权阻断；`COMMERCIAL_RELEASE = NOT_READY`。
- 仍需 ChatGPT 最终独立审计，不自行宣布盘点通过。
