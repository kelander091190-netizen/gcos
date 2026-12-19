# 21 · Phase29 独立审查遗留补正总报告

生成：2026-12-12T02:38+08:00 · 任务：GCOS-PHASE29-INDEPENDENT-AUDIT-FINAL-CORRECTION-003

## 五个必答问题（逐项明确回答）
1. **FR-001 客户端和服务端契约是否完全一致？— 是（CLOSED）**
   - 客户端 `api.ts::saveDraft()` 的 `baseUpdatedAt` 已改为**必填**参数、`requireVersion` 参数已移除；两处前端调用方（编辑器保存、duplicatePage）均传服务端基线，无省略。
   - 服务端 `UpdateDraftDto.baseUpdatedAt` 已改 OpenAPI `required: true`、移除 `@IsOptional()`、加 `@MinLength(1)`；service 层保留无条件校验（不依赖 DTO）。
   - DTO 契约测试 3/3、真实 DB FR-001 测试全 PASS。
2. **FR-002 是否真正通过非 UTC 服务 Pool 验证？— 是（CLOSED）**
   - 旧测试缺陷（在独立 `app.connect()` 上 SET、service 仍用 UTC Pool）已修正：新建带 `options=-c timezone=Asia/Shanghai` 的**专用 Pool** 实例化 `WebsiteService`。
   - `FR-002-POOL` 专项在**服务实际连接**上验证：`SHOW TIME ZONE` = Asia/Shanghai、`getPage()` 返回 6 位微秒 UTC token、连续两次保存成功、旧 token 409、UTC 与上海 Pool 读同一行 token 完全一致。直接 SQL 对比改用单个固定 client 完成 SET+查询。真实 PG16 PASS。
3. **SHA256 是否与 GitHub 交付源码一致？— 本轮 5 文件：内容一致（5/5）；字节级 4/5（四类口径详见 24 号报告）**
   - 本轮 5 个修改/新增文件（`api.ts`、`session.ts`、`website.dto.ts`、`phase29-final-remediation.integration.test.ts`、`website.service.test.ts`）的四类哈希口径（与 INDEX 及 24 号报告完全一致；以下比例仅限这 5 个文件，不外推到全部 13 个）：
     - **本轮 5 文件** — 工作区 ↔ 本地交付副本：**字节级 5/5 一致**。
     - **本轮 5 文件** — 工作区 ↔ GitHub raw：**字节级 4/5 一致**。
     - **本轮 5 文件** — 规范化换行后内容：**5/5 一致**。
     - `website.service.test.ts` 存在 CRLF/LF 行尾差异，不属于代码内容差异（工作区 CRLF、仓库 `core.autocrlf=true` 规范化为 LF；已实证规范化后哈希相同）。
   - 13 个交付文件逐项四类哈希与状态标记见 `18_FINAL_SOURCE_HASH_MANIFEST.md`（其中本地副本字节 ≠ 工作区字节的 4 个文件已如实标记，未标为字节一致）。
   - 与旧 18 号清单的差异全部来自本轮正当修改；当前权威值与历史基线（HISTORICAL / SUPERSEDED）已在 18 号清单中分离列示，真实核验数据见 24 号报告。
   - 严禁把"内容一致（5/5）"表述为"字节级 5/5 一致"，严禁把本轮 5 文件的比例外推到全部 13 个文件。
4. **是否有任何新发现的阻断？— 无新增阻断（仅沿用既有缺口）**
   - 本轮改动未引入新的授权/外部依赖阻断；备份前置因 CURRENT 不存在触发任务书硬停止，已由用户明确覆盖（"暂时不备份，后续格式化 I 盘"），未动 I 盘。
5. **W3 产品和浏览器验收仍有哪些缺口？— 见 20 号报告，本轮未改善**
   - BROWSER_GATE 仍 NOT_RUN；C1-C4（自由定位/参考线/范围选择/键盘辅助）、C5 运行时矩阵、E1-E4（模板分层/中心 UI，需 Migration 授权）、D UI 接线、G 商业闭环仍未完成。

## 工程回归结果（全部真实执行）
| 项 | 结果 | 日志 |
|---|---|---|
| API build | PASS | `evidence/CORR_api-build.log` |
| 真实 PG16 集成测试 | **50/50 PASS**（5 文件） | `evidence/CORR_DB_FULL_SUITE.log` |
| FR-001 DTO 契约测试（无需 DB） | 3/3 PASS | `evidence/CORR_fr001_dto-test.log` |
| Web 单元测试 | 25/25 PASS | `evidence/CORR_web-tests.log` |
| Web typecheck | PASS | `evidence/CORR_web-typecheck.log` |
| Web lint | PASS（0 error） | `evidence/CORR_web-lint.log` |
| Web build | PASS | `evidence/CORR_web-build.log` |
| baseline | 21/21 PASS | `evidence/CORR_integrity.log` |
| ledger | 54/54 PASS | `evidence/CORR_integrity.log` |
| 冻结三哈希 | 未变 | `evidence/CORR_integrity.log` |

## 边界与备份说明
- 未执行 Migration、未连生产、未做真实 Provider/资金/身份验证、未部署、未改冻结文件。
- 备份：任务书第五节要求 CURRENT 可恢复，实测 `<BACKUP_ROOT>\CURRENT` 不存在 → 触发硬停止并报告；用户明确授权"暂时不备份，后续格式化 I 盘" → 本轮跳过全部备份动作（未建/未更新 CURRENT、未动 I 盘、未做全量备份）。此为任务书第五节的用户覆盖，如实记录。
- 旧 46/46 结果与首次失败日志（`FR_DB_FULL_SUITE.log`）**保留未删**；本轮新增日志以 `CORR_` 前缀区分。

## 最终判定（沿用，本轮未改变大局）
ENGINEERING_GATE: PASS · DATA_CONSISTENCY_GATE: PASS · SECURITY_GATE: PASS ·
W3_PRODUCT_GATE: PARTIAL · BROWSER_GATE: NOT_RUN/BLOCKED_EXTERNAL ·
DELIVERY_EVIDENCE_GATE: PASS · COMMERCIAL_READINESS: NOT_READY。
未启动 Phase30，等待 ChatGPT 最终只读独立审查。
