# GITHUB SNAPSHOT INTEGRITY REPORT — GCOS-UNIFIED-INTERNAL-CAPABILITY-CLOSURE-001

- 生成时间：2026-12-14
- 补正分支：`delivery/full-source-20261214`（隔离分支；未合并 main、未创建 PR、未触碰 `delivery/official-website-source-20261214`）
- 仓库：`kelander091190-netizen/gcos`
- 交付目录前缀：`gcos-full-source/`
- 唯一权威源：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`（本仓库只读提取，无反向覆盖）

## 1. 快照补正内容（本次实际执行）

| 项 | 补正前状态 | 补正动作 | 补正后状态 |
|---|---|---|---|
| 根级 `package.json` | 本地存在但未跟踪（远端缺失） | git add + commit | 远端 200，SHA 与权威源一致 |
| 根级 `pnpm-workspace.yaml` | 本地存在但未跟踪 | 同上 | 远端 200 |
| 根级 `pnpm-lock.yaml` | 本地存在但未跟踪 | 同上 | 远端 API size=210549，SHA `5026cf4` 一致 |
| 根级 `tsconfig.base.json` | 本地存在但未跟踪 | 同上 | 远端 200 |
| 根级 `.gitignore` | 本地存在但未跟踪 | 同上 | 远端 200 |
| `SOURCE_DELIVERY_README.md` | 本地存在但未跟踪 | 同上 | 远端 200 |
| `AGENTS.md` / `MANIFEST.txt` / `README.md` / `README_START_HERE.md` / `RELEASE_ACCEPTANCE_POLICY.md` | 本地存在但未跟踪 | 同上 | 已纳入交付树 |
| `.pyc` / `__pycache__`（7 文件） | 被 git 跟踪（错误纳入） | git rm 删除 | 本地 pyc=0，远端删除生效 |

## 2. 提交与远端一致性

- 补正前 HEAD：`8a16a20`（初版完整快照）
- 补正 commit 1：`389b378`（根级 11 文件补齐 + 7 个 pyc 删除）
- 补正 commit 2（当前 HEAD）：`b272dc5f489bf62da536daed7f95f477ccdf23fd`（同步 4 份修订报告：136-ID 基线、56 项分类、证据索引、本核验报告）
- `git ls-remote` 远端 HEAD：`b272dc5f489bf62da536daed7f95f477ccdf23fd` —— **一致**
- 本地已跟踪文件总数：3141（含 gcos-full-source/ 全树）
- 推送命令：`git push origin delivery/full-source-20261214`，退出码 0
- 网络说明：本地代理 `127.0.0.1:51159` 出现 schannel/502 波动，绕过代理直连后推送成功；凭据走 Windows Credential Manager，无 token 落盘。

## 3. Manifest 引用文档核验

| 引用项 | 交付树路径 | 远端 HTTP | 结论 |
|---|---|---|---|
| Phase37 PRD 原始验收矩阵 | `docs/internal-readiness/phase36-37/PHASE37_PRODUCT_ACCEPTANCE_MATRIX.md` | 200 | 到位 |
| Phase20 需求追踪矩阵 | `docs/internal-readiness/phase20/P20_REQUIREMENT_TRACEABILITY_MATRIX.md` | 200 | 到位 |
| 根级工作区/锁文件 | 见 §1 | 200 | 到位 |

> 说明：Manifest.txt 本身为早期分段文档交付清单（01_PRD～08_ARCHIVE），其列举的原始 docx/md 属于文档包，不属于本次源码快照树；Phase37 矩阵与 Phase20 追踪矩阵位于 `docs/`，已随源码树整体交付。

## 4. tsconfig / workspace / build scripts 引用路径完整性

- `pnpm-workspace.yaml`：`packages: ['apps/*', 'packages/*']`（与真实目录 apps/ packages/ 匹配）。
- `tsconfig.base.json`：根级 base config 已随快照交付。
- 根级 `package.json`、`pnpm-lock.yaml`、`pnpm-workspace.yaml` 三件套齐全，具备 workspace 还原条件。
- 结论：构建元数据链路完整，无引用路径缺失。

## 5. 冻结边界核验（只读，未修改）

| 文件 | 期望 SHA-256 | 实测 | 结论 |
|---|---|---|---|
| `apps/api/src/auth/session.guard.ts` | `ae4ce7cd…7034d7de` | `ae4ce7cd…7034d7de` | MATCH |
| `apps/api/src/platform/platform.guard.ts` | `1f2cf6c2…a19bcaa2b81` | `1f2cf6c2…a19bcaa2b81` | MATCH |
| `packages/contracts/src/payment-state-machine.ts` | `b2eb4b06…b09b5d9` | `b2eb4b06…b09b5d9` | MATCH |

冻结业务语义未改：payment.ts/webhook.ts/amount.ts、0006/0013/0014/finalize 签名、intent 白名单、退款语义、`fact.to` 唯一履约出口均保持原状。

## 6. 边界声明

- 本次仅做 GitHub 交付快照的文件补齐与缓存清理，**未修改任何应用源码**。
- 未连接真实 Provider / 真实资金 / 生产 DB；未执行未授权 Migration；默认仍 InMemory。
- `COMMERCIAL_RELEASE = NOT_READY` 不变。
- E 盘权威源为唯一事实来源，本次为只读提取；无反向覆盖。

## 7. 判定

`GITHUB_SNAPSHOT_INTEGRITY = PASS`（根级文件、矩阵文档、冻结哈希、远端一致性全部闭合；pyc 缓存已清除）。
