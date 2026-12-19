# F-QA D14 · 19 项差异逐项定性表（3.4 硬性要求）

- 生成：`qa-lead` 独立复算（`scripts/phase36-qa-d14-diff19.py`，日志 `36_d14_diff19_counts_independent.log`）
- 口径差：metadata `includedFiles=58885` vs SOURCE/CURRENT TSV `58866` 数据行 = **19 项**
- 独立复算结果：`current_included_minus_tsv = 19`，`tsv_minus_current_included = 0`（无遗漏、无多余清单行）
- 这 19 项全部是 `node_modules/.pnpm/` 下的可再生依赖文件（1 个 `@aws-sdk` 的 `.d.ts` + 18 个 `next@15.5.29` 的 `react-server-dom-*` 编译产物），为备份捕获点 `2026-12-14T05:25:27+08:00` 之后、各组启动 `next dev`/`vitest` 时新落到 CURRENT 的依赖文件，尚未进入权威清单。

| # | 完整相对路径（截断显示前缀 `node_modules/.pnpm/`） | 文件类型 | 纳入统计(metadata included) | 未进 TSV 的真实原因 | 排除项 | 影响备份完整性 | 最终判断 |
|---:|---|---|:---:|---|:---:|:---:|---|
| 1 | `@aws-sdk+middleware-sdk-s3@3.972.91/node_modules/@aws-sdk/middleware-sdk-s3/dist-types/ts3.4/submodules/s3-control/middleware-host-prefix-deduplication/hostPrefixDeduplicationMiddleware.d.ts` (368B) | 依赖类型声明 `.d.ts` | 是 | 捕获点后新落 CURRENT，权威清单已冻结；可再生 | 否 | 否 | 合法差异 |
| 2 | `next@15.5.29_.../cjs/react-server-dom-turbopack-client.browser.development.js` (173592B) | 依赖编译产物 | 是 | 同上（next dev 生成） | 否 | 否 | 合法差异 |
| 3 | `.../react-server-dom-turbopack-client.browser.production.js` (62159B) | 依赖编译产物 | 是 | 同上 | 否 | 否 | 合法差异 |
| 4 | `.../react-server-dom-turbopack-client.edge.development.js` (172257B) | 依赖编译产物 | 是 | 同上 | 否 | 否 | 合法差异 |
| 5 | `.../react-server-dom-turbopack-client.edge.production.js` (68447B) | 依赖编译产物 | 是 | 同上 | 否 | 否 | 合法差异 |
| 6 | `.../react-server-dom-turbopack-client.node.development.js` (177442B) | 依赖编译产物 | 是 | 同上 | 否 | 否 | 合法差异 |
| 7 | `.../react-server-dom-turbopack-client.node.production.js` (72605B) | 依赖编译产物 | 是 | 同上 | 否 | 否 | 合法差异 |
| 8 | `.../react-server-dom-turbopack-server.browser.development.js` (212612B) | 依赖编译产物 | 是 | 同上 | 否 | 否 | 合法差异 |
| 9 | `.../react-server-dom-turbopack-server.browser.production.js` (119464B) | 依赖编译产物 | 是 | 同上 | 否 | 否 | 合法差异 |
| 10 | `.../react-server-dom-turbopack-server.edge.development.js` (217509B) | 依赖编译产物 | 是 | 同上 | 否 | 否 | 合法差异 |
| 11 | `.../react-server-dom-turbopack-server.edge.production.js` (121449B) | 依赖编译产物 | 是 | 同上 | 否 | 否 | 合法差异 |
| 12 | `.../react-server-dom-turbopack-server.node.development.js` (246094B) | 依赖编译产物 | 是 | 同上 | 否 | 否 | 合法差异 |
| 13 | `.../react-server-dom-turbopack-server.node.production.js` (129370B) | 依赖编译产物 | 是 | 同上 | 否 | 否 | 合法差异 |
| 14 | `react-server-dom-webpack-experimental/cjs/react-server-dom-webpack-client.browser.development.js` (174319B) | 依赖编译产物 | 是 | 同上 | 否 | 否 | 合法差异 |
| 15 | `.../react-server-dom-webpack-client.node.unbundled.development.js` (171906B) | 依赖编译产物 | 是 | 同上 | 否 | 否 | 合法差异 |
| 16 | `.../react-server-dom-webpack-client.node.unbundled.production.js` (68076B) | 依赖编译产物 | 是 | 同上 | 否 | 否 | 合法差异 |
| 17 | `.../react-server-dom-webpack-server.browser.development.js` (213192B) | 依赖编译产物 | 是 | 同上 | 否 | 否 | 合法差异 |
| 18 | `.../react-server-dom-webpack-server.node.unbundled.development.js` (220675B) | 依赖编译产物 | 是 | 同上 | 否 | 否 | 合法差异 |
| 19 | `.../react-server-dom-webpack-server.node.unbundled.production.js` (107422B) | 依赖编译产物 | 是 | 同上 | 否 | 否 | 合法差异 |

> 完整 26 位 ULID 版本化路径与字节数见 `36_d14_diff19_counts_independent.log` 的 `CANDIDATE` 行（逐项原样输出，未截断）；与 `E_SECURITY_RELIABILITY/evidence/phase36_fullsync_post/POST_RESCAN_DIFF.tsv` 的 19 `REMOVED_IN_E` 行一致（QA 独立核验：19/19 相对路径匹配）。

**判定**：19 项均为捕获点后新落 CURRENT 的可再生依赖（node_modules/.pnpm），未进权威清单但也不影响权威 58866 路径的 0 漂移、不影响 35/35 恢复、不属于 44 keyFiles。属合法统计口径时点差，非备份完整性缺陷。
