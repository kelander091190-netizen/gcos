# 05 · 当前开发基线（源码工作副本实际状态）

| 字段 | 内容 |
|---|---|
| 文档任务编号 | GCOS-POST-ZIP-DEVELOPMENT-CONTINUITY-001 |
| 性质 | PROJECT CONTINUITY RESTORATION / DOCUMENTATION ONLY |
| 标注体系 | `[E级 · 来源类别]`，定义见 `00_POST_ZIP_PROJECT_CONTEXT.md` §1 |
| 基线含义 | 本目录是**已恢复的原源码版本**，不是新开发成果；本任务仅新增本文档目录 |

---

## 1. 工作副本目录实际状态（本任务实测）

| 项目 | 实际状态 | 标注 |
|---|---|---|
| 路径 | `E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\`（存在，已确认） | `[E3 · C]` |
| 文件数 | **270** 个文件（与恢复源 270 一致） | `[E3 · C]` |
| 逐文件比对 | R4 已独立重算 270/270 哈希一致，0 额外、0 缺失、0 修改 | `[E3 · C]` |
| `.git` | 无（0 处） | `[E3 · C]` |
| 真实 `.env` | 无；仅 `.env.example` | `[E3 · C]` |
| Git 操作 | 未初始化、未提交、未伪造 HEAD/分支/Tag | `[E3 · C]` |
| 新增目录 | `docs/recovery/post-zip-history/`（本任务新建，8 份文档） | `[E3 · C]` |
| 既有文件改动 | 无（本任务未修改任何既有文件） | `[E3 · C]` |

---

## 2. 目录结构（本任务实测）

| 路径 | 内容 |
|---|---|
| `apps/api/` | NestJS 唯一业务 API；含 `src/quote/`（quote.service.ts、quote.dto.ts、quote-error.ts 等） |
| `apps/web/` | Next.js 前端 |
| `apps/worker/` | Worker |
| `packages/contracts/` | 含 `payment-state-machine.ts`（PAY-SM reducer）、payment/webhook 冻结枚举 |
| `packages/shared/` | 含 `fee-calculator.ts`（S1-A）、`quote-types.ts`（S1-A） |
| `packages/scan-core/` | 扫描核心 |
| `infrastructure/db/` | 28 个 SQL 文件（0001–0012 up/down、0013_quote_fee、0013_quote_access_write.patch） |
| `infrastructure/ci/`、`infrastructure/docker/` | CI 与 Docker 配置 |
| `scripts/` | health-check、verify-baseline、verify-migration-ledger 等 |
| `tests/`、`tests/unit/`、`tests/integration/` | 测试目录 |
| `.github/workflows/` | CI 工作流 |
| 根目录 | `.env.example`、`.gitignore`、`AGENTS.md`、`README.md`、`MANIFEST.txt`、`RELEASE_ACCEPTANCE_POLICY.md`、`pnpm-lock.yaml` 等 |

> 以上为目录/文件存在性事实 `[E3 · C]`；未做编译、lint 或测试运行。

---

## 3. 关键代码锚点（源码可直接证明）

| 文件 | 锚点 | 标注 |
|---|---|---|
| `packages/shared/src/fee-calculator.ts` | S1-A FeeCalculator skeleton；纯计算；2^53-1 上限；fail-closed | `[E3 · Z+C]` |
| `packages/shared/src/quote-types.ts` | S1-A Quote/FeeLine DTOs 与类型；纯类型 | `[E3 · Z+C]` |
| `apps/api/src/quote/quote.service.ts` | S1-B Quote 应用服务；Token 一次性返回；金额来自 Quote 快照；0013 NOT EXECUTED 注释 | `[E3 · Z+C]` |
| `apps/api/src/quote/quote.dto.ts` | `ConsumeQuoteDto`：`buyerEmail` + `requestId`（幂等键）+ `accessToken`；不接受金额字段 | `[E3 · Z+C]` |
| `packages/contracts/src/payment-state-machine.ts` | PAY-SM reducer；DEC-003-1 方案 A（`EVENT_ID_CONFLICT → needs_review`） | `[E3 · Z+C]` |
| `infrastructure/db/0013_quote_fee.sql` | `gcos_quote_order_finalize` 冻结门面；consumed + 不同 `request_hash` → `QUOTE_IDEMPOTENCY_CONFLICT` 409 | `[E3 · Z+C]` |
| `infrastructure/db/0013_quote_access_write.patch.sql` | access create/revoke 写入补丁（PENDING、未授权） | `[E3 · Z+C]` |

---

## 4. 可信基线使用规则（接手必读）

1. 将恢复源视为**源码/文档快照**，不是 Git 仓库；不得声称恢复 HEAD、分支或 Tag。
2. 将源身份视为**未确认**；未取得带 `(1)` 原文件比对前，不自行消除差异。
3. 对任何历史 PASS 保持"未验证"标记；必须重新实测才能写为当前 PASS。
4. 对 CCS/DR 编号冲突保持原样；等待创始人书面裁决，不得重新解释或扩大授权。
5. 未经独立书面授权，禁止：修改源码/SQL/Migration；执行 SQL；启动服务；安装依赖；修改 `.env`；初始化或写入币种；恢复 C1–F6；Git 写操作；覆盖/删除历史报告。
6. 本目录的 `docs/recovery/post-zip-history/` 为历史接续文档，**不是**业务源码变更；其存在不改变工作副本的 270 文件源码基线（新增文档目录为文档产出，非业务源码修改）。

---

## 5. 恢复资产位置（未移动/未覆盖）

| 资产 | 路径 | 标注 |
|---|---|---|
| 恢复工作区 | `E:\AI智能\2026-11-27-22-41-29\GCOS_RECOVERY_20261127\` | `[E3 · C]` |
| ZIP 控制副本 | `00_RECOVERY_CONTROL\GCOS_产出物分类打包_20261126.zip` | `[E3 · C]` |
| 源码备份 | `01_SOURCE_BACKUP_20261126\01_网站源码本体\` | `[E3 · C]` |
| 文档备份 | `02_DOCUMENTATION_BACKUP_20261126\02_设计文档及其他产出\` | `[E3 · C]` |
| R0–R4 证据 | `03_RECOVERY_EVIDENCE_20261127\` | `[E3 · C]` |
| 当前项目状态 | `04_CURRENT_PROJECT_STATE\` | `[E3 · C]` |

本任务未删除、覆盖或移动上述任何资产。

---

## 6. 停止声明

本文记录当前源码工作副本的实际状态与可信基线使用规则。工作副本与恢复源逐文件一致，无 Git、无真实 `.env`；本任务仅新增 8 份历史接续文档，未修改任何业务源码。完成后停止，等待创始人审核。
