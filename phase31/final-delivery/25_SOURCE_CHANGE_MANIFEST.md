# GCOS Phase31 源码变更清单

生成时间: 2026-12-13T09:22:45Z
工作区非 git 仓库，按文件 mtime 与工作流报告交叉核对；下列为本次 Phase31 实施涉及的核心源码。

## 数据层（新增）
| infrastructure/db/0046_phase31_merchant_invitation.sql | a8f2c682eecd66466ccfe4df15eb9df8e0487fab014bf7eb118a7819e8df9271 |
| infrastructure/db/0046_phase31_merchant_invitation.down.sql | 3d03eb417f81a84f2095d2d122fa7549078ab5798da249d04ad354c0a9a7ecb8 |
| infrastructure/db/0047_phase31_merchant_rbac.sql | 27f291d17d8c58e3dbff10732c80aac6efc7cad2af6c9fefd98aea2007940739 |
| infrastructure/db/0047_phase31_merchant_rbac.down.sql | a362cab596d34e05ceff57c0c468154d1c6ec73c8031313df9b2806564856b5c |
| infrastructure/db/0048_phase31_ops_task.sql | da9b0dae6210a6d8d6ec1cf34eda24d9b962169b6567e9fa59740ab4e0436fe8 |
| infrastructure/db/0048_phase31_ops_task.down.sql | 631f1f102f2ebab462dc0f4c38f3e3df7724a78045a75996156d655777880ec5 |
| infrastructure/db/0049_phase31_merchant_operating_config.sql | d804abffbda6180ca0df6b0bdfdf3242cee2cc334fd3cdf0923c901b5ef9409f |
| infrastructure/db/0049_phase31_merchant_operating_config.down.sql | b541e780ba7894d7fe59ecc3869ae4dcb69588d5e54d16e6aa87219f6e79197b |

## 验证器（修改）
| scripts/verify-migration-ledger-v2.py | db5b8e7e13cd6137172b20a437f548be7eb5fe23e45d8fd185b092e7e814571a |
| scripts/migration_ledger_executor_v2.py | 6a7644a494a13e78a7a792cf16715d57c2b56484fc23c2ee4e810e76dc779090 |
| scripts/migration_ledger_successor.py | c9efd23a1253b31a1a2846fb4781863382cb3381cc1c24b6b650268d5fc4936b |
| scripts/test_migration_ledger_successor.py | 5c6811ef0721574ce9d916e3de3c06f5fcbf956f3b0f98ddfaa88dcbb98c9995 |

## 后端（新增/修改）
| apps/api/src/ops/feature-flag/feature-flag.types.ts | 99fc96ddc2a70afcca097df7cdc8a6fd3d4be1f71d4caa8f3c04cbd9d0a88e07 |
| apps/api/src/ops/feature-flag/feature-flag.port.ts | 09c398a45a302649b3740d2e3f2ba65d3f97dfd2e07f6709463aea78563bdcd8 |
| apps/api/src/ops/feature-flag/feature-flag.memory-repository.ts | 04b329d963f88f6cc65b975be64c0eeda50785d12c495837865149dc73eda9b3 |
| apps/api/src/ops/feature-flag/feature-flag.service.ts | 3cc37b83afa02bbf064dd0f328dc27000a90c25c84a6fdf9d3ff8734894a9e79 |
| apps/api/src/ops/feature-flag.controller.ts | 195a0ef1c503c51e36d525684378ca13bd68c7739e8e5f61e886fe77499013bd |
| apps/api/src/ops/dto/feature-flag.dto.ts | 5a0008db0edf4a772542d3f3ecd3112b74f6bb3f69e1a787bdbef87f0b2409c0 |
| apps/api/src/ops/tests/feature-flag-domain.test.ts | 1c5ed112d8f83605867432e0857bdee008ca5459b674646324e8b3457bb2a7da |
| apps/api/src/common/request-id.middleware.test.ts | c7ac615fe4f0cf3dc4cf3b0a9050adfa5d65b74170fb102d49ab57161455eb43 |
| apps/api/src/website/website.controller.ts | b3b20ee1496d14d8fed30d00dff81a15d01e7beacb4f3f594f11216c8da8895c |
| apps/api/src/website/website-role-gate.test.ts | fa2292e4aff4ac40dba74b6a3c25df47f031a928b664f7859dcdcc8315c78849 |
| apps/api/src/merchant/merchant-team.service.ts | e68a8b1246dbbbc718f3f145c84f05b3138b31dbceb963406ce6302af25a0b06 |
| apps/api/src/identity/account-lifecycle.controller.ts | 0b7850544ba489d27313551107139d0ffc09811e2a379b8c33fb3a7d4849fced |
| apps/api/src/identity/account-lifecycle.ts | 8185d429be39b28e435781cfe2591992dd7aeb9c774c748d80a1d28210bdbf3c |

## 前端（新增/修改，节选核心）
| apps/web/src/middleware.ts | cb0202a70ded1723935fd1475a217e7427116acfd0b20a78078750af2baffd66 |
| apps/web/src/lib/api-client.ts | 209ededad72a77df0e411d7fdc82db3caf07797dd719e73ca733cc0647c62a86 |
| apps/web/src/lib/api-endpoints.ts | 487d508f65a82383003019fa9d75bfcbc86842638b35379535b1f532474be1fb |
| apps/web/src/lib/use-api-list.ts | edd08829af52da489922be777863307a9c1dde445b2156827eef83c54eceeacb |
| apps/web/src/lib/use-real-list.ts | 1062bddca3a44e91e609da7a0cdb134e742ba145832651d922f698ccbbf77c60 |
| apps/web/src/components/ui/ResourceState.tsx | 53f1ba860853aace04ba0ecf840ca12a2826ad79e93f7c523a0ab95f57fe15db |
| apps/web/src/components/ui/AsyncButton.tsx | cbe0fca11700a37e201328cbce521fb47e73f0d3b4a4531062f2e85d8ffd0243 |
| apps/web/src/components/ui/Tabs.tsx | 8c598912c2068c5cf8dc08a786ec8d7904cfd910427cde55477bf2dc36d76a05 |
| apps/web/src/components/ui/Modal.tsx | f1de4687825898fae534f39c02a69f245a95f565aba99c1de4f97755e2879e5b |
| apps/web/src/components/domain/ApiTable.tsx | d4933e28d7481afdb3383ffd8f274360d2f4675f2db6344c3d36f7c37fa62de4 |
| apps/web/src/components/domain/SimpleTablePageView.tsx | b1703457ccd398f874487c79254d3861d41c13fc9c4de3f6a622176263ac6955 |
| apps/web/src/config/navigation.ts | 4ed81d769a5ee12ac198c8d2f8398cc81800e4e3a5b04cf8d098e729c4e74f4a |
| apps/web/src/__tests__/phase31-real-wiring.test.ts | 0119ee703f1a566d4718e39de7844a666b99a3775ffaaf5b3838efdc6a7a1dc5 |
