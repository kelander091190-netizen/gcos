# PHASE_E_REMAINING_FINDINGS_CLOSURE — 阶段 E 遗留闭合表（本工作包 §7）

- TASK: `GCOS-AFTERSALES-OPERATIONS-AND-TENANT-SECURITY-CLOSURE-001` · 阶段 E 遗留闭合表（task #78 结项后追加的独立文档任务）
- 作者: security-lead
- 日期: 2026-12-16
- 范围: internal engineering evidence；`COMMERCIAL_RELEASE: NOT_READY`
- 编号说明: 本表 E1–E5 的条目含义**以 team-lead 本次任务书的 §7 映射为准**（E1 依赖安全 / E2 上传文件安全 / E3 假数据 / E4 OBS-1 / E5 契约信封 SKIP XHR-4），与 `docs/internal-readiness/core-commerce-transaction/04_SECURITY_E_LEGACY_MAP.md` 中历史 E1–E9 编号不同，勿混用。
- 状态口径: CLOSED / CLOSED_ENGINEERING / PARTIAL / PENDING / BLOCKED_AUTH / BLOCKED_EXTERNAL；SKIP / BLOCKED 一律不计 PASS；qa-lead 最终新测试结果现在标 **PENDING**，待 team-lead 汇总回填，本文件不提前声称通过。

---

## 总览矩阵

| 项 | 主题 | 状态 | 一句话结论 |
|---|---|---|---|
| E1 | 依赖安全 | PARTIAL（+ 升级 BLOCKED 决策） | 705 deps 实跑 3/18/30/6、56 advisories，较上轮 4/20/7/60 下降来自 override；major 升级需授权 Decision Request |
| E2 | 上传/文件安全 | PARTIAL（+ BLOCKED_EXTERNAL） | 预签名 intent 防护齐备；缺 file-type 魔数校验需授权改源码；MinIO/ClamAV BLOCKED_EXTERNAL |
| E3 | 静态假数据 | CLOSED_ENGINEERING | frontend #79 已完成清理：`app/**` 中 `from "@/lib/mock-data"` = 0；五处消费已移除，不能接 API 的显示 NOT_IMPLEMENTED/空态；浏览器最终 E2E 仍由 qa-lead 独立验收，未通过前不宣称产品级 PASS |
| E4 | OBS-1 重复支付语义 | CLOSED_ENGINEERING | NONE=尝试/仅审计，权威副作用由 markPaidOnce；投影收敛不改 append-only |
| E5 | 契约/信封/SKIP/XHR-4 | PARTIAL（+ XHR-4 SKIP） | 错误信封/details/422 契约已核；214/215 SKIP 口径已复核；XHR-4 无第二 Web origin 保持 SKIP |
| E6 | —（无权威定义） | PENDING | 既有文档未找到 E6 定义，按"不得虚构"不赋义，待 team-lead 定义 |
| E7 | —（无权威定义） | PENDING | 同上 |

---

## E1 依赖安全 — 状态 PARTIAL（major 升级 Decision Request）

- 本轮实测（不复制旧数字）: `pnpm audit --json`（工作区根，pnpm@10.28.2，705 deps，exit 1）→ `metadata.vulnerabilities`: **critical=3 / high=18 / moderate=30 / low=6 / info=0**；`advisories` 对象 **56** 条（critical3/high18/mod29/low6，moderate 1 条口径差如实并列）。
- 对比上一轮: critical 4→3、high 20→18、low 7→6、advisories 60→56、moderate 30 不变；总依赖 705 不变。
- 下降来源: Task #72 根 `package.json` `pnpm.overrides` — `cross-spawn@7.0.6 → 7.1.2`、`minimatch@11.0.9 → 11.0.13`（`pnpm-lock.yaml` 同步；3.1.5/9.0.9 未受影响）；cross-spawn advisory 归零。
- 剩余: critical = tinypool / vitest（dev/test 工具链）；high = body-parser / glob / js-yaml / lodash / multer / picomatch / postcss / tmp / vite 等。major 升级（vitest/vite/@nestjs/cli、body-parser/multer）**需单独授权 + 全量回归**，Decision Request 已在 Task #72 回报，本工作包不执行。
- 证据: `docs/internal-readiness/aftersales-operations-tenant-security/evidence/AFTERSALES_pnpm_audit.json`（SHA `197c45ad…fd65`，317616B）；`docs/internal-readiness/core-commerce-transaction/evidence/{ev_core_audit_after.json,ev_core_security_implementation.txt}`；`DEPENDENCY_SECURITY_REVIEW.md`（本目录）。
- 未证明: 未做渗透测试；未尝试生产依赖运行时漏洞利用；不因数字下降声称安全通过。qa-lead 最终新测试: **PENDING**。

## E2 上传/文件安全 — 状态 PARTIAL（MinIO/ClamAV = BLOCKED_EXTERNAL）

- 现状: 预签名 intent 模式（全仓无 multer）— 50MiB 上限（`file.dto.ts:23/:40`）、MIME 声明白名单（`:11-19/:33-37`）、文件名净化与服务端生成对象键（`file.service.ts:97-103`）、TTL 15min（`:26`）、下载需 `status='available' AND scan_status='clean' AND 归属 AND 商品关联`（`:339-353`），附件门禁 `assertAttachable`（`:403-415`），扫描异常一律 fail-closed（`scan-core/src/clamd.ts:11-56`）。
- 缺口: **无 file-type 魔数校验**（grep 0），只信声明 contentType + ClamAV；需授权改源码（本工作包只读）。改进建议见 `FILE_SECURITY_REVIEW.md` §5，交 backend-lead/team-lead 决策。
- BLOCKED_EXTERNAL: 真实 MinIO/S3 与 ClamAV 在本环境不可用；`clamav-timeout.test.ts` 用模拟 socket 验证 fail-closed；C2 80 条相关测试保持 SKIP；**未伪造 `scan_status='clean'`**；MinIO 下载字节传输在 round-2 最终日志中声明不可用，不计 PASS。
- 证据: `apps/api/src/files/*`、`packages/scan-core/src/{clamd.ts,scan.processor.ts}`、`FILE_SECURITY_REVIEW.md`（本目录）。
- qa-lead 最终新测试: **PENDING**。

## E3 静态假数据 — 状态 CLOSED_ENGINEERING（frontend #79 已完成工程清理）

- 证据（team-lead 确认 + 本组只读复核）: `THREE_END_UI_API_MAP.md` §7（`:81-96`）逐项回应。`apps/web/src/app/**` 中 `from "@/lib/mock-data"` grep = **0**（本组实测复核）。
- 已移除的五处消费: `dashboard/orders/page.tsx`（orders/statusLabel/statusTone → 本地类型+状态映射，DEMO_MODE 空态不请求真实订单接口）、`dashboard/page.tsx`（merchantStats/orders + 静态 TrendChart 删除，演示态显示 `—`「未连接报表」）、`dashboard/products/page.tsx`（products 移除，演示态不展示示例商品）、`dashboard/fulfillment/page.tsx`（serviceStates + `i===2` 假阶段移除 → `NOT_IMPLEMENTED` + `BLOCKED_MIGRATION_0043`）、`platform/(console)/merchants/page.tsx`（platformMerchants 移除，演示态空态）。
- 其余页面无需改代码: `dashboard/{files,tickets}.tsx` 与 `platform/(console)/{audit,identity/cases,notifications,orders,products,risk,stores,users,ledger,reports,roles,tickets}.tsx` 经 `SimpleTablePageView` `realMode = !DEMO_MODE && Boolean(REAL_ENDPOINTS[title])`，真实态表格行来自服务端，静态行仅 DEMO_MODE 使用（`THREE_END_UI_API_MAP.md:90-92`）；`dashboard/disputes/page.tsx` 重写为 `useApiList(API_PATHS.ops.merchant_ops_disputes_get)`，不再消费静态 cfg（`:102`）。
- `financePage`（`admin-pages.ts:122`）与 `merchantTransactionsPage`（`console-pages.ts:91`）: `app/**` 中 0 消费，且已标 `UNUSED_STATIC_EXAMPLE`、无金额。
- W3: `(buyer)/w/[slug]/*` 与 `components/w3/*` 的 `lib/w3/demo.ts` DEMO_* 保留，仅在 `source:'demo'` + DEMO 横幅下出现，不接真实交易（`:94`）。
- 仍明确 NOT_IMPLEMENTED（真实端点缺失/权限）: 商户退款审核/决策、商户/买家 SLA 超时字段（`:104-108`）—— 前端如实标注，不伪造成功。
- 状态边界: **CLOSED_ENGINEERING** 仅指工程层假数据清理完成；**浏览器最终 E2E 由 qa-lead 独立验收，未通过前不宣称产品级 PASS**。本组未改 apps/web，仅复核证据。
- 证据: `THREE_END_UI_API_MAP.md` §7（同目录，含 §7.1/§7.2）、`SECURITY_TEST_REPORT.md` §2（本目录，历史清单）、`apps/web/src/lib/{mock-data.ts,console-pages.ts,admin-pages.ts,w3/demo.ts}`。

## E4 OBS-1 重复支付语义 — 状态 CLOSED_ENGINEERING

- 语义: `side_effect_status='NONE'`（`payment-intake/types.ts:120`）= 操作尝试/仅审计，权威副作用未发生或条件不满足未尝试（建初始记录 `payment-intake.service.ts:280-293`；`applySettlementIfAuthorized:298-321` 非 APPLIED/CANDIDATE/succeeded 保持 NONE 并返回 NOT_ATTEMPTED；`applySettlementFromAudit:323-350` 重复投递按审计重放）。
- 权威副作用: `FULFILLED/ALREADY_FULFILLED/REJECTED` 由 `markPaidOnce` 结果映射（`settlement.markPaidOnce` 提供幂等）。
- 收敛方案: 只能做**投影视图**（按 payment_intent 聚合最新权威状态），**不得删除/改写 append-only `payment_operation` 审计行**；去重维度 `external_event_id + l1_key + expected_generation`。本工作包只读，未改 schema/源码。
- 关闭理由: 语义已实证并给出不破坏审计的收敛边界；具体投影实现属后续工程项（如需实施另授权）。
- 证据: `apps/api/src/payment-intake/{types.ts,payment-intake.service.ts,postgres-payment-intake.store.ts}`、`infrastructure/db/0023_payment_event_intake.sql:135-144/401`、`SECURITY_TEST_REPORT.md` §4（本目录）。

## E5 契约/信封/SKIP/XHR-4 — 状态 PARTIAL（XHR-4 SKIP）

- 错误信封: `AllExceptionsFilter` 字段级 `details` 白名单正则（≤20 条、不回显 value/DB/stack/header、保留原 error.code）— `evidence/ev_core_filter_test.log` 3/3 PASS；`api-client.ts:123-140` 兼容服务端 `{error:{...}}` 无 ok:false 形状，保留语义码；`quote-error.ts:73-129` `approved_currency` 白名单失败 → HTTP 422 `POLICY_NOT_ALLOWED` 通用文案（不回显币种/白名单）；`api-error.ts` 含已冻结共享码；`ORDER_PAYMENT_PATH_CONFLICT` 409（`order.service.ts:629`）。
- SKIP 口径: 默认门控 214 skipped（C0 2 永久 NOT_APPLICABLE + C2 80 MinIO/ClamAV 环境 + 门控开启组 132）— SKIP 不计 PASS；当前独立目录 `final_api_default.log` 实跑 1286 passed/215 skipped/0 failed（不同时点快照，最终以 qa-lead 统一回归为准）。
- XHR/rewrite: `evidence/ev_core_xhr_verify.json` 8 PASS/0 FAIL/exit 0；**XHR-4（运行时改 upstream）因无第二 Web origin 保持 SKIP，标 NOT a PASS，不计通过**；浏览器侧 URL 不能证明 rewrite 上游主机，严格证明需服务端 marker 端点。同源 rewrite 已由 round-2 最终日志 X01-X04 佐证（host=3104→API 3103、含 3103 不含默认 3102）。
- 浏览器 E2E 最终口径: `docs/internal-readiness/core-commerce-transaction/evidence/ev_browser_e2e_round2_final.log`（EXEC_UTC 2026-12-15T16:59:46.353Z，SUMMARY pass=36 fail=0，随主提交 064c17b1… + SHA256SUMS 58/58）；11/5 与两份 429 日志为中间态/限流实况。
- 未闭合: XHR-4 环境（SKIP）、其他浏览器引擎（BLOCKED_EXTERNAL）、真实 Provider/Webhook signing 未启用；qa-lead 最终新测试 **PENDING**。

## E6 / E7 — 状态 PENDING（无权威定义，不虚构）

- 在既有权威文档（`docs/internal-readiness/core-commerce-transaction/*.md`、`docs/internal-readiness/aftersales-operations-tenant-security/*.md`）中未找到本工作包 §7 对 E6/E7 的明确定义；检索仅命中 E1 及相关编号引用。
- 按 team-lead "E6/E7 仅在既有文档有定义时引用，不得虚构" 的约束，本文件**不赋义、不编造闭合结论**，状态记 PENDING，待 team-lead 给出定义后补写。
- 证据: 上述文档目录检索（无 E6/E7 条目）。

---

## 附：始终不计 PASS 的项

- SKIP: XHR-4（无第二 Web origin）；C2 80 条 MinIO/ClamAV 环境测试。
- BLOCKED_EXTERNAL: 真实 MinIO/S3、真实 ClamAV、其他浏览器引擎、MinIO 下载字节传输。
- BLOCKED_AUTH: MFA enforce（当前 shadow 未授权）、平台管理员账号、真实 Provider/Webhook signing。
- PENDING: qa-lead 最终新测试结论（待 team-lead 汇总回填）；E6/E7 定义。E3 前端工程清理已 CLOSED_ENGINEERING，但其产品级 PASS 仍待 qa-lead 浏览器最终 E2E 独立验收。

## 本表不证明什么

不证明 qa-lead 最终测试通过（未回填）；E3 仅证明工程层假数据清理完成（`THREE_END_UI_API_MAP.md` §7 + mock-data grep=0），**不证明产品级 PASS**（browser 最终 E2E 由 qa-lead 独立验收，未通过前不宣称）；不证明 file-type 已实现或 MinIO/ClamAV 可用；不证明渗透测试通过（未做）；不证明 E6/E7 范围（无定义）。所有 SKIP/BLOCKED 均不计 PASS；`COMMERCIAL_RELEASE: NOT_READY` 不变。
