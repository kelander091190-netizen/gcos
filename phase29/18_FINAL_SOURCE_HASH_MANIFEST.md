# 18 · 交付源码 SHA256 权威清单

整理：2026-12-12T03:10+08:00（DELIVERY-EVIDENCE-FINAL-CLOSURE-004）
核验依据：`24_FINAL_SHA256_RECONCILIATION.md`；采集脚本只读重算，原始 TSV 见 `evidence/FINAL_CLOSURE_hash_truth.tsv`。

> 口径声明（务必先读）：
> - **工作区字节哈希**：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127` 下源码文件的磁盘字节 SHA256（Windows 下部分文件为 CRLF）。
> - **GitHub raw 字节哈希**：从 `https://raw.githubusercontent.com/kelander091190-netizen/gcos/main/phase29/evidence/source/` 下载的字节 SHA256（仓库 `core.autocrlf=true` 提交时已把 CRLF 规范化为 LF）。
> - **规范化内容哈希**：把字节的 CRLF/CR 统一为 LF 后重算的 SHA256，代表逐行源码内容。
> - **禁止把"内容一致"写成"字节级一致"**：本文分别列值，不合并表述。

## 一、当前权威清单（本轮 CORRECTION-003 修改/新增的 5 个文件）
下表为当前提交的最新哈希，是唯一权威当前值。本地交付副本字节哈希与工作区字节哈希相同（5/5）；GitHub raw 字节哈希 4/5 相同。

| 文件（仓库相对） | 工作区字节 SHA256 | GitHub raw 字节 SHA256 | 规范化内容 SHA256 | CRLF/LF 标记 |
|---|---|---|---|---|
| `apps/web/src/lib/w3/api.ts` | `bcc7f8b9be6a01b0081c0ea62781e6d0f2b0f666a216342edb9db98333c2acb4` | `bcc7f8b9be6a01b0081c0ea62781e6d0f2b0f666a216342edb9db98333c2acb4` | `bcc7f8b9be6a01b0081c0ea62781e6d0f2b0f666a216342edb9db98333c2acb4` | 四类一致 |
| `apps/web/src/lib/w3/session.ts` | `6773b18ff3b266ec444e64336ef275644d78f19fd9b0fc4bb9e091561dc5e98f` | `6773b18ff3b266ec444e64336ef275644d78f19fd9b0fc4bb9e091561dc5e98f` | `6773b18ff3b266ec444e64336ef275644d78f19fd9b0fc4bb9e091561dc5e98f` | 四类一致 |
| `apps/api/src/website/website.dto.ts` | `2d35431db3736c4abdcaf105938ab35cbdfb433dd8a89778ae026d23ea052aa6` | `2d35431db3736c4abdcaf105938ab35cbdfb433dd8a89778ae026d23ea052aa6` | `2d35431db3736c4abdcaf105938ab35cbdfb433dd8a89778ae026d23ea052aa6` | 四类一致 |
| `apps/api/src/website/phase29-final-remediation.integration.test.ts` | `a3d84a17ea92816f104095f3c40e14fb597e8cda990d57a6a3316ea22829656d` | `a3d84a17ea92816f104095f3c40e14fb597e8cda990d57a6a3316ea22829656d` | `a3d84a17ea92816f104095f3c40e14fb597e8cda990d57a6a3316ea22829656d` | 四类一致 |
| `apps/api/src/website/website.service.test.ts` | `dd8e2dfc1fb29882acf42d3b961601f4745ab342a0adc53cb011a0c3f5595527` | `3312a61c4d8fbe5d84ae568994707cbca1dc357cf406d05b55f85809b52b1003` | `3312a61c4d8fbe5d84ae568994707cbca1dc357cf406d05b55f85809b52b1003` | **CRLF/LF 差异**：工作区 CRLF（448 行 / 21,593 B），raw LF（21,145 B）；规范化后与 raw 相同，内容一致，字节不同 |

## 二、当前权威清单（本轮未修改、沿用上一轮的 8 个交付文件）
下表文件本轮未改动，字节哈希沿用上一轮核验值。为完整起见同样列三类哈希；其中多数文件存在工作区 CRLF 与 raw LF 的行尾差异（规范化后内容一致）。

| 文件（仓库相对） | 工作区字节 SHA256 | GitHub raw 字节 SHA256 | 规范化内容 SHA256 | CRLF/LF 标记 |
|---|---|---|---|---|
| `apps/api/src/website/website.service.ts` | `1e14c68f48f588d4e19c224b3e5303390101549148c1438686cd22b348239ba7` | `1e14c68f48f588d4e19c224b3e5303390101549148c1438686cd22b348239ba7` | `1e14c68f48f588d4e19c224b3e5303390101549148c1438686cd22b348239ba7` | 四类一致 |
| `apps/api/src/website/phase29-audit-closure.integration.test.ts` | `19bfc361512af06244f5168db1f6a1da15e47b7a71ac00171e8d583c25a3f6cf` | `3c20c1bd51453420c5edfeb4f2d817b2e49d747dc90fd69867b333d864846fe2` | `3c20c1bd51453420c5edfeb4f2d817b2e49d747dc90fd69867b333d864846fe2` | CRLF/LF 差异，规范化后内容一致 |
| `apps/api/src/website/public-website.service.test.ts` | `b811dec8550b60b8b00fd87ff6d304b10e9a876377b2851fd7e07262ffd2d8d2` | `a9c18c1d23d449153b25b4ddd786d797cf546da30f33e3128af5629b41c1bb8d` | `a9c18c1d23d449153b25b4ddd786d797cf546da30f33e3128af5629b41c1bb8d` | CRLF/LF 差异，规范化后内容一致 |
| `apps/api/src/website/website-w2.service.test.ts` | `23651d4d5886213de3d22a45c41dcfe3e912256aa3799e543b0428e5e52f9f91` | `c3abba26d8830a49ec10ab3e69b0d85f13890d2fca858a38843c063cde2a060a` | `c3abba26d8830a49ec10ab3e69b0d85f13890d2fca858a38843c063cde2a060a` | CRLF/LF 差异，规范化后内容一致 |
| `apps/api/src/common/api-error.ts` | `60ca0d112b316054674fdc4ae1e9eb1bae3f9ace8a5117ac887b0ba718e5e8ba` | `60ca0d112b316054674fdc4ae1e9eb1bae3f9ace8a5117ac887b0ba718e5e8ba` | `60ca0d112b316054674fdc4ae1e9eb1bae3f9ace8a5117ac887b0ba718e5e8ba` | 四类一致（本轮带行数校验复核；首次 502 返回的错误值已弃用） |
| `apps/api/src/website/website.controller.ts` | `5c74e83268e128efd6355b67466507bc0d8f50e1d917919dd4b97bb057b81d08` | `5c74e83268e128efd6355b67466507bc0d8f50e1d917919dd4b97bb057b81d08` | `5c74e83268e128efd6355b67466507bc0d8f50e1d917919dd4b97bb057b81d08` | 四类一致 |
| `apps/web/src/components/w3/TopBar.tsx` | `c43a8cc906445bcbeb8f62bcf58e2b6af11fef9ceb38860c169f7cdb4ca58362` | `c43a8cc906445bcbeb8f62bcf58e2b6af11fef9ceb38860c169f7cdb4ca58362` | `c43a8cc906445bcbeb8f62bcf58e2b6af11fef9ceb38860c169f7cdb4ca58362` | 四类一致 |
| `apps/web/src/lib/w3/__tests__/phase29-save-consistency.test.ts` | `4de53630b81f97c0c9fbb52965b56933d19129a655d947296e857aea86b266d9` | `4de53630b81f97c0c9fbb52965b56933d19129a655d947296e857aea86b266d9` | `4de53630b81f97c0c9fbb52965b56933d19129a655d947296e857aea86b266d9` | 四类一致 |

说明：本地交付副本（`evidence/source/`）字节哈希对本轮 5 个文件与工作区 5/5 一致；本轮未修改文件中若有本地副本与工作区字节不同的，以工作区与 GitHub raw 两列为核验口径，详见 `24_FINAL_SHA256_RECONCILIATION.md`。

## 三、历史基线（旧哈希，非当前值，禁止与新值混用）
以下为本轮修改前记录的旧哈希，仅作变更溯源；当前权威值以第一、二节为准。

| 文件 | 旧工作区字节哈希（历史） | 取代于 |
|---|---|---|
| `apps/web/src/lib/w3/session.ts` | `6dadc2e7e4afae069dcf64f7edaed518730697eb1727336c89eb2779000f90fc` | CORRECTION-003 |
| `apps/api/src/website/website.dto.ts` | `2b7273fc8795d00cc6458f88b3d020379bff44e0cc914924eede8e2995954aad` | CORRECTION-003 |
| `apps/api/src/website/phase29-final-remediation.integration.test.ts` | `ffe01c8a077e54ba419f3f76cdfdc4aab569d0d930d096be055048294a6c0d5f` | CORRECTION-003 |
| `apps/api/src/website/website.service.test.ts` | `9afd66c91e5a2e374d044340ac6b54eee932457af0377626d0212fc9000679bd` | CORRECTION-003 |
| `apps/web/src/lib/w3/api.ts` | （本轮新增交付副本，旧清单未收录） | CORRECTION-003 |

## 四、冻结边界与修改前基线
- 冻结边界（未变）：session.guard `ae4ce7cd…`、platform.guard `1f2cf6c2…`、payment-state-machine `b2eb4b06…`（`evidence/CORR_integrity.log`、`evidence/FR_integrity.log`）。
- 修改前基线取自完整备份 `GCOS_BACKUP_20261212_005258/source_code/`（见 `evidence/fr_before/`）；差异见 `evidence/fr_diffs/`（已规范化换行、去除 CRLF/LF 噪音）。
- 所有源码修改均在安全边界内：无 Migration、无生产、无真实 Provider/资金/身份操作。
- 本任务（DELIVERY-EVIDENCE-FINAL-CLOSURE-004）仅修改交付文档，未改任何源码/测试代码。
