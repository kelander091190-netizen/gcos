# GCOS Migration Execution Ledger (derived read-only view)

This file is a machine-readable view derived verbatim from
`infrastructure/db/postgres_migration_ledger_control.sql`. It does not
change Migration order, hashes or ledger semantics. Regenerate from the
SQL control file whenever that frozen source changes.

| `migration_key` | `file` | `step_order` | `expected_sha256` |
|---|---|---:|---|
| `0001_auth_tenant:DOWN` | `infrastructure/db/0001_auth_tenant.down.sql` | 999 | `66a16bb0e6f2f2aa713ffeff9f6f828c05596222cde77255ca97de871165cab2` |
| `0001_auth_tenant:UP` | `infrastructure/db/0001_auth_tenant.sql` | 1 | `fd4dbfb266618d08f238768fd93e2a5a3085a9daccd44870766d54763ddaa87d` |
| `0002_store:DOWN` | `infrastructure/db/0002_store.down.sql` | 998 | `d5aebc5ad1d657ab66afa85413b37ab39fbab39bdcbcc51c7cfc84f4b3625498` |
| `0002_store:UP` | `infrastructure/db/0002_store.sql` | 2 | `2994cefbdca18b46d3ce67832467650b0477e8c88ec9cb9fa603bb67a30513fa` |
| `0003_file_object:DOWN` | `infrastructure/db/0003_file_object.down.sql` | 997 | `92789014b13e5c62fb4a7995d6f96cdcaff9a62a47a12b252bc597c913bd483f` |
| `0003_file_object:UP` | `infrastructure/db/0003_file_object.sql` | 3 | `23a787ba88f583462a000dcafffd73ba23ee346ffd2258eebecd2e9c2195d3e4` |
| `0004_product:DOWN` | `infrastructure/db/0004_product.down.sql` | 996 | `0b109ff7236116ac1c7e409293a7c05d8de15ff301402e4c2cf2013bcd176a2f` |
| `0004_product:UP` | `infrastructure/db/0004_product.sql` | 4 | `2596fa964faf4b0fb5edcd04f336cf8ed51b5c6371d9c956343032578e4f88b9` |
| `0005_file_scan_security:DOWN` | `infrastructure/db/0005_file_scan_security.down.sql` | 995 | `9263cd42a69347db774dfd248a0c759c31ac34ba317a616c425fb279a635adb9` |
| `0005_file_scan_security:UP` | `infrastructure/db/0005_file_scan_security.sql` | 5 | `b0efde0d4096140202e0b2422e87217f592e142fec4adf91d3f358d481b74a87` |
| `0006_orders_delivery:DOWN` | `infrastructure/db/0006_orders_delivery.down.sql` | 994 | `f69d6f4ffed0db7760575ce27e695c4af8db9b9e4bbb8506e997c019fb60e01b` |
| `0006_orders_delivery:UP` | `infrastructure/db/0006_orders_delivery.sql` | 6 | `365d2cd457651b010144b277386de813ffd3dc17ea54107fbb98783a7f9b8627` |
| `0007_platform_admin:DOWN` | `infrastructure/db/0007_platform_admin.down.sql` | 993 | `b429ab36f896f135c767db363fd930ec658878ca451d5ee4d9a0c1d3f0b54a8a` |
| `0007_platform_admin:UP` | `infrastructure/db/0007_platform_admin.sql` | 7 | `75a1453a8e9aea157db1ce5775fecd5e5f7b7a99e71a03da1bdee36e059b1cb7` |
| `0008_platform_owner_uniqueness:DOWN` | `infrastructure/db/0008_platform_owner_uniqueness.down.sql` | 992 | `c57fe146fd920981aa76cd8c804cdc99acde5489c49999d5a45122877e32cb35` |
| `0008_platform_owner_uniqueness:UP` | `infrastructure/db/0008_platform_owner_uniqueness.sql` | 8 | `d9c9cb2e04bb38c0ad444811486764077257195dbe42929e11b5c1b60abfbd3c` |
| `0009_platform_owner_lifecycle:DOWN` | `infrastructure/db/0009_platform_owner_lifecycle.down.sql` | 991 | `d42225d93c939fa92b6c3530b04427f00ec664f76037f56dbde36aec37b9eb4e` |
| `0009_platform_owner_lifecycle:UP` | `infrastructure/db/0009_platform_owner_lifecycle.sql` | 9 | `e2a6ef128204c5c8f56d00c06e8643d72a1ecee5a746067d8735c1e7158b4bc0` |
| `0010_platform_owner_audit_identity:DOWN` | `infrastructure/db/0010_platform_owner_audit_identity.down.sql` | 990 | `3e52329b74deae842161b1bd3e000266386b270ed772f0e82baa1d7e3e2a60c9` |
| `0010_platform_owner_audit_identity:UP` | `infrastructure/db/0010_platform_owner_audit_identity.sql` | 10 | `b6f19c05a0fa9ce7d2dcf0f452ba971945a8499045860fc5d971c617363a4e94` |
| `0011_website_builder:DOWN` | `infrastructure/db/0011_website_builder.down.sql` | 989 | `25e944d7cb42fb4b40cee1f57bfee4a115789d628785c3322e8257f49c18ce3c` |
| `0011_website_builder:UP` | `infrastructure/db/0011_website_builder.sql` | 11 | `fd61bcbdbc18ead55020ab8b138b2903cb347d6b1e4bda97e52d012f3ce0404d` |
| `0012_website_public_index_acl:DOWN` | `infrastructure/db/0012_website_public_index_acl.down.sql` | 988 | `a099b2d237982a388d60f1ade97c02bfea8f99274332a58873eb1a0c9f702069` |
| `0012_website_public_index_acl:UP` | `infrastructure/db/0012_website_public_index_acl.sql` | 12 | `4d650c99122e12cf93d68b5980f55e90bf8ded4344a3fb09f7588b9ff29e8e51` |
| `0013_quote_access_write.patch:DOWN` | `infrastructure/db/0013_quote_access_write.patch.down.sql` | 986 | `a45f498a5eecee3d628367ad6396421f094b1976550d5204a4727112484c2334` |
| `0013_quote_access_write.patch:UP` | `infrastructure/db/0013_quote_access_write.patch.sql` | 14 | `08f2669ee6204d9140942a4bd21c37f898fe8dd089b4ff66d4a0b95c85b8c5e4` |
| `0013_quote_fee:DOWN` | `infrastructure/db/0013_quote_fee.down.sql` | 987 | `0c8c073e11f14b363a2d94b9344bbd015ae08e31d0c75fb9d7727a7e1ef9cdb0` |
| `0013_quote_fee:UP` | `infrastructure/db/0013_quote_fee.sql` | 13 | `a7ef1228d135921c3e29a0c80943c4cccb227e9e21471b978cef46f87adcc0bb` |
| `0014a_cart_guard_fix:UP` | `infrastructure/db/0014a_cart_guard_fix.sql` | 15 | `adf51a9315632572a972bc9117f046600fa8ec76905522a17c694d9c597bafed` |
| `0014a_cart_guard_fix:DOWN` | `infrastructure/db/0014a_cart_guard_fix.down.sql` | 985 | `101d71f3e476ed7561280288ff877b170ed1057c9a7a823a014b9c45e71b8107` |
| `0014_cart:DOWN` | `infrastructure/db/0014_cart.down.sql` | 984 | `16265935cceb37adb82d094e03623a95bd8c01ba8a5ba09f5ff39b518871f6e4` |
| `0014_cart:UP` | `infrastructure/db/0014_cart.sql` | 16 | `5c8291cb0306d136f3ed08c6e4f344edf120cf3309663e13a487b0b4732bcf97` |
| `0015_security_definer_owner_hardening:DOWN` | `infrastructure/db/0015_security_definer_owner_hardening.down.sql` | 983 | `0f6f07ac9bb429491ce9814ea3ccb5eed23434358c10b54789cba9da18920699` |
| `0015_security_definer_owner_hardening:UP` | `infrastructure/db/0015_security_definer_owner_hardening.sql` | 17 | `9ee0c37a776ed9eb1c6dc623adb2ac185cc8f131046d89a57a8574e7d1c1e6e7` |
| `0033_phase9_legal_hold_permission:UP` | `infrastructure/db/0033_phase9_legal_hold_permission.sql` | 18 | `652f4c95857786045656cf2789cceeda8927e45135ffd59173616e322374b523` |
| `0033_phase9_legal_hold_permission:DOWN` | `infrastructure/db/0033_phase9_legal_hold_permission.down.sql` | 982 | `f5732e68e511ba9f585d0d5dae03646fc51936946441834f568161826200770a` |
| `0034_phase9_mfa_recovery_request:UP` | `infrastructure/db/0034_phase9_mfa_recovery_request.sql` | 19 | `5531856141b19bbd249ab8c12cd5b0f49dda1a3370f7d20968ae0b6a9712ace3` |
| `0034_phase9_mfa_recovery_request:DOWN` | `infrastructure/db/0034_phase9_mfa_recovery_request.down.sql` | 981 | `3a815edb0b8ac126eda6f1cde37df17dd80fb70d6219709e15fa1934cbbc126a` |
| `0035_ops_idempotency:UP` | `infrastructure/db/0035_ops_idempotency.sql` | 20 | `5d006429965509f44c0323f1d2cd781b9f579e9fca486d8ccac660940e1ba3f8` |
| `0035_ops_idempotency:DOWN` | `infrastructure/db/0035_ops_idempotency.down.sql` | 980 | `a659546385516aac170f1cfff506861234b537c1b64fe91ea00d08ff3dc96acf` |
| `0036_phase11_provider_foundation:UP` | `infrastructure/db/0036_phase11_provider_foundation.sql` | 21 | `b474a2a1db4ccf5417089d76fdf3ccc920d160cad8e220ce814d7987d4ae7520` |
| `0036_phase11_provider_foundation:DOWN` | `infrastructure/db/0036_phase11_provider_foundation.down.sql` | 979 | `059069c1b008c26e88dba270de137b4ea2422fcd2b4665e708d607f04fd05349` |
| `0037_phase13_merchant_rbac_settlement:UP` | `infrastructure/db/0037_phase13_merchant_rbac_settlement.sql` | 22 | `e04122a24557f1a1393d81abf4911077ccc295a08644335794255c0f3e980120` |
| `0037_phase13_merchant_rbac_settlement:DOWN` | `infrastructure/db/0037_phase13_merchant_rbac_settlement.down.sql` | 978 | `c1c2f0317beb4094085e986db8258a901a4fd371369d82f56aa814b4554133b8` |
| `0038_phase13_reporting_governance:UP` | `infrastructure/db/0038_phase13_reporting_governance.sql` | 23 | `fdcb2f60aacd07f6ae2d44053bc6d360b59a581cb26e65d8ecbbb44296e2bbcf` |
| `0038_phase13_reporting_governance:DOWN` | `infrastructure/db/0038_phase13_reporting_governance.down.sql` | 977 | `e751f0104002c656d679c2e1f2a9693e3665528e228b61ab6f35bceada554e9b` |
| `0039_phase13_w3_template_registry:UP` | `infrastructure/db/0039_phase13_w3_template_registry.sql` | 24 | `1f1fc32fc399aaf1b58c17c3e14f98671176483fe6340baf22b3757c29f2ba9b` |
| `0039_phase13_w3_template_registry:DOWN` | `infrastructure/db/0039_phase13_w3_template_registry.down.sql` | 976 | `0b372893f1078afb757f6689ed007904cd3cf7da642b1a17a68c154f6cd0aef7` |
| `0040_phase14_ops_mutation_idempotency:UP` | `infrastructure/db/0040_phase14_ops_mutation_idempotency.sql` | 95 | `816e396f154ffff96b870727592e7b8a2ee6662cd2fd00084e3bd6c2746b6757` |
| `0040_phase14_ops_mutation_idempotency:DOWN` | `infrastructure/db/0040_phase14_ops_mutation_idempotency.down.sql` | 975 | `12c77ac794c76d6e07c30c6b88cad43bd56dbdeeddd1ea03f53b66bc53ceed7e` |
| `0041_phase14_mfa_recovery_tenant_isolation:UP` | `infrastructure/db/0041_phase14_mfa_recovery_tenant_isolation.sql` | 87 | `1e1aeedf84f03a765464148b0d110eaa7bed67c541977e1e51621d78fe581a7e` |
| `0041_phase14_mfa_recovery_tenant_isolation:DOWN` | `infrastructure/db/0041_phase14_mfa_recovery_tenant_isolation.down.sql` | 15 | `023853a7cdc2cab09122b09e1a210370ca273294750cbf3d266029eda2537543` |
| `0042_phase17_buyer_cart_access:UP` | `infrastructure/db/0042_phase17_buyer_cart_access.sql` | 25 | `f9747943ed4d42289c2b9a7fdb96723b9005b704b9fc31032a62f2d8e9729f06` |
| `0042_phase17_buyer_cart_access:DOWN` | `infrastructure/db/0042_phase17_buyer_cart_access.down.sql` | 973 | `207729d376d0bcf32e7572afe4a283f2dc5acf814d70ab02e8750f0d04b766c7` |
