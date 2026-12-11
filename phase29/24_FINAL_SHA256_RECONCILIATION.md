# 24 · 最终 SHA256 四方核验

生成：2026-12-12T02:38+08:00 · 口径整理：2026-12-12T03:20+08:00（TASK_ID `GCOS-PHASE29-FINAL-DOCUMENT-ACCURACY-CLOSURE-005`）

> 本轮未为追求"5/5 字节一致"篡改任何核验数据；所有原始日志与 TSV 保留。
> 唯一有效结论见本文「最终权威结论」一节，且与 `INDEX.md` / `18_FINAL_SOURCE_HASH_MANIFEST.md` / `21_FINAL_INDEPENDENT_CORRECTION_REPORT.md` 完全一致。

## 四类哈希的严格区分（对象必须先明确）
1. **工作区字节哈希**：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127` 下源码文件的磁盘字节 SHA256（部分文件 CRLF、部分 LF）。
2. **本地交付副本字节哈希**：`phase29/evidence/source/` 下同步副本的磁盘字节 SHA256。
3. **GitHub raw 字节哈希**：从 GitHub `main` raw 下载的字节 SHA256（仓库 `core.autocrlf=true` 提交时把 CRLF 规范化为 LF）。权威值见 `evidence/FINAL_CLOSURE_raw_verified.tsv`（带行数校验重试）。
4. **规范化内容哈希**：字节 CRLF/CR 统一为 LF 后重算，代表逐行源码内容。

- 严禁把"内容一致"写成"字节级一致"；四类分别列出。
- 交叉校验：13/13 文件满足 `规范化(工作区字节) = 规范化(本地副本字节) = GitHub raw 字节`，所有字节差异均为 CRLF/LF 行尾差异。

## 最终权威结论（全文唯一有效结论；5/5 与 4/5 仅针对本轮修改的 5 个文件）
本轮修改/新增 5 文件：`api.ts`、`session.ts`、`website.dto.ts`、`phase29-final-remediation.integration.test.ts`、`website.service.test.ts`。
- **工作区 ↔ 本地交付副本：字节级 5/5 一致**（仅限上述 5 个文件）。
- **工作区 ↔ GitHub raw：字节级 4/5 一致**（仅限上述 5 个文件；仅 `website.service.test.ts` 字节不同）。
- **规范化换行后内容：5/5 一致**（仅限上述 5 个文件）。
- **`website.service.test.ts` 存在 CRLF/LF 行尾差异，规范化后内容一致**（工作区 CRLF 448 行 / 21,593 B，raw LF / 21,145 B）。
- 上述比例**不得外推到全部 13 个文件**；13 文件逐项四类哈希见 `18_FINAL_SOURCE_HASH_MANIFEST.md`。

## 本轮 5 个修改文件逐项四类数据（当前有效）
| 文件 | 工作区字节 | 本地副本字节 | GitHub raw 字节 | 规范化内容 | 字节状态 |
|---|---|---|---|---|---|
| `apps/web/src/lib/w3/api.ts` | `bcc7f8b9be6a01b0081c0ea62781e6d0f2b0f666a216342edb9db98333c2acb4` | `bcc7f8b9be6a01b0081c0ea62781e6d0f2b0f666a216342edb9db98333c2acb4` | `bcc7f8b9be6a01b0081c0ea62781e6d0f2b0f666a216342edb9db98333c2acb4` | `bcc7f8b9be6a01b0081c0ea62781e6d0f2b0f666a216342edb9db98333c2acb4` | 四类字节一致 |
| `apps/web/src/lib/w3/session.ts` | `6773b18ff3b266ec444e64336ef275644d78f19fd9b0fc4bb9e091561dc5e98f` | `6773b18ff3b266ec444e64336ef275644d78f19fd9b0fc4bb9e091561dc5e98f` | `6773b18ff3b266ec444e64336ef275644d78f19fd9b0fc4bb9e091561dc5e98f` | `6773b18ff3b266ec444e64336ef275644d78f19fd9b0fc4bb9e091561dc5e98f` | 四类字节一致 |
| `apps/api/src/website/website.dto.ts` | `2d35431db3736c4abdcaf105938ab35cbdfb433dd8a89778ae026d23ea052aa6` | `2d35431db3736c4abdcaf105938ab35cbdfb433dd8a89778ae026d23ea052aa6` | `2d35431db3736c4abdcaf105938ab35cbdfb433dd8a89778ae026d23ea052aa6` | `2d35431db3736c4abdcaf105938ab35cbdfb433dd8a89778ae026d23ea052aa6` | 四类字节一致 |
| `apps/api/src/website/phase29-final-remediation.integration.test.ts` | `a3d84a17ea92816f104095f3c40e14fb597e8cda990d57a6a3316ea22829656d` | `a3d84a17ea92816f104095f3c40e14fb597e8cda990d57a6a3316ea22829656d` | `a3d84a17ea92816f104095f3c40e14fb597e8cda990d57a6a3316ea22829656d` | `a3d84a17ea92816f104095f3c40e14fb597e8cda990d57a6a3316ea22829656d` | 四类字节一致 |
| `apps/api/src/website/website.service.test.ts` | `dd8e2dfc1fb29882acf42d3b961601f4745ab342a0adc53cb011a0c3f5595527` | `dd8e2dfc1fb29882acf42d3b961601f4745ab342a0adc53cb011a0c3f5595527` | `3312a61c4d8fbe5d84ae568994707cbca1dc357cf406d05b55f85809b52b1003` | `3312a61c4d8fbe5d84ae568994707cbca1dc357cf406d05b55f85809b52b1003` | 工作区字节 ≠ raw 字节；规范化内容一致（CRLF/LF） |

## 差异根因（已实证）
`website.service.test.ts` 工作区为 Windows CRLF（448 个 CRLF / 21,593 B），GitHub 仓库 `core.autocrlf=true` 提交时规范化为 LF（21,145 B）；把工作区字节的 CRLF 规范化为 LF 后 SHA256 = `3312a61c…`，与 GitHub raw 完全相同——逐行源码内容一致，仅行尾符不同。

## 历史 / 已取代记录（HISTORICAL / SUPERSEDED / NOT CURRENT AUTHORITATIVE RESULT）
以下内容仅为审计追溯，**不是当前有效结论**，不得与「最终权威结论」并列：

- **HISTORICAL / SUPERSEDED / NOT CURRENT AUTHORITATIVE RESULT** — 早期表述"本轮修改/新增的 5 个文件，工作区与 GitHub 交付副本 SHA256 5/5 完全一致"：其中"GitHub 交付副本"指代含糊（实为**本地交付副本**），已被本文「最终权威结论」取代。正确表述：工作区 ↔ 本地交付副本字节级 5/5（仅 5 文件）；工作区 ↔ GitHub raw 字节级 4/5（仅 5 文件）。
- **HISTORICAL / SUPERSEDED / NOT CURRENT AUTHORITATIVE RESULT** — 早期术语"三方 SHA256 核验 / 三方核验"：对象不全，已统一为"四方核验"（工作区 / 本地副本 / GitHub raw / 规范化内容）。
- **HISTORICAL / SUPERSEDED / NOT CURRENT AUTHORITATIVE RESULT** — 旧 18 清单哈希（session `6dadc2e7…`、dto `2b7273fc…`、final-remediation `ffe01c8a…`、website.service.test `9afd66c9…`）：由 CORRECTION-003 的本轮修改取代，当前权威值见 18 号清单第一节。
- **HISTORICAL / SUPERSEDED / NOT CURRENT AUTHORITATIVE RESULT** — `api-error.ts` raw 曾误记为 `0306a5d5…`（首次 HTTP 502 错误内容）：带行数校验重试后真实 raw = `60ca0d112b316054674fdc4ae1e9eb1bae3f9ace8a5117ac887b0ba718e5e8ba`，已在 18 号清单更正。

## 附：全部 13 文件复核的证据索引
- 带行数校验的权威 raw 复核数据：`evidence/FINAL_CLOSURE_raw_verified.tsv`。
- 工作区/本地副本/规范化原始数据：`evidence/FINAL_CLOSURE_hash_truth.tsv`（头部已注明 raw 列含首次 502 错误值，以 `raw_verified.tsv` 为准）。
- 13 文件逐项四类哈希与状态标记：见 `18_FINAL_SOURCE_HASH_MANIFEST.md` 第一、二节。
- 本任务（`ACCURACY-CLOSURE-005`）未改源码/测试、未执行测试或业务回归。
