# 24 · 最终 SHA256 四方核验

生成：2026-12-12T02:38+08:00 · 口径整理：2026-12-12T03:10+08:00（DELIVERY-EVIDENCE-FINAL-CLOSURE-004）

> 本文保留全部真实核验结果，未为追求"5/5 字节一致"而篡改任何数据。

## 四类哈希的严格区分
1. **工作区字节哈希**：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127` 下源码文件的磁盘字节 SHA256（Windows 下部分文件为 CRLF）。
2. **本地交付副本字节哈希**：`phase29/evidence/source/` 下同步副本的磁盘字节 SHA256（本轮 5 个文件与工作区字节一致）。
3. **GitHub raw 字节哈希**：从 `https://raw.githubusercontent.com/kelander091190-netizen/gcos/main/phase29/evidence/source/` 下载的字节 SHA256（仓库 `core.autocrlf=true` 提交时已把 CRLF 规范化为 LF）。
4. **规范化内容哈希**：把 CRLF/CR 统一为 LF 后重算的 SHA256，代表逐行源码内容。
   - 严禁把"内容一致"写成"字节级一致"；四类哈希分别列出，不合并表述。
   - 完整 13 文件带行数校验的复核数据：`evidence/FINAL_CLOSURE_raw_verified.tsv`（原始证据）。

## 本轮修改文件逐项比对
| 文件 | 工作区 SHA256 | 交付副本 SHA256 | 工作区=副本 | 旧18清单哈希 | 与旧清单关系 |
|---|---|---|---|---|---|
| `apps/web/src/lib/w3/api.ts` | `bcc7f8b9be6a01b0081c0ea62781e6d0f2b0f666a216342edb9db98333c2acb4` | `bcc7f8b9be6a01b0081c0ea62781e6d0f2b0f666a216342edb9db98333c2acb4` | ✅ 一致 | `新增本轮修改（上一轮清单无此文件）` | 本轮新增（旧清单无） |
| `apps/web/src/lib/w3/session.ts` | `6773b18ff3b266ec444e64336ef275644d78f19fd9b0fc4bb9e091561dc5e98f` | `6773b18ff3b266ec444e64336ef275644d78f19fd9b0fc4bb9e091561dc5e98f` | ✅ 一致 | `6dadc2e7e4afae069dcf64f7edaed518730697eb1727336c89eb2779000f90fc` | 本轮修改，差异正当 |
| `apps/api/src/website/website.dto.ts` | `2d35431db3736c4abdcaf105938ab35cbdfb433dd8a89778ae026d23ea052aa6` | `2d35431db3736c4abdcaf105938ab35cbdfb433dd8a89778ae026d23ea052aa6` | ✅ 一致 | `2b7273fc8795d00cc6458f88b3d020379bff44e0cc914924eede8e2995954aad` | 本轮修改，差异正当 |
| `apps/api/src/website/phase29-final-remediation.integration.test.ts` | `a3d84a17ea92816f104095f3c40e14fb597e8cda990d57a6a3316ea22829656d` | `a3d84a17ea92816f104095f3c40e14fb597e8cda990d57a6a3316ea22829656d` | ✅ 一致 | `ffe01c8a077e54ba419f3f76cdfdc4aab569d0d930d096be055048294a6c0d5f` | 本轮修改，差异正当 |
| `apps/api/src/website/website.service.test.ts` | `dd8e2dfc1fb29882acf42d3b961601f4745ab342a0adc53cb011a0c3f5595527` | `dd8e2dfc1fb29882acf42d3b961601f4745ab342a0adc53cb011a0c3f5595527` | ✅ 一致 | `9afd66c91e5a2e374d044340ac6b54eee932457af0377626d0212fc9000679bd` | 本轮修改，差异正当 |

结论：
- 本轮修改/新增的 5 个文件，工作区与 GitHub 交付副本 SHA256 **5/5 完全一致**。
- 与旧 18 清单相比，发生哈希变化的文件均为本轮**正当修改**（FR-001 客户端契约、FR-002 测试）；`api.ts` 为本轮新增交付副本（旧清单未收录）。
- 其余未修改文件（website.service.ts、dto 之外的测试等）哈希未变，沿用 18 号清单。

## 处理动作
- 已用本轮工作区文件覆盖交付副本 `evidence/source/` 对应文件，并同步推送。
- 已更新 `18_FINAL_SOURCE_HASH_MANIFEST.md` 为本轮最新哈希（标注本轮修改项）。
- INDEX 已追加 21-25 报告索引。

注：GitHub MCP `get_file_contents` 返回的 `SHA` 是 git blob object id，不是文件字节 SHA256，
故三方核验以本地工作区/交付副本字节重新计算的 SHA256 为准；推送后另以 raw 字节复核。

## GitHub raw 字节实测补充（推送 commit 81a501b 后）
从 `https://raw.githubusercontent.com/kelander091190-netizen/gcos/81a501b/...` 下载 5 个文件的字节并重算 SHA256：

| 文件 | GitHub raw 字节 SHA256 | 工作区字节 SHA256 | 字节级一致 | 规范化换行后内容一致 |
|---|---|---|---|---|
| `apps/web/src/lib/w3/api.ts` | `bcc7f8b9be6a01b0081c0ea62781e6d0f2b0f666a216342edb9db98333c2acb4` | 同左 | ✅ | ✅ |
| `apps/web/src/lib/w3/session.ts` | `6773b18ff3b266ec444e64336ef275644d78f19fd9b0fc4bb9e091561dc5e98f` | 同左 | ✅ | ✅ |
| `apps/api/src/website/website.dto.ts` | `2d35431db3736c4abdcaf105938ab35cbdfb433dd8a89778ae026d23ea052aa6` | 同左 | ✅ | ✅ |
| `apps/api/src/website/phase29-final-remediation.integration.test.ts` | `a3d84a17ea92816f104095f3c40e14fb597e8cda990d57a6a3316ea22829656d` | 同左 | ✅ | ✅ |
| `apps/api/src/website/website.service.test.ts` | `3312a61c4d8fbe5d84ae568994707cbca1dc357cf406d05b55f85809b52b1003` | `dd8e2dfc1fb29882acf42d3b961601f4745ab342a0adc53cb011a0c3f5595527` | ❌ 字节不同 | ✅ 内容一致 |

**差异根因（已实证）**：工作区该文件为 Windows CRLF（448 个 `CRLF`，21,593 bytes），
GitHub 仓库因 `core.autocrlf=true` 在提交时规范化为 LF（0 个 CRLF，21,145 bytes）。
把工作区字节的 CRLF 规范化为 LF 后，重算 SHA256 = `3312a61c…`，与 GitHub raw **完全相同**，
证明逐行源码内容一致，差异仅为行尾符表示，不是源码内容变化。

**最终精确结论**（本轮 5 个文件，四类口径与 INDEX.md / 18 号清单 / 21 号报告完全一致）：
- 工作区 ↔ 本地交付副本：**字节级 5/5 一致**。
- 工作区 ↔ GitHub raw：**字节级 4/5 一致**。
- GitHub raw ↔ 工作区（规范化换行后内容）：**5/5 一致**。
- `website.service.test.ts` 存在 CRLF/LF 行尾差异，不属于代码内容差异（已实证规范化后哈希相同）。
- 三问之「SHA256 是否与 GitHub 交付源码一致」的严谨回答：**内容一致（5/5）；字节级 4/5**。未隐瞒该差异，未把内容一致写成字节级一致。

## 附：全部 13 个交付文件的复核（DELIVERY-EVIDENCE-FINAL-CLOSURE-004）
- 18 号清单列示的全部 13 个文件的三类哈希（工作区字节 / GitHub raw 字节 / 规范化内容）与本报告的核验口径一致；完整带行数校验的复核数据见 `evidence/FINAL_CLOSURE_raw_verified.tsv`。
- 实证：所有本地副本字节与 raw 字节不同的文件，均为 CRLF→LF 行尾差异，把本地副本字节规范化后哈希与 raw 完全相同（逐个校验通过），内容一致。
- 纠错记录：首次核验时 `api-error.ts` 的 raw 拉取返回 HTTP 502 错误内容，曾被误记为 `0306a5d5…`；带行数校验重试后真实 raw = `60ca0d112b316054674fdc4ae1e9eb1bae3f9ace8a5117ac887b0ba718e5e8ba`（与工作区/规范化四类一致），已在 18 号清单中更正。此为核验过程中的数据纠错，非源码变更。
