# GCOS Migration Execution Ledger V2

**Authority:** `SUCCESSOR_V2` under `DR-MLR-ROUNDTRIP-001` Option B  
**Control source:** `infrastructure/db/postgres_migration_ledger_control_v2.sql`  
**Nature:** derived read-only view of the authoritative registry seed; not database state

| migration_id | direction | step_order | file_rel | expected_sha256 |
|---|---|---:|---|---|
| 0001_auth_tenant | UP | 1 | `infrastructure/db/0001_auth_tenant.sql` | `fd4dbfb266618d08f238768fd93e2a5a3085a9daccd44870766d54763ddaa87d` |
| 0002_store | UP | 2 | `infrastructure/db/0002_store.sql` | `2994cefbdca18b46d3ce67832467650b0477e8c88ec9cb9fa603bb67a30513fa` |
| 0003_file_object | UP | 3 | `infrastructure/db/0003_file_object.sql` | `23a787ba88f583462a000dcafffd73ba23ee346ffd2258eebecd2e9c2195d3e4` |
| 0004_product | UP | 4 | `infrastructure/db/0004_product.sql` | `2596fa964faf4b0fb5edcd04f336cf8ed51b5c6371d9c956343032578e4f88b9` |
| 0005_file_scan_security | UP | 5 | `infrastructure/db/0005_file_scan_security.sql` | `b0efde0d4096140202e0b2422e87217f592e142fec4adf91d3f358d481b74a87` |
| 0006_orders_delivery | UP | 6 | `infrastructure/db/0006_orders_delivery.sql` | `365d2cd457651b010144b277386de813ffd3dc17ea54107fbb98783a7f9b8627` |
| 0007_platform_admin | UP | 7 | `infrastructure/db/0007_platform_admin.sql` | `75a1453a8e9aea157db1ce5775fecd5e5f7b7a99e71a03da1bdee36e059b1cb7` |
| 0008_platform_owner_uniqueness | UP | 8 | `infrastructure/db/0008_platform_owner_uniqueness.sql` | `d9c9cb2e04bb38c0ad444811486764077257195dbe42929e11b5c1b60abfbd3c` |
| 0009_platform_owner_lifecycle | UP | 9 | `infrastructure/db/0009_platform_owner_lifecycle.sql` | `e2a6ef128204c5c8f56d00c06e8643d72a1ecee5a746067d8735c1e7158b4bc0` |
| 0010_platform_owner_audit_identity | UP | 10 | `infrastructure/db/0010_platform_owner_audit_identity.sql` | `b6f19c05a0fa9ce7d2dcf0f452ba971945a8499045860fc5d971c617363a4e94` |
| 0011_website_builder | UP | 11 | `infrastructure/db/0011_website_builder.sql` | `fd61bcbdbc18ead55020ab8b138b2903cb347d6b1e4bda97e52d012f3ce0404d` |
| 0012_website_public_index_acl | UP | 12 | `infrastructure/db/0012_website_public_index_acl.sql` | `4d650c99122e12cf93d68b5980f55e90bf8ded4344a3fb09f7588b9ff29e8e51` |
| 0013_quote_fee | UP | 13 | `infrastructure/db/0013_quote_fee.sql` | `a7ef1228d135921c3e29a0c80943c4cccb227e9e21471b978cef46f87adcc0bb` |
| 0013_quote_access_write.patch | UP | 14 | `infrastructure/db/0013_quote_access_write.patch.sql` | `08f2669ee6204d9140942a4bd21c37f898fe8dd089b4ff66d4a0b95c85b8c5e4` |
| 0014a_cart_guard_fix | UP | 15 | `infrastructure/db/0014a_cart_guard_fix.sql` | `adf51a9315632572a972bc9117f046600fa8ec76905522a17c694d9c597bafed` |
| 0014_cart | UP | 16 | `infrastructure/db/0014_cart.sql` | `5c8291cb0306d136f3ed08c6e4f344edf120cf3309663e13a487b0b4732bcf97` |
| 0015_security_definer_owner_hardening | UP | 17 | `infrastructure/db/0015_security_definer_owner_hardening.sql` | `9ee0c37a776ed9eb1c6dc623adb2ac185cc8f131046d89a57a8574e7d1c1e6e7` |
| 0016_buyer_session | UP | 18 | `infrastructure/db/0016_buyer_session.sql` | `41a2f811418e616d86cb94fb54bf02c1df70abea493a3dc7bafdcb5ab3ef4bdf` |
| 0017_buyer_identity | UP | 19 | `infrastructure/db/0017_buyer_identity.sql` | `a4e0e08ae574f045a668c0425ff8b6134f3ddf2aab12946ae7e598c4d904ae4b` |
| 0018_quote_line | UP | 20 | `infrastructure/db/0018_quote_line.sql` | `a3c072d5a58112d4c4409fa79371803a1bb626bcb35b1373d788c93cc06bc6ec` |
| 0019_checkout_attempt | UP | 21 | `infrastructure/db/0019_checkout_attempt.sql` | `50cae28d27629e8c1966a2460e298c058f392e746c5614ff222255b98cf1b7fe` |
| 0020_guest_order_trust_anchor | UP | 22 | `infrastructure/db/0020_guest_order_trust_anchor.sql` | `945e78d0e445ae7d9633da60dda3a2ff9055b6790a9c8fa9b4d10b6d9c6a891a` |
| 0021_order_fulfillment_bridge | UP | 23 | `infrastructure/db/0021_order_fulfillment_bridge.sql` | `165caaa94ca5971cdd0c4b71fb8534d1a924b3e1a383691c1296c36af7e2b4fb` |
| 0022_bridge_quote_optional | UP | 24 | `infrastructure/db/0022_bridge_quote_optional.sql` | `aaacdd92ff372742b0cebd8b523692062ec606e709716bf1fc790d175c464e78` |
| 0022_bridge_quote_optional | DOWN | 1 | `infrastructure/db/0022_bridge_quote_optional.down.sql` | `0a2c534a845e33ab3b6006ff3ab6be6bc5e21cf9944b919b6b9fe1e43254a7c5` |
| 0021_order_fulfillment_bridge | DOWN | 2 | `infrastructure/db/0021_order_fulfillment_bridge.down.sql` | `e6e97ff8c660d7cde469304ce7fc2ec9e1ac64f1ba61c99d6734593ef3a711cd` |
| 0020_guest_order_trust_anchor | DOWN | 3 | `infrastructure/db/0020_guest_order_trust_anchor.down.sql` | `bd520bb6f8e5d150a60f65108e30d8c131892e395f9f1ca89ccd110a69dc813d` |
| 0019_checkout_attempt | DOWN | 4 | `infrastructure/db/0019_checkout_attempt.down.sql` | `5ed646677547e12f0051fa93e3aae278f4bfa8064b31a902837601fde52d15b2` |
| 0018_quote_line | DOWN | 5 | `infrastructure/db/0018_quote_line.down.sql` | `cdb24b4e7c69e5dc5ecd1f869154b0c43353a6049713b04778426a2807d1d0f7` |
| 0017_buyer_identity | DOWN | 6 | `infrastructure/db/0017_buyer_identity.down.sql` | `3b3403b295abe5a43ce225b10065c056fad416b7b05367e9b59390fd6000b28f` |
| 0016_buyer_session | DOWN | 7 | `infrastructure/db/0016_buyer_session.down.sql` | `bd63b2d9faa8218122fb4f59eefab98fc677431b8a07a9d0dac00dd3454cc591` |
| 0015_security_definer_owner_hardening | DOWN | 8 | `infrastructure/db/0015_security_definer_owner_hardening.down.sql` | `0f6f07ac9bb429491ce9814ea3ccb5eed23434358c10b54789cba9da18920699` |
| 0014_cart | DOWN | 9 | `infrastructure/db/0014_cart.down.sql` | `16265935cceb37adb82d094e03623a95bd8c01ba8a5ba09f5ff39b518871f6e4` |
| 0014a_cart_guard_fix | DOWN | 10 | `infrastructure/db/0014a_cart_guard_fix.down.sql` | `101d71f3e476ed7561280288ff877b170ed1057c9a7a823a014b9c45e71b8107` |
| 0013_quote_access_write.patch | DOWN | 11 | `infrastructure/db/0013_quote_access_write.patch.down.sql` | `a45f498a5eecee3d628367ad6396421f094b1976550d5204a4727112484c2334` |
| 0013_quote_fee | DOWN | 12 | `infrastructure/db/0013_quote_fee.down.sql` | `0c8c073e11f14b363a2d94b9344bbd015ae08e31d0c75fb9d7727a7e1ef9cdb0` |
| 0012_website_public_index_acl | DOWN | 13 | `infrastructure/db/0012_website_public_index_acl.down.sql` | `a099b2d237982a388d60f1ade97c02bfea8f99274332a58873eb1a0c9f702069` |
| 0011_website_builder | DOWN | 14 | `infrastructure/db/0011_website_builder.down.sql` | `25e944d7cb42fb4b40cee1f57bfee4a115789d628785c3322e8257f49c18ce3c` |
| 0010_platform_owner_audit_identity | DOWN | 15 | `infrastructure/db/0010_platform_owner_audit_identity.down.sql` | `3e52329b74deae842161b1bd3e000266386b270ed772f0e82baa1d7e3e2a60c9` |
| 0009_platform_owner_lifecycle | DOWN | 16 | `infrastructure/db/0009_platform_owner_lifecycle.down.sql` | `d42225d93c939fa92b6c3530b04427f00ec664f76037f56dbde36aec37b9eb4e` |
| 0008_platform_owner_uniqueness | DOWN | 17 | `infrastructure/db/0008_platform_owner_uniqueness.down.sql` | `c57fe146fd920981aa76cd8c804cdc99acde5489c49999d5a45122877e32cb35` |
| 0007_platform_admin | DOWN | 18 | `infrastructure/db/0007_platform_admin.down.sql` | `b429ab36f896f135c767db363fd930ec658878ca451d5ee4d9a0c1d3f0b54a8a` |
| 0006_orders_delivery | DOWN | 19 | `infrastructure/db/0006_orders_delivery.down.sql` | `f69d6f4ffed0db7760575ce27e695c4af8db9b9e4bbb8506e997c019fb60e01b` |
| 0005_file_scan_security | DOWN | 20 | `infrastructure/db/0005_file_scan_security.down.sql` | `9263cd42a69347db774dfd248a0c759c31ac34ba317a616c425fb279a635adb9` |
| 0004_product | DOWN | 21 | `infrastructure/db/0004_product.down.sql` | `0b109ff7236116ac1c7e409293a7c05d8de15ff301402e4c2cf2013bcd176a2f` |
| 0003_file_object | DOWN | 22 | `infrastructure/db/0003_file_object.down.sql` | `92789014b13e5c62fb4a7995d6f96cdcaff9a62a47a12b252bc597c913bd483f` |
| 0002_store | DOWN | 23 | `infrastructure/db/0002_store.down.sql` | `d5aebc5ad1d657ab66afa85413b37ab39fbab39bdcbcc51c7cfc84f4b3625498` |
| 0001_auth_tenant | DOWN | 24 | `infrastructure/db/0001_auth_tenant.down.sql` | `66a16bb0e6f2f2aa713ffeff9f6f828c05596222cde77255ca97de871165cab2` |

UP executes by ascending `step_order`; DOWN executes by ascending direction-local `step_order`, which is the exact reverse of UP. This view is not a database query and does not prove Phase B runtime state.
