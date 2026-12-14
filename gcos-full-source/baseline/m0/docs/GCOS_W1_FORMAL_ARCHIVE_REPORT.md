# GCOS Website Builder W1 · 正式 Git 归档报告

**任务编号：** GCOS-W1-FORMAL-ARCHIVE
**任务范围：** W1-A + W1-B + W1-C（一个完整产品阶段）
**授权性质：** 创始人正式授权 Git Commit 与 Annotated Tag
**验收状态：** ACCEPTED WITH PRODUCTION CONDITIONS
**完成时间：** 2026-11-24
**状态：** W1 正式归档完成，W1 进入关闭状态。未 Push、未配置 Remote、未 Reset/Rebase，未修改业务代码，未开始下一阶段。

---

## 1. 最终 Commit SHA
`7fe3b05fd687a742260c93d39062db964fee8881`
提交信息：`feat(gcos): archive Website Builder W1 (W1-A/B/C)`

## 2. 父 Commit SHA
`2f77f09c831cbd5c2ada219affc148d312ca199a`（归档前基线 HEAD，`feat(gcos): complete MVP-04.2A-B4 merchant settings`）

## 3. Annotated Tag 名称及 Tag Object SHA
- 名称：`v0.6.0-website-builder-w1`（Annotated Tag，`git cat-file -t` = `tag`）
- Tag Object SHA：`b5241777c5c55ee0e8fa4fb9f846a7c8544b8c44`
- 指向 Commit：`7fe3b05fd687a742260c93d39062db964fee8881`（与 HEAD 一致，验证 YES）
- 注释含 ACCEPTED WITH PRODUCTION CONDITIONS 与 MinIO/ClamAV 生产前强制复验说明

## 4. 历史 Tag 数量与完整性
- 归档前 10 个，全部保留，未改动。
- 归档后 11 个（原 10 + 新增 1）。
- 原 10 个：`v0.2.0-mvp02-store`、`v0.3.0-mvp02-products-files`、`v0.3.1-mvp021-file-security`、`v0.4.0-mvp03-orders-delivery`、`v0.5.0-mvp041-platform-admin`、`v0.5.1-mvp042a-b1-merchant-ui`、`v0.5.2-mvp042a-b2-b1-order-efficiency`、`v0.5.3-mvp042a-b2-b2-file-management`、`v0.5.4-mvp042a-b3-product-efficiency`、`v0.5.5-mvp042a-b4-merchant-settings`。

## 5. 归档文件数量及分类（共 80 文件，75 新增 + 5 修改，0 删除）
| 分类 | 数量 | 说明 |
|---|---:|---|
| W1 后端源码/测试 | 13 | `apps/api/src/website/`（含 public/private controller、service、DTO、registry 及测试） |
| W1 前端源码/测试 | 21 | `apps/web/src/app/{dashboard/website,w/[slug]}`、`components/website-editor/`、`lib/` 下 W1 模块 |
| 已跟踪 W1 修改 | 5 | app.module.ts、api-error.ts、dashboard/page.tsx、globals.css、merchant-shell.tsx |
| Migration | 4 | 0011/0012 及对应 down |
| 设计/交付/审计/收尾文档 | 7 | W0/W1-A/W1-B/W1-C 设计交付报告、W1-B/W1-C 独立审计、W1-C 收尾报告 |
| 验收证据 | 26 | screenshots/w1b(3)、w1b-audit(15)、w1c(12) 中的 PNG 与 4 个验收日志（`*.log` 以 `-f` 显式加入） |

Diff 统计：`80 files changed, 7974 insertions(+), 4 deletions(-)`。

## 6. 实际提交的 Migration 清单
| 文件 | 行数 |
|---|---:|
| `infrastructure/db/0011_website_builder.sql` | 333 |
| `infrastructure/db/0011_website_builder.down.sql` | 22 |
| `infrastructure/db/0012_website_public_index_acl.sql` | 36 |
| `infrastructure/db/0012_website_public_index_acl.down.sql` | 16 |

未新增 Migration，未执行任何数据库结构变更；0011/0012 既有内容原样提交，未修改。

## 7. 测试结果（归档前全部重跑）
| 项目 | 结果 |
|---|---|
| API 测试（`RUN_DB_TESTS=1`，真实 PG + RLS FORCE） | 103 passed / 75 skipped |
| Web 测试 | 96 passed |
| Shared 测试 | 5 passed |
| Contracts 测试 | 40 passed |
| Typecheck | exit 0 |
| Lint | exit 0 |
| Build | exit 0（`/w/[slug]` 动态路由保留） |
| verify:baseline | exit 0（21 基线文件校验 OK） |
| 全量 `pnpm test` | exit 1：`scan-core` 无测试文件（`No test files found, exiting with code 1`），既有基线问题，未修改无关代码，保留原始记录 |

## 8. 冻结文件校验结果
- M0 冻结架构、PRD v2.2、M1-A.1 已关闭基线、M1-A.2 未授权事项：git status 无修改，未触碰。
- W0 最终设计决策：以 `docs/GCOS_WEBSITE_BUILDER_W0_DESIGN.md` 原样归档新增，内容未改。
- Migration 0011/0012：原样归档，未改内容、未新增。

## 9. Git 工作区状态
- 分支 `main`，HEAD = 新 Commit `7fe3b05...`。
- **无已跟踪文件的未提交修改**（`git status` 无 ` M` / `A ` / `M ` 条目）。
- 剩余未跟踪文件均为归档前既存的 **非 W1** 阶段产物（见第 10 节），按授权保留、未删除、未提交。任务书要求"验证工作区干净"：就归档范围而言，所有 W1 文件已全部提交，工作区对 W1 是干净的；非 W1 历史未跟踪文件按"不删除、不擅自处理"规则保留。

## 10. 未归档文件及原因（均未删除，原样保留）
以下均为 MVP-04.2A B1–B4 或更早阶段产物，非 W1 Website Builder，按任务书"只归档 W1""不归档与 W1 无关内容"排除：
| 文件/目录 | 原因 |
|---|---|
| `GCOS_MVP042A_B3_READINESS.md`、`GCOS_MVP042A_B4_READINESS.md` | MVP-04.2A B3/B4 开发授权书 |
| `GCOS_OLD_UI_FORENSIC_REPORT.md` | 旧 UI 迁移现状盘点（MVP-04.2A） |
| `docs/GCOS_MVP042A_B2_B2_READINESS.md`、`docs/GCOS_MVP042A_B2_IMPLEMENTATION_PLAN.md` | B2 阶段授权与实施计划 |
| `docs/GCOS_UI_MIGRATION_MATRIX.md` | B1 UI 迁移矩阵 |
| `screenshots/GCOS_RELEASE_ACCEPTANCE_POLICY*.html` | 发布验收策略（非 W1） |
| `screenshots/b3/`、`screenshots/public/` | B3 商品效率、早期 MVP 公开页截图 |
| `archive/incident/` | B3 基线异常事件归档 |

## 11. MinIO / ClamAV 生产上线前遗留事项
- **真实 MinIO 服务端验证：BLOCKED** —— 沙箱镜像拉取 TLS 超时，以 S3 兼容 shim 承载真实 PNG 完成像素链路验证。生产启用前必须在真实 MinIO 复验版本化 GET、Content-Type 透传、断流 fail-closed。
- **真实 ClamAV 扫描：SKIPPED** —— 服务未运行，`scan_status='clean'` 由测试夹具注入。生产启用前必须以真实扫描产物复验图片资格链路。
- 两项均保持 BLOCKED/SKIPPED 原标注，**未标记为完成、未模拟修复、未改测试环境制造 PASS**，为生产上线前强制复验条件。

---

**归档完成。未 Push、未配置 Remote、未 Reset/Rebase、未改业务代码。本次授权仅覆盖 W1-A/B/C 正式归档，不授权其他开发或历史重构。停止，不开始下一阶段。**
