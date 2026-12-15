# evidence 索引（SHA-256）

- 任务：`GCOS-PHASE-E-AUDIT-REMEDIATION-AND-CLOSURE`；生成：2026-12-15（UTC+8），备份完成后更新（23:23）
- 目录：`docs/internal-readiness/phase-e-audit-remediation/evidence/`；共 **41 个文件** = QA 验证证据 37（与 `/e/tmp/remediation_qa/evidence_sha256.txt` 37/37 一致）+ 全量备份日志 3（成功 1 + 失败尝试 2）+ 本索引 `ev_INDEX.md`（不计自身）
- 日志格式：QA 包装日志头部 `EXEC_UTC / END_UTC / GIT_HEAD / WORKDIR / COMMAND / EXIT_CODE / SUMMARY / ARTIFACT`（`GIT_HEAD` 标注基线 `44cbb566…` + 工作区改动未提交，工作区无 `.git`）；`ev_chain_A/B/C/D.log` 为脚本自带格式；`ev_backup*.log` 为 `gcos_backup.py` 原始 stdout/stderr 或 Python traceback
- 口令/secret 在各日志 `COMMAND` 行一律 `<redacted>`

| 文件 | 字节 | SHA-256 | 内容 |
|---|---:|---|---|
| ev_api_build.log | 637 | `d859da48467b63a132b1fd3c2d9b2b125c89d7b8351e231b6579fbdc8588f71f` | A7 API build |
| ev_api_gated_db.log | 26,675 | `4b77740022b7ff638685a2f0bfec9c2be8940c8b2bfdc464bcb94c720e61b285` | B1 DB 门控 122 passed + 2 skipped |
| ev_api_lint.log | 1,304 | `90eeedc1ea18eb94a210a0aeefcf39c492e36b0fd50e850a54b6ad168191d3ba` | A4 API eslint（7 改动文件） |
| ev_api_test_full.log | 25,876 | `09492411981a450b14f7d76f7908044ae201318d5b181c0b5907fcee95fcba64` | A5 API 全量 1269/0/214 |
| ev_api_typecheck.log | 477 | `f71fe212ed8667eb40301bc3d1cd9c08a0ea215ad0e186957cc3bf68d4a52906` | A3 API typecheck |
| ev_api_unified_pg16.log | 1,563 | `525c00dcc35330622d04628aedf4aa3697a89d62d0642a0b15c210f948443d95` | B3 Unified PG16 8/8 PASS |
| ev_browser_home.png | 1,258,335 | `77069d94a2e63f0e52ba8b77868b45ff93314f04b16a182292f608cfdb9a1371` | B5 截图：首页 |
| ev_browser_product.png | 262,890 | `83cb489fe0259c9dac2d20020cd79e4bcdfae2fd5d56ca289683952b4d194470` | B5 截图：商品详情页 |
| ev_browser_store.png | 253,539 | `17f8e30046ece7d71f8192680d57ffe3fa575707d2b9b0db49cf97782e8c3468` | B5 截图：店铺页 |
| ev_browser_tickets.png | 109,304 | `b415851472934df4bdd9831811ac29a894348542b2babf0b168be22b91bb2f37` | B5 截图：买家工单页（NOT_IMPLEMENTED） |
| ev_browser_verify.log | 2,974 | `e638419b0fe2ac36890c8c5c727d13f8f319c661123b1dfa08d7f7ddb7052a49` | B5 浏览器 E2E 18/18 PASS（Edge headless） |
| ev_browser_verify_attempt1_failed.log | 2,781 | `544e71e455aa85f6730ecb2834b9b24ba1ff145b6410fd7b48b36f3d5a278483` | B5 浏览器首次 16P/2F（脚本否定句剥离缺陷，保留） |
| ev_chain_A.log | 5,165 | `dd6665c88371259d9cd2833e4ab459979c91d53e384495a19bddd817cb7262fe` | B4 链路 A 13/13 |
| ev_chain_B.log | 4,384 | `a42a981d1fe9e90c4787e1675b410432a92fe19c9b11c350505603473dfc7a08` | B4 链路 B 15/15 |
| ev_chain_C.log | 2,329 | `ee50a46a5b5946757d60717ad0efb3fc952a66ca4d522a521fb7a5249d7f1259` | B4 链路 C 10/10（Web SSR） |
| ev_chain_D.log | 1,500 | `72b5b2f605d4d3ef8099aca498b929be5dd8418776504fb84885205bd58ec7cb` | B4 链路 D 4/4（API 停服错误态） |
| ev_chain_run_api.log | 567 | `a1cca85ee0426ef0ec8154e70c25d663577dfe47b102d2e90950d66b61f36bd3` | B4 API 启动记录 |
| ev_chain_run_down.log | 505 | `e5541d95c44682b57f779906f4f76b2a00a14c2d812d57d6a11355bc26fba7b8` | B4 停 API 记录 |
| ev_chain_run_web.log | 504 | `035e5bce9b1efce1a0299ffcc70a09f7dd72f5b7fc317c4f2114e05cbcf7696a` | B4 Web 启动记录 |
| ev_chains_result.json | 15,702 | `b54e0a04f954cdcef2ca5f60a4be1f07c0747a61a5417fbfa0baaff230535195` | B4 链路汇总 42/42 |
| ev_cleanup.log | 1,863 | `832b23f9382a6c9ed92da9037684799f0bcaf967bf5dc3bead34d40f328cec52` | B6 进程清理（3103/3104 无监听；PG/Redis 保留） |
| ev_freeze_recheck.log | 4,733 | `0c85caf751acb9ff90e3859bba7ac3255678fab07d91ea98aca78756b4e45a6c` | A10 冻结/迁移/密钥复核 |
| ev_http_currency_negative.log | 4,794 | `1e0bad4bbbfc2a4ca07baa0ad0f6b5a6a441c1b86165bfbc068f9a313cf2c1c6` | B4b HTTP 币种负向 18/18 PASS |
| ev_http_fee_snapshot_surface.log | 3,073 | `03a3f09399762f7a3f59038cc99917b746690926470feb70c5b8383ca860489b` | B4c FeeSnapshot 无 HTTP 面 5/5 404 |
| ev_pg16_catalog.log | 5,091 | `f7aa0f02e388d4d2bc00f481a353f346b993a8aee893b9fee1e8a719378f8a89` | B2 RLS catalog 角色/策略/授权/42501 |
| ev_pg16_rls.log | 4,821 | `0e4c648eb52e70510a7fb63abaf1ebba130810882600f7a5aa535a036861371b` | B2 FeeSnapshot PG16 RLS 12/12 PASS |
| ev_pnpm_audit.log | 340,588 | `ac6a4fde65aca5729f1148ff2444767fabb116e157a78a812628c74f364df18e` | A9 pnpm audit（60 advisories，未修） |
| ev_regression_static.log | 12,557 | `4bcd6168890401cf6e27381279c450cf63e14216982cf4adfe562ac632fecc2e` | A8 静态回归 31 PASS/0 FAIL + 附加 a–d |
| ev_runtime_api_3103.log | 72,384 | `5e2ed529f0b525f9d3b3403c6e2446bd73ee873c365ce93991150708645b4bfa` | B4 API 运行日志（:3103） |
| ev_runtime_web_3104.log | 144 | `a2c00790181eab3a57df1b0156e84e73d19128ec47f587ef3beefc59bf48c0ec` | B4 Web 运行日志（:3104） |
| ev_shared_build.log | 582 | `fb83185901d870844f13dd0ad6d38c1a280fd44d8225c7702fc2b6ac9cb225b2` | A1 shared build |
| ev_shared_test.log | 1,572 | `37459ad1f17ca8cd7acc3a78b9dee8fff745c293cbb36891d4102b6d9a22fec2` | A2 shared test 81 passed |
| ev_web_build.log | 9,758 | `a9aab3017693d54e9b22a178d1bfa5ac7c541bdece3b94bf7bf8e7a28a76925e` | A6 Web build（BUILD_ID YjtybxmTOFcJH_anbx-R7） |
| ev_web_build_attempt1_failed.log | 487 | `6e2c0d00fd12d7d76fcf794e7ddd0f118f1d4df75c0b0adcde94d0b9149fab97` | A6 Web build 首次失败（sandbox 批量删除阈值，保留） |
| ev_web_lint.log | 446 | `03adbd18e4435cf99cb84fb5eaa0f36762c71052ea6aee9e91959ad32823cc4c` | A6 Web lint |
| ev_web_test.log | 2,835 | `e03bdff04bdc193a14aaa0a9e9753b3ac27688a24a391ca7378a75347f77f245` | A6 Web test 181 passed |
| ev_web_typecheck.log | 442 | `48248520dbb38bbfa222be1ff825780922b318cfa591f26826274c1dec12294c` | A6 Web typecheck |
| ev_backup.log | 1,237 | `7f93f898b8a22571f941b28c5b480c52e11eefed697149965c53d7966e57f23d` | 全量备份成功日志（GCOS_BACKUP_20261215_212340：106,174 文件 / 27,146,882,962 B / 21 zip / CRC PASS / restore sample 12/12 PASS） |
| ev_backup_attempt1_failed.log | 1,349 | `10a662e0032db800a99ff515f9885b029daeb03e1fde859be81a6d0140eb7d3d` | 全量备份第 1 次尝试失败日志（2026-12-15 20:17:47 启动，21:04 复制阶段 FileNotFoundError；保留） |
| ev_backup_attempt2_failed.log | 1,349 | `10a662e0032db800a99ff515f9885b029daeb03e1fde859be81a6d0140eb7d3d` | 全量备份第 2 次尝试失败日志（2026-12-15 21:10:41 启动，21:16 同因失败；保留） |

- 说明：`ev_backup*.log` 为 CRLF 行尾原始字节；其余 37 个 QA 文件中 24 个 `ev_*.log` 亦为 CRLF 原始字节（仓库内按字节精确存储，见 `07_FINAL_STATUS.md` §4.1 提交 3）。
- 性质：仅为实测事实；SKIP 不计 PASS；未做渗透测试；最终结论由 ChatGPT 独立复核确定。
