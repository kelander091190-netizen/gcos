# 0001–0022 注册完整性核对表

**任务：** `GCOS-MIGRATION-LEDGER-ROUNDTRIP-INDEPENDENT-AUDIT-001`  
**性质：** 独立只读；本轮未连接数据库。  
**说明：** SHA-256 由当前工作区文件重新计算；`CONTROL_SEED` 为冻结控制文件注册值，`RUNTIME_HARNESS_COMPUTED` 为运行时 harness 以文件哈希注册。既有 DB 只读 PASS 仅作为交叉证据。

| # | migration_id | UP step / SHA | DOWN step / SHA | 注册来源 | 文件 SHA 核对 |
|---:|---|---|---|---|---|
| 1 | `0001_auth_tenant` | `1` / `fd4dbfb266618d08f238768fd93e2a5a3085a9daccd44870766d54763ddaa87d` | `999` / `66a16bb0e6f2f2aa713ffeff9f6f828c05596222cde77255ca97de871165cab2` | CONTROL_SEED | PASS |
| 2 | `0002_store` | `2` / `2994cefbdca18b46d3ce67832467650b0477e8c88ec9cb9fa603bb67a30513fa` | `998` / `d5aebc5ad1d657ab66afa85413b37ab39fbab39bdcbcc51c7cfc84f4b3625498` | CONTROL_SEED | PASS |
| 3 | `0003_file_object` | `3` / `23a787ba88f583462a000dcafffd73ba23ee346ffd2258eebecd2e9c2195d3e4` | `997` / `92789014b13e5c62fb4a7995d6f96cdcaff9a62a47a12b252bc597c913bd483f` | CONTROL_SEED | PASS |
| 4 | `0004_product` | `4` / `2596fa964faf4b0fb5edcd04f336cf8ed51b5c6371d9c956343032578e4f88b9` | `996` / `0b109ff7236116ac1c7e409293a7c05d8de15ff301402e4c2cf2013bcd176a2f` | CONTROL_SEED | PASS |
| 5 | `0005_file_scan_security` | `5` / `b0efde0d4096140202e0b2422e87217f592e142fec4adf91d3f358d481b74a87` | `995` / `9263cd42a69347db774dfd248a0c759c31ac34ba317a616c425fb279a635adb9` | CONTROL_SEED | PASS |
| 6 | `0006_orders_delivery` | `6` / `365d2cd457651b010144b277386de813ffd3dc17ea54107fbb98783a7f9b8627` | `994` / `f69d6f4ffed0db7760575ce27e695c4af8db9b9e4bbb8506e997c019fb60e01b` | CONTROL_SEED | PASS |
| 7 | `0007_platform_admin` | `7` / `75a1453a8e9aea157db1ce5775fecd5e5f7b7a99e71a03da1bdee36e059b1cb7` | `993` / `b429ab36f896f135c767db363fd930ec658878ca451d5ee4d9a0c1d3f0b54a8a` | CONTROL_SEED | PASS |
| 8 | `0008_platform_owner_uniqueness` | `8` / `d9c9cb2e04bb38c0ad444811486764077257195dbe42929e11b5c1b60abfbd3c` | `992` / `c57fe146fd920981aa76cd8c804cdc99acde5489c49999d5a45122877e32cb35` | CONTROL_SEED | PASS |
| 9 | `0009_platform_owner_lifecycle` | `9` / `e2a6ef128204c5c8f56d00c06e8643d72a1ecee5a746067d8735c1e7158b4bc0` | `991` / `d42225d93c939fa92b6c3530b04427f00ec664f76037f56dbde36aec37b9eb4e` | CONTROL_SEED | PASS |
| 10 | `0010_platform_owner_audit_identity` | `10` / `b6f19c05a0fa9ce7d2dcf0f452ba971945a8499045860fc5d971c617363a4e94` | `990` / `3e52329b74deae842161b1bd3e000266386b270ed772f0e82baa1d7e3e2a60c9` | CONTROL_SEED | PASS |
| 11 | `0011_website_builder` | `11` / `fd61bcbdbc18ead55020ab8b138b2903cb347d6b1e4bda97e52d012f3ce0404d` | `989` / `25e944d7cb42fb4b40cee1f57bfee4a115789d628785c3322e8257f49c18ce3c` | CONTROL_SEED | PASS |
| 12 | `0012_website_public_index_acl` | `12` / `4d650c99122e12cf93d68b5980f55e90bf8ded4344a3fb09f7588b9ff29e8e51` | `988` / `a099b2d237982a388d60f1ade97c02bfea8f99274332a58873eb1a0c9f702069` | CONTROL_SEED | PASS |
| 13 | `0013_quote_access_write.patch` | `14` / `08f2669ee6204d9140942a4bd21c37f898fe8dd089b4ff66d4a0b95c85b8c5e4` | `986` / `a45f498a5eecee3d628367ad6396421f094b1976550d5204a4727112484c2334` | CONTROL_SEED | PASS |
| 14 | `0013_quote_fee` | `13` / `a7ef1228d135921c3e29a0c80943c4cccb227e9e21471b978cef46f87adcc0bb` | `987` / `0c8c073e11f14b363a2d94b9344bbd015ae08e31d0c75fb9d7727a7e1ef9cdb0` | CONTROL_SEED | PASS |
| 15 | `0014_cart` | `16` / `5c8291cb0306d136f3ed08c6e4f344edf120cf3309663e13a487b0b4732bcf97` | `984` / `16265935cceb37adb82d094e03623a95bd8c01ba8a5ba09f5ff39b518871f6e4` | CONTROL_SEED | PASS |
| 16 | `0014a_cart_guard_fix` | `15` / `adf51a9315632572a972bc9117f046600fa8ec76905522a17c694d9c597bafed` | `985` / `101d71f3e476ed7561280288ff877b170ed1057c9a7a823a014b9c45e71b8107` | CONTROL_SEED | PASS |
| 17 | `0015_security_definer_owner_hardening` | `17` / `9ee0c37a776ed9eb1c6dc623adb2ac185cc8f131046d89a57a8574e7d1c1e6e7` | `983` / `0f6f07ac9bb429491ce9814ea3ccb5eed23434358c10b54789cba9da18920699` | CONTROL_SEED | PASS |
| 18 | `0016_buyer_session` | `18` / `41a2f811418e616d86cb94fb54bf02c1df70abea493a3dc7bafdcb5ab3ef4bdf` | `978` / `bd63b2d9faa8218122fb4f59eefab98fc677431b8a07a9d0dac00dd3454cc591` | RUNTIME_HARNESS_COMPUTED | PASS |
| 19 | `0017_buyer_identity` | `19` / `a4e0e08ae574f045a668c0425ff8b6134f3ddf2aab12946ae7e598c4d904ae4b` | `979` / `3b3403b295abe5a43ce225b10065c056fad416b7b05367e9b59390fd6000b28f` | RUNTIME_HARNESS_COMPUTED | PASS |
| 20 | `0018_quote_line` | `20` / `a3c072d5a58112d4c4409fa79371803a1bb626bcb35b1373d788c93cc06bc6ec` | `980` / `cdb24b4e7c69e5dc5ecd1f869154b0c43353a6049713b04778426a2807d1d0f7` | RUNTIME_HARNESS_COMPUTED | PASS |
| 21 | `0019_checkout_attempt` | `21` / `50cae28d27629e8c1966a2460e298c058f392e746c5614ff222255b98cf1b7fe` | `981` / `5ed646677547e12f0051fa93e3aae278f4bfa8064b31a902837601fde52d15b2` | RUNTIME_HARNESS_COMPUTED | PASS |
| 22 | `0020_guest_order_trust_anchor` | `22` / `945e78d0e445ae7d9633da60dda3a2ff9055b6790a9c8fa9b4d10b6d9c6a891a` | `982` / `bd520bb6f8e5d150a60f65108e30d8c131892e395f9f1ca89ccd110a69dc813d` | RUNTIME_HARNESS_COMPUTED | PASS |
| 23 | `0021_order_fulfillment_bridge` | `23` / `165caaa94ca5971cdd0c4b71fb8534d1a924b3e1a383691c1296c36af7e2b4fb` | `977` / `e6e97ff8c660d7cde469304ce7fc2ec9e1ac64f1ba61c99d6734593ef3a711cd` | RUNTIME_HARNESS_COMPUTED | PASS |
| 24 | `0022_bridge_quote_optional` | `24` / `aaacdd92ff372742b0cebd8b523692062ec606e709716bf1fc790d175c464e78` | `976` / `0a2c534a845e33ab3b6006ff3ab6be6bc5e21cf9944b919b6b9fe1e43254a7c5` | RUNTIME_HARNESS_COMPUTED | PASS |

## 汇总

- 注册行：48
- migration_id：24
- 冻结控制 seed 行：34（0001–0015）
- 运行时 harness 行：14（0016–0022）
- 当前磁盘文件 SHA-256：48/48 与所列注册值一致。
- 完整性结论：文件级一致；但注册来源分裂，且本轮未新增真实数据库注册查询。

机器可读完整明细见 `REGISTRATION_COMPLETENESS_0001_0022_FINAL.csv`。
