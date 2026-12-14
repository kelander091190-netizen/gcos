# 12 — ZIP 恢复后只读核验执行清单（Manifest）

- 任务编号：GCOS-POST-RECOVERY-READONLY-VERIFICATION-001
- 性质：FOUNDER AUTHORIZED / READ ONLY
- 授权范围：提案 A（WP-3 原件核对与 DRQ-001 裁决支持）+ 提案 B（S1-A/S1-B/PAY-SM 只读一致性核验），两者并行
- 执行时间：2026-11-28 00:06–00:11（首轮）；2026-11-28 00:15–00:20（Proposal B + Manifest 阶段复核）
- 工作区：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\`
- 恢复档案：`E:\AI智能\2026-11-27-22-41-29\GCOS_RECOVERY_20261127\`
- 本轮说明：11 号报告在首轮基础上补入 §R-1/§R-2/§R-3 三条本轮实测结论（测试真实性、费用启用路径、PAY-SM 隐藏副作用），既有结论未改动；12 号同步更新哈希与复核记录。10 号报告未改动。

---

## 1. 新增文件清单（全部新增，未覆盖 00–09）

| 文件 | 字节 | SHA-256 |
|---|---|---|
| `10_WP3_ORIGINAL_EVIDENCE_AND_DRQ001_RECONCILIATION_REPORT.md` | 16,290 | `dd1e0c6690ccfb3d27ada5ef9d1bdf3c617ca652b9cf44e916e8e19f1a0bfa2d` |
| `11_S1_AND_PAY_SM_READONLY_CONSISTENCY_REPORT.md` | 16,012 | `a4edc2d2bd90d29d1a8bf11ab2dccc225dc48cd2edb9821199fa36709ef22a05`（本轮补 §R-1/2/3 后重算） |
| `12_POST_RECOVERY_READONLY_VERIFICATION_MANIFEST.md` | 最终值 | 自引用不可写入，见下方注 |

目标文件执行前均确认 ABSENT；未使用带任务编号替代名，未覆盖任何已有报告。
注：文件无法包含自身的 SHA-256（写入即改变哈希），故本文件哈希留空，由外部（本轮工作日志与最终答复）记录当前最终内容的重算值；任何后续编辑都会改变它。

## 2. 本轮读取的关键文件（只读）

### 恢复档案 / ZIP 文档
- `03_RECOVERY_EVIDENCE_20261127/GCOS_R3_WORKSPACE_MANIFEST.csv`
- `03_RECOVERY_EVIDENCE_20261127/GCOS_COMPLETE_PROJECT_RECOVERY_CONTEXT_20261127.md`
- `03_RECOVERY_EVIDENCE_20261127/GCOS_POST_ZIP_REVIEW_COMPLETE_HISTORY.md`
- `03_RECOVERY_EVIDENCE_20261127/GCOS_POST_ZIP_HISTORY_MISSING_ITEMS.md`
- `03_RECOVERY_EVIDENCE_20261127/GCOS_POST_ZIP_DEVELOPMENT_AUTHORIZATION_REGISTER_20261127.md`
- `03_RECOVERY_EVIDENCE_20261127/GCOS_RECOVERY_DECISION_REGISTER_20261127.md`、`GCOS_RECOVERY_EXECUTION_STATUS_20261127.md`、`GCOS_RECOVERY_CHAT_CONTEXT_SUPPLEMENT_20261127.md`、`GCOS_R4_DECISION_RECONCILIATION.md`
- ZIP 原生：`docs/MVP05_S1_DESIGN_DECISIONS.md`、`docs/GCOS_MVP05_OPEN_2_AMOUNT_CONSISTENCY_DESIGN_REPORT.md`、`docs/PAY_EI_B1_IDENTITY_T0_DESIGN.md`、`docs/PAY_EI_B2_DESIGN_FINAL_CLOSURE_R5.md`、根目录报告与归档下 S1-A/S1-B/OPEN-2-3/Migration 0013 多份报告（SHA 见报告 10 §2.2）
- 09/08 接续文档：`09_AUTHORIZATION_REGISTER_CONTINUATION.md`、`08_READ_ONLY_BASELINE_VERIFICATION_REPORT.md`

### 当前源码（逐文件 SHA 见报告 10 §2.3 / 11 §1-3）
- `apps/api/src/quote/{quote.service.ts, quote-error.ts, quote.dto.ts, quote.controller.ts, quote.service.test.ts, quote-error.test.ts}`
- `infrastructure/db/0013_quote_fee.sql`（SHA `a7ef1228…7adcc0bb`）
- `packages/shared/src/{fee-calculator.ts, fee-calculator.test.ts, quote-types.ts}`
- `packages/contracts/src/{payment-state-machine.ts, payment-state-machine.test.ts, response 相关}`
- `packages/shared/src/response.ts`、`packages/contracts/src/open3-contract-sync.test.ts`

## 3. 测试命令及结果

| 命令 | 状态 | 退出码 | 说明 |
|---|---|---|---|
| `pnpm --filter @gcos/shared test` | NOT RUN — SAFETY BOUNDARY | N/A | 无 `node_modules`/`dist`，安装依赖超出授权 |
| `pnpm --filter @gcos/contracts test` | NOT RUN — SAFETY BOUNDARY | N/A | 同上 |
| `pnpm --filter @gcos/api test` | NOT RUN — SAFETY BOUNDARY | N/A | 同上；含 DB/S3/Redis 门控测试 |
| 只读 shell 命令（`sha256sum`/`grep`/`cat`/`sed`/`find`/`stat`/`diff` 类） | 已执行 | 0 | 不写项目文件 |

## 4. Git 状态

- `NOT INITIALIZED`：`.git` 计数 0。
- 历史 HEAD `41f7abec9e18462cae2c5a996e51a8309bbcfa62` 仅见于 ZIP 内文档声明，**不代表当前工作副本 Git HEAD**。
- 未初始化 Git、未伪造历史 HEAD/分支/Tag。

## 5. 变更核验

| 项目 | 结果 |
|---|---|
| 源码文件数（排除 docs/recovery） | 270（执行前后一致） |
| 270 源码文件逐文件 SHA 对 R3 清单 | **270/270 MATCH**，0 变更 / 0 缺失 / 0 额外 |
| 业务源码 | 未修改 |
| SQL / Migration | 未修改；未执行；未新增前向 Migration |
| `.env` / 配置 / 依赖版本 | 未修改；真实 `.env` 计数 0 |
| 冻结文件 | 未修改 |
| 测试文件 | 未修改 |
| ZIP 恢复资产 | 未删除、未覆盖、未移动、未重新解压 |
| 既有报告 00–09 | 未覆盖、未修改 |
| 10 号报告 | 本轮未改动（哈希见 §1） |

### 5.1 本轮（Proposal B + Manifest 阶段）重跑实测
- 270 源码文件逐文件 SHA 对 R3 清单：**270/270 MATCH，0 变更**（本轮重新计算，非引用首轮）。
- 依赖实测：`node_modules`/各包 `node_modules`/`dist` **全部不存在**；`node`/`pnpm`/`npm` 可执行文件存在，但未安装依赖 → 测试维持 `NOT RUN — SAFETY BOUNDARY`，未安装、未改 package.json/lockfile。
- S1-A 测试真实性（报告 11 §R-1）：`fee-calculator.test.ts` 直接 import 真实模块、0 处 mock → 测试面向真实实现（静态核对）。
- 费用启用路径（报告 11 §R-2）：应用层无收费启用入口；`enabled` 命中均为读取判定与 SQL 治理定义/门面 → 无未经批准启用路径（源码静态）。
- PAY-SM 副作用（报告 11 §R-3）：模块头冻结边界声明 + IO/DB/网络/时钟/随机模式全量扫描 0 命中 → 纯 reducer 确立。

## 6. 数据库与服务状态

| 项目 | 结果 |
|---|---|
| 数据库连接 | **未连接**（无 `psql`/应用连接池调用） |
| 5433 / 3001 / 5432 / 6379 端口 | 执行后只读检查：**全部 NOT LISTENING** |
| API / Worker 服务 | 未启动 |
| Redis / MinIO / ClamAV | 未启动、未连接 |
| 真实支付 / Sandbox Provider | 未调用 |
| 币种初始化 / C1–F6 恢复 | 未执行 |
| PAY-EI 实施 | 未实施（仍 DESIGN ONLY） |

## 7. 禁止事项触碰检查

| 禁止事项 | 是否触碰 |
|---|---|
| 修改业务源码 / 冻结文件 / SQL / Migration | 否 |
| 执行 Migration / 连接或写入数据库 | 否 |
| 修改数据库角色、权限、RLS、SECURITY DEFINER | 否 |
| 修改 `.env` 或真实密钥 | 否 |
| 初始化币种 / 恢复 C1–F6 | 否 |
| 实施 PAY-EI / 接入真实支付 | 否 |
| 启用旧 `/public/orders` 为生产建单路径 | 否 |
| 删除、覆盖、移动、重命名 ZIP 恢复资产 | 否 |
| 初始化 Git 或伪造历史 HEAD/分支/Tag | 否 |
| 把历史测试摘要报告为当前测试结果 | 否（全部标记 NOT RUN / 静态核对） |
| 把设计批准解释为实施授权 | 否 |

## 8. 任务结论与停止状态

- 报告 A 结论：**INSUFFICIENT EVIDENCE — FOUNDER DECISION REQUIRED**；DRQ-001 仍开放，WP-3 原件 NOT FOUND，交易主链路继续停止。
- 报告 B 结论：S1-A/S1-B/PAY-SM 源码静态核验完成（PASS/PARTIAL/NOT VERIFIED 见报告 11），测试未运行，不声称业务验收通过。
- 完成报告 A/B/C 后**停止本任务**；未自动进入交易主链路修正，DRQ-001 是否解除由创始人另行裁决。
- 后续任何源码修改、数据库操作、Migration 或权限变更须按既定授权边界单独处理。

**最终执行原则：恢复已有成果、核对真实证据、验证现有实现、明确差异；不重建、不篡改、不越权。**
