# 18 · 交付源码四类 SHA256 权威清单

整理：2026-12-12T03:20+08:00（TASK_ID `GCOS-PHASE29-FINAL-DOCUMENT-ACCURACY-CLOSURE-005`）
数据来源：现有核验数据 `evidence/FINAL_CLOSURE_hash_truth.tsv`（工作区/本地副本/规范化）+ `evidence/FINAL_CLOSURE_raw_verified.tsv`（带行数校验的权威 GitHub raw）；本轮只读重算复核在工作区完成（`ALL_NORMALIZED_EQ_RAW: True`）。

## 口径定义（四类哈希，禁止混写）
| 列 | 定义 | 来源 |
|---|---|---|
| 工作区字节 SHA256 | `GCOS_WORKSPACE_20261127` 下源码文件**磁盘字节**的 SHA256 | 工作区实文件 |
| 本地交付副本字节 SHA256 | `phase29/evidence/source/` 下副本**磁盘字节**的 SHA256 | 本地副本实文件 |
| GitHub raw 字节 SHA256 | 从 GitHub `main` raw 下载的字节 SHA256（仓库 `core.autocrlf=true` 已把 CRLF 规范化为 LF） | `raw_verified.tsv` 权威值 |
| 规范化内容 SHA256 | 字节 CRLF/CR 统一为 LF 后重算，代表逐行源码内容 | 对字节做换行规范化 |

- **字节一致 ≠ 内容一致**：只有字节列相同才叫字节一致；仅规范化内容列相同叫内容一致，不得写成字节一致。
- 交叉校验结论：13/13 文件满足 `规范化(工作区字节) = 规范化(本地副本字节) = GitHub raw 字节`，即所有字节差异均为 CRLF/LF 行尾差异，内容一致。
- 本清单 13 个文件的四类哈希逐项直接来自上述现有核验数据，未猜测、未复制错误值、未人为制造一致性。

## 一、13 个文件四类哈希（当前权威值）
| 文件 | 工作区字节 SHA256 | 本地交付副本字节 SHA256 | GitHub raw 字节 SHA256 | 规范化内容 SHA256 |
|---|---|---|---|---|
| `apps/api/src/common/api-error.ts` | `60ca0d112b316054674fdc4ae1e9eb1bae3f9ace8a5117ac887b0ba718e5e8ba` | `a3d471da1ecba153720497dc760c16a2019ecac36383609592989d9a0ba831b1` | `60ca0d112b316054674fdc4ae1e9eb1bae3f9ace8a5117ac887b0ba718e5e8ba` | `60ca0d112b316054674fdc4ae1e9eb1bae3f9ace8a5117ac887b0ba718e5e8ba` |
| `apps/api/src/website/phase29-audit-closure.integration.test.ts` | `19bfc361512af06244f5168db1f6a1da15e47b7a71ac00171e8d583c25a3f6cf` | `19bfc361512af06244f5168db1f6a1da15e47b7a71ac00171e8d583c25a3f6cf` | `3c20c1bd51453420c5edfeb4f2d817b2e49d747dc90fd69867b333d864846fe2` | `3c20c1bd51453420c5edfeb4f2d817b2e49d747dc90fd69867b333d864846fe2` |
| `apps/api/src/website/phase29-final-remediation.integration.test.ts` | `a3d84a17ea92816f104095f3c40e14fb597e8cda990d57a6a3316ea22829656d` | `a3d84a17ea92816f104095f3c40e14fb597e8cda990d57a6a3316ea22829656d` | `a3d84a17ea92816f104095f3c40e14fb597e8cda990d57a6a3316ea22829656d` | `a3d84a17ea92816f104095f3c40e14fb597e8cda990d57a6a3316ea22829656d` |
| `apps/api/src/website/public-website.service.test.ts` | `b811dec8550b60b8b00fd87ff6d304b10e9a876377b2851fd7e07262ffd2d8d2` | `b811dec8550b60b8b00fd87ff6d304b10e9a876377b2851fd7e07262ffd2d8d2` | `a9c18c1d23d449153b25b4ddd786d797cf546da30f33e3128af5629b41c1bb8d` | `a9c18c1d23d449153b25b4ddd786d797cf546da30f33e3128af5629b41c1bb8d` |
| `apps/api/src/website/website-w2.service.test.ts` | `23651d4d5886213de3d22a45c41dcfe3e912256aa3799e543b0428e5e52f9f91` | `23651d4d5886213de3d22a45c41dcfe3e912256aa3799e543b0428e5e52f9f91` | `c3abba26d8830a49ec10ab3e69b0d85f13890d2fca858a38843c063cde2a060a` | `c3abba26d8830a49ec10ab3e69b0d85f13890d2fca858a38843c063cde2a060a` |
| `apps/api/src/website/website.controller.ts` | `5c74e83268e128efd6355b67466507bc0d8f50e1d917919dd4b97bb057b81d08` | `b33029dcce7a711a1458068fc381fe51a1cc344631406bed3e9ba622ad9a10c7` | `5c74e83268e128efd6355b67466507bc0d8f50e1d917919dd4b97bb057b81d08` | `5c74e83268e128efd6355b67466507bc0d8f50e1d917919dd4b97bb057b81d08` |
| `apps/api/src/website/website.dto.ts` | `2d35431db3736c4abdcaf105938ab35cbdfb433dd8a89778ae026d23ea052aa6` | `2d35431db3736c4abdcaf105938ab35cbdfb433dd8a89778ae026d23ea052aa6` | `2d35431db3736c4abdcaf105938ab35cbdfb433dd8a89778ae026d23ea052aa6` | `2d35431db3736c4abdcaf105938ab35cbdfb433dd8a89778ae026d23ea052aa6` |
| `apps/api/src/website/website.service.test.ts` | `dd8e2dfc1fb29882acf42d3b961601f4745ab342a0adc53cb011a0c3f5595527` | `dd8e2dfc1fb29882acf42d3b961601f4745ab342a0adc53cb011a0c3f5595527` | `3312a61c4d8fbe5d84ae568994707cbca1dc357cf406d05b55f85809b52b1003` | `3312a61c4d8fbe5d84ae568994707cbca1dc357cf406d05b55f85809b52b1003` |
| `apps/api/src/website/website.service.ts` | `1e14c68f48f588d4e19c224b3e5303390101549148c1438686cd22b348239ba7` | `1e14c68f48f588d4e19c224b3e5303390101549148c1438686cd22b348239ba7` | `1e14c68f48f588d4e19c224b3e5303390101549148c1438686cd22b348239ba7` | `1e14c68f48f588d4e19c224b3e5303390101549148c1438686cd22b348239ba7` |
| `apps/web/src/components/w3/TopBar.tsx` | `c43a8cc906445bcbeb8f62bcf58e2b6af11fef9ceb38860c169f7cdb4ca58362` | `12b3fea6baf1b99e99f2e6cb4cc1653710c4f6528b2d8b225e5aa0cc9caca2e8` | `c43a8cc906445bcbeb8f62bcf58e2b6af11fef9ceb38860c169f7cdb4ca58362` | `c43a8cc906445bcbeb8f62bcf58e2b6af11fef9ceb38860c169f7cdb4ca58362` |
| `apps/web/src/lib/w3/__tests__/phase29-save-consistency.test.ts` | `4de53630b81f97c0c9fbb52965b56933d19129a655d947296e857aea86b266d9` | `6524bfa47085d1aba3146b465478d1c5bf1d842d1367900f019ae7899930ae39` | `4de53630b81f97c0c9fbb52965b56933d19129a655d947296e857aea86b266d9` | `4de53630b81f97c0c9fbb52965b56933d19129a655d947296e857aea86b266d9` |
| `apps/web/src/lib/w3/api.ts` | `bcc7f8b9be6a01b0081c0ea62781e6d0f2b0f666a216342edb9db98333c2acb4` | `bcc7f8b9be6a01b0081c0ea62781e6d0f2b0f666a216342edb9db98333c2acb4` | `bcc7f8b9be6a01b0081c0ea62781e6d0f2b0f666a216342edb9db98333c2acb4` | `bcc7f8b9be6a01b0081c0ea62781e6d0f2b0f666a216342edb9db98333c2acb4` |
| `apps/web/src/lib/w3/session.ts` | `6773b18ff3b266ec444e64336ef275644d78f19fd9b0fc4bb9e091561dc5e98f` | `6773b18ff3b266ec444e64336ef275644d78f19fd9b0fc4bb9e091561dc5e98f` | `6773b18ff3b266ec444e64336ef275644d78f19fd9b0fc4bb9e091561dc5e98f` | `6773b18ff3b266ec444e64336ef275644d78f19fd9b0fc4bb9e091561dc5e98f` |

## 二、字节/内容一致性状态标记（逐文件）
| 文件 | 工作区=本地副本(字节) | 工作区=GitHub raw(字节) | 规范化内容一致 | 说明 |
|---|---|---|---|---|
| `api-error.ts` | ❌ | ✅ | ✅ | 本地副本 CRLF(223)/工作区 LF(0)；本地副本字节不同，内容一致 |
| `phase29-audit-closure.integration.test.ts` | ✅ | ❌ | ✅ | 工作区+本地副本 CRLF(163)/raw LF；raw 字节不同，内容一致 |
| `phase29-final-remediation.integration.test.ts` | ✅ | ✅ | ✅ | 四类字节全一致（LF，本轮修改文件） |
| `public-website.service.test.ts` | ✅ | ❌ | ✅ | 工作区+本地副本 CRLF(414)/raw LF；内容一致 |
| `website-w2.service.test.ts` | ✅ | ❌ | ✅ | 工作区+本地副本 CRLF(276)/raw LF；内容一致 |
| `website.controller.ts` | ❌ | ✅ | ✅ | 本地副本 CRLF(358)/工作区 LF(0)；本地副本字节不同，内容一致 |
| `website.dto.ts` | ✅ | ✅ | ✅ | 四类字节全一致（LF，本轮修改文件） |
| `website.service.test.ts` | ✅ | ❌ | ✅ | 工作区+本地副本 CRLF(448)/raw LF；raw 字节不同，内容一致（本轮 5 文件中字节不同的 1 个） |
| `website.service.ts` | ✅ | ✅ | ✅ | 四类字节全一致（LF） |
| `TopBar.tsx` | ❌ | ✅ | ✅ | 本地副本 CRLF(602)/工作区 LF(0)；本地副本字节不同，内容一致 |
| `phase29-save-consistency.test.ts` | ❌ | ✅ | ✅ | 本地副本 CRLF(144)/工作区 LF(0)；本地副本字节不同，内容一致 |
| `api.ts` | ✅ | ✅ | ✅ | 四类字节全一致（LF，本轮修改文件） |
| `session.ts` | ✅ | ✅ | ✅ | 四类字节全一致（LF，本轮修改文件） |

- **四类字节全一致的文件共 5 个**：final-remediation.test、website.dto.ts、website.service.ts、api.ts、session.ts。
- **本地副本字节 ≠ 工作区字节的文件共 4 个**（任务书点名，已如实标记，未标为"四类一致"）：api-error.ts、website.controller.ts、TopBar.tsx、phase29-save-consistency.test.ts。
- **工作区字节 ≠ GitHub raw 字节的文件共 4 个**：phase29-audit-closure.test、public-website.test、website-w2.test、website.service.test。
- 全部 13 文件规范化内容一致；任何字节差异均为 CRLF/LF 行尾差异，非源码内容差异。

## 三、本轮 5 个修改文件的口径（仅针对这 5 个，不外推到 13 个）
本轮修改/新增文件：`api.ts`、`session.ts`、`website.dto.ts`、`phase29-final-remediation.integration.test.ts`、`website.service.test.ts`。
- 工作区 ↔ 本地交付副本：**字节级 5/5 一致**。
- 工作区 ↔ GitHub raw：**字节级 4/5 一致**（仅 `website.service.test.ts` 字节不同：工作区 CRLF / raw LF）。
- 规范化换行后内容：**5/5 一致**。
- 上述 5/5 与 4/5 **仅限本轮这 5 个文件**，不得外推到全部 13 个文件。13 文件真实四类状态见第一、二节。

## 四、历史基线（HISTORICAL / SUPERSEDED / NOT CURRENT AUTHORITATIVE RESULT）
以下旧哈希仅作变更溯源，不是当前有效结论，禁止与第一节当前权威值混用。

| 文件 | 旧工作区字节哈希（HISTORICAL / SUPERSEDED） | 取代于 |
|---|---|---|
| `apps/web/src/lib/w3/session.ts` | `6dadc2e7e4afae069dcf64f7edaed518730697eb1727336c89eb2779000f90fc` | CORRECTION-003 |
| `apps/api/src/website/website.dto.ts` | `2b7273fc8795d00cc6458f88b3d020379bff44e0cc914924eede8e2995954aad` | CORRECTION-003 |
| `apps/api/src/website/phase29-final-remediation.integration.test.ts` | `ffe01c8a077e54ba419f3f76cdfdc4aab569d0d930d096be055048294a6c0d5f` | CORRECTION-003 |
| `apps/api/src/website/website.service.test.ts` | `9afd66c91e5a2e374d044340ac6b54eee932457af0377626d0212fc9000679bd` | CORRECTION-003 |
| `apps/web/src/lib/w3/api.ts` | （本轮新增交付副本，旧清单未收录） | CORRECTION-003 |

## 五、冻结边界与修改前基线
- 冻结边界（未变）：session.guard `ae4ce7cd…`、platform.guard `1f2cf6c2…`、payment-state-machine `b2eb4b06…`（`evidence/CORR_integrity.log`）。
- 修改前基线取自完整备份 `GCOS_BACKUP_20261212_005258/source_code/`（见 `evidence/fr_before/`）；差异见 `evidence/fr_diffs/`。
- 本任务（`ACCURACY-CLOSURE-005`）仅修改 4 份指定交付文档，未改源码/测试/Migration/数据库，未执行任何测试或业务回归。
