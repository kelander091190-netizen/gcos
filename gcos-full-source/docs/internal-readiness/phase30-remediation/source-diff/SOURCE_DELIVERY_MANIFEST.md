# Phase30 补正源码交付清单

生成时间：2026-12-12T17:22:01
文件数：30
源码权威源：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
补正前基线：`docs/internal-readiness/phase30-remediation/_baseline/`
补正后源码：`docs/internal-readiness/phase30-remediation/source-final/`
补丁：`docs/internal-readiness/phase30-remediation/source-diff/phase30-to-remediation.patch`
逐文件 SHA256：`docs/internal-readiness/phase30-remediation/source-diff/SOURCE_FINAL_SHA256.csv`

## 逐文件

| # | 路径 | SHA256 | 字节 | 行数 |
|---:|---|---:|---:|---:|
| 1 | `apps/api/src/website/phase29-audit-closure.integration.test.ts` | `054cc09e11c055e1bd27bea8529cab3b2675f711eb1d57a1a876ccf1e91a37c0` | 8747 | 164 |
| 2 | `apps/api/src/website/phase29-final-remediation.integration.test.ts` | `d077f00a359d3d7f1e0a8648f2ac82a984b0e701f3b174473938ef519a4e750a` | 15278 | 282 |
| 3 | `apps/api/src/website/public-website.service.test.ts` | `841e33d47ef9bc7b4e3ec4bf72e39b743fba3e2bfc8e8499c5b634d62b3271d3` | 18320 | 414 |
| 4 | `apps/api/src/website/website-w2.service.test.ts` | `547051908a758da560c7803c12ed7a5c23d18c672fbf338f2559116367c51ba2` | 11334 | 276 |
| 5 | `apps/api/src/website/website.dto.test.ts` | `8115bbf1a1864f91b6772d37ef451fbc23b3d62d1f24443ff1df09789e2e6019` | 3176 | 90 |
| 6 | `apps/api/src/website/website.service.test.ts` | `ba0816bff9544a069778619bd18a583762ba831473a81dcdaf4cf643213220bc` | 21774 | 450 |
| 7 | `apps/web/src/app/dashboard/website/editor/[pageId]/publish/page.tsx` | `902759e391452e3bd2b97e525c3e9bdff62b4f7678697a7970981f21461ee213` | 16017 | 346 |
| 8 | `apps/web/src/app/dashboard/website/editor/[pageId]/versions/page.tsx` | `70bd28f96f6820052b1fe9592e7a148f1cb7698434fbbe156887f5e2125c49c6` | 17310 | 373 |
| 9 | `apps/web/src/app/dashboard/website/templates/page.tsx` | `722609292ae0183bf2985e08b9d5a685cf49579188c48ceb535f0d6ad72dfae4` | 20590 | 463 |
| 10 | `apps/web/src/components/w3/Canvas.tsx` | `99c8564cbbbf6463446d430defb2c716bcf19788fc35b622f80d047793af19d3` | 28397 | 764 |
| 11 | `apps/web/src/components/w3/EditorApp.tsx` | `06147b39a65520eb39032e428542d39ff900fa8763503995814effe3117c3851` | 15727 | 396 |
| 12 | `apps/web/src/components/w3/LeftPanels.tsx` | `7321f9547c200949d563b363d5fb5f9e9c5521ef6519a64d0968d16735120d0c` | 59405 | 1308 |
| 13 | `apps/web/src/components/w3/TopBar.tsx` | `1bf98be3e47c3f670dc5fe72c6f00a56e7944d44041c032ff3385bc9d108e0b4` | 25334 | 607 |
| 14 | `apps/web/src/lib/api-endpoints.ts` | `0917a8732856d1d0aa0ac5dee9a207104f038b1cce36872730c9b739f8425794` | 61457 | 630 |
| 15 | `apps/web/src/lib/use-real-list.ts` | `140e0a8360b8a2ddfd9f27e3a2b59ea752b9be0e44128f801c263fb75cc763eb` | 2162 | 73 |
| 16 | `apps/web/src/lib/w3/api.ts` | `ddcd326dd58cf7258dd0effe252de0199c8df97fd7666d579aa4ff1b040beb15` | 23176 | 632 |
| 17 | `apps/web/src/lib/w3/release-view.ts` | `7e082170ec72b0e4e7f164190aa2292c8208e2d6c3e564f32813cfa081f753f8` | 8385 | 247 |
| 18 | `apps/web/src/lib/w3/session.ts` | `90bb589e565073301ad1b39550e61e01a643e4a024367298a3941f43f3bcc361` | 63607 | 1566 |
| 19 | `apps/web/src/lib/w3/tree.ts` | `ee1c0052ddcbe677e439d5bf6cdc60896a502ae6a55c742c47a391155a042ce1` | 16602 | 461 |
| 20 | `apps/web/src/lib/w3/__tests__/phase30-block-runtime.test.ts` | `cf693455acfaad2bba93c11018b397666727ff2aef1986aa42e6ff788fe73807` | 5288 | 150 |
| 21 | `apps/web/src/lib/w3/__tests__/phase30-release-preview.test.ts` | `066d2b729f7e65bc9fb2e1eb742d2eab6d15303450dd782e6be61c95cebea7d0` | 2655 | 71 |
| 22 | `apps/web/src/lib/w3/__tests__/phase30-template-center.test.ts` | `7728d50db3d01b6989727b8a629a54e6591702fd40a99ae9a4a3357ce5d9c81b` | 3606 | 90 |
| 23 | `apps/web/src/lib/w3/__tests__/phase30-visual-editing.test.ts` | `e0391f42c1fbf6ac17b42d42b0617e766c2082145924ce0581dfdb003b395627` | 5042 | 121 |
| 24 | `apps/web/src/lib/w3/api-endpoints.ts` | `04637b85767780ab98d0c60a82f87cc21f0e53cf7b29226f197a9858b8161216` | 783 | 16 |
| 25 | `apps/web/src/lib/w3/template-view.ts` | `622d6e2888cd1cc67e164155756ee4e0ba08126d07744f43391c6615f13da914` | 10398 | 306 |
| 26 | `scripts/phase30-browser-e2e.mjs` | `40c8f21bebd535d76a52d4dfad86d4ce998607cf78017108a95568ed0c0ca3e0` | 121412 | 3125 |
| 27 | `apps/web/src/components/w3/Inspector.tsx` | `8820ad07a35e6ccf9f125f443bffcb0991a7ccce0b3ee621db252cf85a8f4116` | 37126 | 948 |
| 28 | `apps/web/src/lib/w3/registry.ts` | `1712364638ffe9c6306f5c61c7a39c2f94f543d6093cde5f671de6e627017edd` | 28048 | 781 |
| 29 | `apps/web/src/lib/w3/render.tsx` | `25298fd4e4651ddc6354a35aa4c35fc3c2e59acde25789d674c91cedc74804da` | 44045 | 1097 |
| 30 | `apps/web/src/lib/w3/validate.ts` | `30c8c23bc5fd58367454ce1dba68fd10b276158099c35b2ec87eafb505479075` | 15776 | 411 |
