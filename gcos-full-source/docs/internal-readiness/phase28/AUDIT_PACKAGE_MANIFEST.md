# GCOS Phase28 A/F 独立审计包 — 提取清单与真实性声明

生成时间：2026-12-11T13:20Z（审计打包时）
性质：**只读材料提取**。本任务未修改任何源码、未启动任何服务/数据库、未执行任何 Migration。
权威工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`

## 真实性声明（务必先读）
1. 包内所有文件均为磁盘上真实存在的文件，或本次以**只读命令真实重新执行**后落盘的原始输出。
2. Phase28 实施当时的 Web 单测、typecheck、lint、baseline、ledger、冻结哈希结果此前只出现在会话输出中，
   **未落盘为文件**。为满足"完整执行日志 + 保留原始日志 + 不虚构"三项要求，本次打包时用相同只读命令
   **重新执行**并将原始 stdout/stderr 落盘到 `audit_logs/P28_AUDIT_*.log`，日志首行带 `[RE-EXECUTED <时间戳>]`
   标记。**这些不是 Phase28 实施当时保存的日志，而是审计打包时的真实重跑输出**，特此明确。
3. `P28_API_BUILD.log` 与 `P28_WEB_BUILD.log` 是 Phase28 实施当时真实落盘的原始日志（含 `EXIT:0`）。
4. 所有未执行项一律标注 `NOT_RUN` / `BLOCKED_EXTERNAL` / `NOT_IMPLEMENTED`，**没有任何测试被标记为 PASS 除非有原始日志支撑**。

## 1. A：保存状态机与并发
| 要求项 | 状态 | 包内位置 |
|---|---|---|
| 全部保存状态机源码 | 已包含 | `source/apps/web/src/lib/w3/session.ts` |
| reducer/session/API/DTO/后端保存服务 | 已包含 | `source/apps/web/src/lib/w3/{session,api,types}.ts`、`source/apps/web/src/components/w3/{TopBar,Chrome,EditorApp}.tsx`、`source/apps/api/src/website/{website.dto,website.service,website.controller}.ts`、`source/apps/api/src/common/api-error.ts` |
| 新增/修改的单元测试 | 已包含 | `source/apps/web/src/lib/w3/__tests__/phase28-save-reliability.test.ts`、`source/apps/api/src/website/website.service.test.ts` |
| 6 项单测完整执行日志 | 已包含（重跑） | `audit_logs/P28_AUDIT_web-unit-tests.log`（含 phase28 6 项 + 全套 16 tests） |
| 6 项门禁完整执行日志 | 已包含（混合） | `audit_logs/P28_AUDIT_web-{typecheck,lint}.log`、`P28_AUDIT_baseline-ledger.log`、`P28_AUDIT_frozen-hashes.log`；build 用实施当时原始日志 `P28_API_BUILD.log`/`P28_WEB_BUILD.log` |
| 后端集成测试源码 | 已包含 | `source/apps/api/src/website/website.service.test.ts`（用例 P28-A2） |
| 后端集成测试未执行/阻断日志 | 已包含 | `audit_logs/P28_AUDIT_blocking_diagnosis.log` + 本文件第 3 节（`BLOCKED_EXTERNAL`：无 PG16/5432 关闭） |
| 保存前后状态变化测试样例 | 已包含 | 测试源码内 6 个 it 用例即样例；覆盖说明见 `docs/PHASE28_SAVE_RELIABILITY.md` |
| 并发/编辑期间/跨页面保存覆盖说明 | 已包含 | `docs/PHASE28_SAVE_RELIABILITY.md` |
| 修改文件清单及 SHA256 | 已包含 | `docs/PHASE28_CHANGED_FILES.md`、`MANIFEST_PACKAGE.sha256` |

6 项单测名称（全部 PASS，见日志）：
1. page-level dirty 独立：编辑 A 不标记 B
2. 切页不丢失其他页 dirty
3. SAVE_CONFIRMED 只确认提交瞬间快照；保存中继续编辑保持 dirty
4. 当前内容等于提交快照时清除 dirty
5. SAVE_FAIL / CONFLICT 不清 dirty
6. 主题 dirty 与页面 block dirty 分离

## 2. F：浏览器测试去假阳性
| 要求项 | 状态 | 包内位置 |
|---|---|---|
| 严格浏览器脚本完整源码 | 已包含 | `source/docs/internal-readiness/phase28/P28_BROWSER_GATE.mjs` |
| 被调用的辅助脚本/数据 | 已包含 | `source/docs/internal-readiness/phase27/runtime/P27_SEED.json`（测试数据）；playwright-core 为 node 依赖（非项目文件，未打包，可解析性已记录于审计日志） |
| 配置/断言/测试数据 | 已包含 | 脚本内 `WEB`/`API`/`EDGE`/`MARKER`/`step()` 断言；上方 P27_SEED.json |
| 错误处理与最终判定代码 | 已包含 | 脚本 `step()` try/catch + `criticalFailed` → `overall FAIL`（修正 Phase27 的 `ok=true` 假阳性） |
| 实际执行日志 | **NOT_RUN / BLOCKED_EXTERNAL** | 无执行日志（未运行）。判定见 `docs/PHASE28_BROWSER_GATE.md` 与本文件第 3 节。端口 3000/3102 关闭诊断见 `audit_logs/P28_AUDIT_blocking_diagnosis.log` |
| 截图/视频/trace | 无（未生成） | 磁盘不存在 `docs/internal-readiness/phase28/browser/` 目录，无任何 png/mp4/webm/trace 文件；已如实标注，未虚构 |
| 保存后读回核对实现代码与证据 | 已包含（代码层）；执行证据 NOT_RUN | 脚本 `P28-F-03` step：`Ctrl+S` 后 `fetch GET /website/pages/:id` 比对唯一 marker；无实际执行证据，明确标注 |
| 脚本及相关文件 SHA256 | 已包含 | `MANIFEST_PACKAGE.sha256` |

## 3. 所有测试的 PASS / FAIL / BLOCKED / NOT_RUN 明细
| 测试项 | 状态 | 证据 |
|---|---|---|
| Web 单测 phase28-save-reliability（6 项） | PASS (6/6) | `audit_logs/P28_AUDIT_web-unit-tests.log` |
| Web 全套单测（3 files） | PASS (16/16) | 同上 |
| Web typecheck | PASS (EXIT:0) | `audit_logs/P28_AUDIT_web-typecheck.log` |
| Web lint | PASS (EXIT:0, 0 errors/38 warnings) | `audit_logs/P28_AUDIT_web-lint.log` |
| Web build | PASS (EXIT:0) | `P28_WEB_BUILD.log`（实施当时原始日志） |
| API build | PASS (EXIT:0) | `P28_API_BUILD.log`（实施当时原始日志） |
| baseline verify | PASS (21/21, EXIT:0) | `audit_logs/P28_AUDIT_baseline-ledger.log` |
| migration-ledger verify | PASS (54/54, EXIT:0) | 同上 |
| 冻结三哈希 | PASS（未变） | `audit_logs/P28_AUDIT_frozen-hashes.log` |
| API 集成测试 saveDraft 并发（P28-A2） | **BLOCKED_EXTERNAL — NOT_RUN** | 需 PG16 测试库；5432 关闭、无容器，见 `audit_logs/P28_AUDIT_blocking_diagnosis.log`。测试源码已包含但未执行 |
| 浏览器三端严格门禁 | **BLOCKED_EXTERNAL — NOT_RUN** | 需 Web:3000 + API:3102 运行，两端口均关闭，见同上诊断日志 |
| 浏览器截图/视频/trace | **NOT_RUN — 无产物** | 磁盘无 browser 目录/媒体文件 |

## 4. 阻断与安全证据
- Docker 诊断：**当前 daemon 可用（ServerVersion 29.9.3，`docker ps` 无容器）**。注意：Phase28 实施报告中"Docker Stopped"为当时状态；本次审计重跑时 daemon 已恢复，但**容器内无 PG16/API/Web 运行**，端口 5432/3102/3000 全部 Connection refused。原始输出见 `audit_logs/P28_AUDIT_blocking_diagnosis.log`。
- Docker 启动失败错误：本次任务**未尝试启动** Docker（遵守"不启动服务"）；无新的启动错误输出。
- PG16/Web/API 无法运行证据：端口探测原始输出见上述日志。
- 备份取消记录：见 `audit_logs/P28_AUDIT_backup-cancellation.log`（备份日志为空；当前指针仍为 Phase27 的 `GCOS_BACKUP_20261211_141434`）。
- BEFORE 轻量快照清单与 SHA256：`before_snapshot/`（11 文件）+ `MANIFEST_PACKAGE.sha256`。基线混合说明见 `docs/PHASE28_CHANGED_FILES.md`。
- 未执行迁移/未操作生产 DB/未接入真实 Provider：`infra/NO_MIGRATION_PROVIDER_EVIDENCE.md`；迁移文件哈希未变见 `audit_logs/P28_AUDIT_baseline-ledger.log`（54/54 original hashes）。

## 5. 阶段交付说明
- 完整执行报告：`docs/PHASE28_IMPLEMENTATION_REPORT.md`
- 最终判定：`docs/PHASE28_FINAL_READINESS_DECISION.md`
- 修改文件总清单：`docs/PHASE28_CHANGED_FILES.md`
- 新增文件总清单：`docs/PHASE28_NEW_FILES.md`
- 未完成事项：`docs/PHASE28_BLOCKERS.md`
- 本轮执行命令及结果：本文件第 6 节 + 各 `audit_logs/*.log`

## 6. 本轮（审计打包）实际执行的命令及结果
均为只读或无副作用，未改源码、未启动服务、未碰 DB：
1. `find docs/internal-readiness/phase28 -type f` → 30 文件（提取前）
2. `docker info --format '{{.ServerVersion}}'` → `29.9.3`, EXIT:0
3. `docker ps` → 无容器, EXIT:0
4. `/dev/tcp` 探测 5432/3102/3000 → 全部 Connection refused
5. `pnpm --filter @gcos/web test` → 16 passed (3 files), EXIT:0
6. `pnpm --filter @gcos/web typecheck` → EXIT:0
7. `pnpm --filter @gcos/web lint` → 0 errors / 38 warnings, EXIT:0
8. `node scripts/verify-baseline.mjs` → PASS 21/21, EXIT:0
9. `node scripts/verify-migration-ledger.mjs` → PASS 54/54, EXIT:0
10. `sha256sum <3 frozen files>` → 哈希与冻结基线一致
11. `gcos_backup.py show-current` → 指针仍为 Phase27 141434
12. 浏览器门禁依赖/产物存在性检查 → P27_SEED.json YES、playwright-core YES、截图/视频/trace 无

最终判定（不变）：`PHASE28_IMPLEMENTATION: PARTIAL` / `ENGINEERING_GATE: PASS` / `DATA_CONSISTENCY_GATE: PARTIAL` / `COMMERCIAL_READINESS: NOT_READY`。
