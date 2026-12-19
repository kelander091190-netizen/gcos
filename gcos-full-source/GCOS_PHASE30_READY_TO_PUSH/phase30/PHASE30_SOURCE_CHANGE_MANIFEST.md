# GCOS Phase30 源码变更清单（逐文件 SHA-256）

- TASK_ID: `GCOS-PHASE30-W3-CREATOR-BUILDER-FULL-PRODUCTIZATION-001`
- 比对基线: `PHASE30_PRE_IMPL_SOURCE_HASH_MANIFEST.tsv`（实施前，5699 文件）
- 比对方法: 当前工作区逐文件 SHA-256 与基线清单比对；CRLF 已规范化
- 结果: 修改 19 文件，新增 7 文件，无删除、无缺失（checked=5699 / missing=0 / changed=19）
- 说明: 下列哈希为当前工作区最终字节级 SHA-256；构建临时 distDir 与归档目录不计入

## A. 修改文件（19）

| # | 相对路径 | 实施前 SHA-256 | 最终 SHA-256 | 归属 |
|---|---|---|---|---|
| 1 | `apps/api/src/website/phase29-audit-closure.integration.test.ts` | 19bfc361512af06244f5168db1f6a1da15e47b7a71ac00171e8d583c25a3f6cf | 054cc09e11c055e1bd27bea8529cab3b2675f711eb1d57a1a876ccf1e91a37c0 | lint fix |
| 2 | `apps/api/src/website/phase29-final-remediation.integration.test.ts` | a3d84a17ea92816f104095f3c40e14fb597e8cda990d57a6a3316ea22829656d | d077f00a359d3d7f1e0a8648f2ac82a984b0e701f3b174473938ef519a4e750a | lint fix |
| 3 | `apps/api/src/website/public-website.service.test.ts` | b811dec8550b60b8b00fd87ff6d304b10e9a876377b2851fd7e07262ffd2d8d2 | 841e33d47ef9bc7b4e3ec4bf72e39b743fba3e2bfc8e8499c5b634d62b3271d3 | lint fix |
| 4 | `apps/api/src/website/website.dto.test.ts` | 31bce1c48ac89ada5b1bcc6bdc42c711e4d85fa2f6db3b3691c2033b5851c38d | 8115bbf1a1864f91b6772d37ef451fbc23b3d62d1f24443ff1df09789e2e6019 | DTO contract |
| 5 | `apps/api/src/website/website.service.test.ts` | dd8e2dfc1fb29882acf42d3b961601f4745ab342a0adc53cb011a0c3f5595527 | ba0816bff9544a069778619bd18a583762ba831473a81dcdaf4cf643213220bc | lint fix |
| 6 | `apps/api/src/website/website-w2.service.test.ts` | 23651d4d5886213de3d22a45c41dcfe3e912256aa3799e543b0428e5e52f9f91 | 547051908a758da560c7803c12ed7a5c23d18c672fbf338f2559116367c51ba2 | lint fix |
| 7 | `apps/web/src/app/dashboard/website/editor/[pageId]/publish/page.tsx` | fb9b067ed0e8f37ac0dec6644b3559c966d17ba2d2a7bab446e707884e5711eb | 902759e391452e3bd2b97e525c3e9bdff62b4f7678697a7970981f21461ee213 | 30.1 |
| 8 | `apps/web/src/app/dashboard/website/editor/[pageId]/versions/page.tsx` | 9c56d8252c455d6856eb3eff2cce9037ab33fe22a031b87e3f2dbb9ce16bac3a | 70bd28f96f6820052b1fe9592e7a148f1cb7698434fbbe156887f5e2125c49c6 | 30.1 |
| 9 | `apps/web/src/app/dashboard/website/templates/page.tsx` | 6725cad45fbce3621c474ec32a9f18d1efda452790b6750db2c3954c107f55f6 | 722609292ae0183bf2985e08b9d5a685cf49579188c48ceb535f0d6ad72dfae4 | 30.5 |
| 10 | `apps/web/src/components/w3/Canvas.tsx` | b9bc83cececdc3db22271e39c5d94c710a5ceeefc378fa6dece7124d31e58b1f | 6553f2d35337ada5e20b1aa3fde2a73a1ec9e2a561382f63aff3d56a2ec6a4bd | 30.4 |
| 11 | `apps/web/src/components/w3/EditorApp.tsx` | 0608a80b714d3f2faa75fbc5410436552647554efa4de3008569ecb63d7d4b17 | 3db5886cba9f2da4f85c978df77e8b7c50997bbee8c05b481a13e0bdfdd419d7 | 30.4 |
| 12 | `apps/web/src/components/w3/LeftPanels.tsx` | be6c0668ba34597492e5803fe6088a0c1cb346374201013d49d3cc478b2dd680 | 7321f9547c200949d563b363d5fb5f9e9c5521ef6519a64d0968d16735120d0c | 30.4 |
| 13 | `apps/web/src/components/w3/TopBar.tsx` | c43a8cc906445bcbeb8f62bcf58e2b6af11fef9ceb38860c169f7cdb4ca58362 | 1bf98be3e47c3f670dc5fe72c6f00a56e7944d44041c032ff3385bc9d108e0b4 | 30.1/30.4 |
| 14 | `apps/web/src/lib/api-endpoints.ts` | fc28e4666b28eb74f8c925bda64bf2bd33fe186dc492309acd7ea2907ee33383 | 0917a8732856d1d0aa0ac5dee9a207104f038b1cce36872730c9b739f8425794 | 30.1 |
| 15 | `apps/web/src/lib/use-real-list.ts` | bdea794417a04c85c483b4580bf60a22f44a679b57984477aadd4c89810b5fce | 140e0a8360b8a2ddfd9f27e3a2b59ea752b9be0e44128f801c263fb75cc763eb | E2E 缺陷修复 |
| 16 | `apps/web/src/lib/w3/api.ts` | bcc7f8b9be6a01b0081c0ea62781e6d0f2b0f666a216342edb9db98333c2acb4 | ddcd326dd58cf7258dd0effe252de0199c8df97fd7666d579aa4ff1b040beb15 | 30.1 |
| 17 | `apps/web/src/lib/w3/release-view.ts` | 10e26b219179f18f650fd980a4ca07ba02c288234f03aab6ef53101a6091f9cd | 7e082170ec72b0e4e7f164190aa2292c8208e2d6c3e564f32813cfa081f753f8 | 30.1 缺陷修复 |
| 18 | `apps/web/src/lib/w3/session.ts` | 6773b18ff3b266ec444e64336ef275644d78f19fd9b0fc4bb9e091561dc5e98f | 04741ca3592db78b1684d40c3d9b58fb9dad6728e053cb17051be53ee866a1fa | 30.4 |
| 19 | `apps/web/src/lib/w3/tree.ts` | d7ee2210eccd5f4b7123cdaa2d9d89b618dec56512d82a38d2319b680083d03f | 5ce14e39d08bbbf9762f2dc1019e22e0ab30dc9b3b9ea5a5c85bc351a7da8e67 | 30.4 |

## B. 新增文件（7）

| # | 相对路径 | SHA-256 | 归属 |
|---|---|---|---|
| 1 | `apps/web/src/lib/w3/api-endpoints.ts` | 04637b85767780ab98d0c60a82f87cc21f0e53cf7b29226f197a9858b8161216 | 30.5 端点映射 |
| 2 | `apps/web/src/lib/w3/template-view.ts` | 622d6e2888cd1cc67e164155756ee4e0ba08126d07744f43391c6615f13da914 | 30.5 |
| 3 | `apps/web/src/lib/w3/__tests__/phase30-block-runtime.test.ts` | eab88e1485e93ed828e998645c963a4e2e1d3eb6596c427c11edfee8163f9d19 | 30.2 |
| 4 | `apps/web/src/lib/w3/__tests__/phase30-release-preview.test.ts` | 066d2b729f7e65bc9fb2e1eb742d2eab6d15303450dd782e6be61c95cebea7d0 | 30.1 回归 |
| 5 | `apps/web/src/lib/w3/__tests__/phase30-template-center.test.ts` | 7728d50db3d01b6989727b8a629a54e6591702fd40a99ae9a4a3357ce5d9c81b | 30.5 |
| 6 | `apps/web/src/lib/w3/__tests__/phase30-visual-editing.test.ts` | 71b6b1772bd7f3ced02f4c2ed721686de552b669583c9fc08e7cfe015e53d4e1 | 30.4 |
| 7 | `scripts/phase30-browser-e2e.mjs` | 4f7469d0a7d55962d00d65a85c956ab5b50f2246f6966502696df58562c4a52a | 30.3 E2E harness |

## C. 冻结边界核验

三冻结文件未变（与实施前基线一致）：
- `apps/api/src/auth/session.guard.ts` — `ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de`
- `apps/api/src/platform/platform.guard.ts` — `1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81`
- `packages/contracts/src/payment-state-machine.ts` — `b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9`

未修改 `payment.ts` / `webhook.ts` / `amount.ts`，未改 0006/0013/0014/finalize 签名、intent 白名单与退款语义，`fact.to` 唯一履约出口未变。

## D. 构建副作用清理

`apps/web/tsconfig.json` 与 `apps/web/next-env.d.ts` 曾因 next dev/build 被自动写入临时 distDir 引用，已从 `<BACKUP_ROOT>\CURRENT` 恢复基线：
- `tsconfig.json` = `da35e9251e71115888c0a9b93e85c055466b8988a70243780018730e2001e3bf`
- `next-env.d.ts` = `85ae5aee75f011967cf2d25cbc342f62d69314e9d925f7f4aa3456fc2cffcca6`
