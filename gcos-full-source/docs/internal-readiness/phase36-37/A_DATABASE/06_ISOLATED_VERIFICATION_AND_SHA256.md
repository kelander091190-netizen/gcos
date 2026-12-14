# 06 — 隔离 PG16 验证汇总 + SHA256 清单

TASK_ID: `GCOS-P36P37-A-DB-06`  |  责任: db-lead  |  日期: 2026-12-13

## 1. 验证方法
脚本 `scripts/phase36-db-verify.sh`（本组新增）→ 隔离容器 `gcos-phase33-migverify-pg16`、scratch DB `gcos_phase36_verify_010`，跑完 DROP 归零（verify-clean）。原始输出：`evidence/02_PG16_ISOLATED_VERIFY.log`。

**结果：PASS=61 FAIL=0，57 个迁移全部应用成功、0 失败**（0001–0055 含 0054/0055；§12b 逐值验证 0053 订阅枚举放宽）。

## 2. 交付标准逐项证明
| 标准 | 证明位置（02_PG16_ISOLATED_VERIFY.log） |
|---|---|
| 数据真实写入 | §6/§7 INSERT 后 count=1（审计行/租户行） |
| 重启后读取 | §9 NEW session 读回 `evt-A1`；§12 binding 新会话读回 |
| RLS 拒绝跨租户读写 | §7 A→B=0；§11 lifecycle B→A=0；§12 binding B→A=0；§8 UPDATE/DELETE 拒绝 |
| 事务失败回滚 | §11 ROLLBACK 后审计行 count=0；单测 outbox-writer 同事务回滚 |
| append-only 多记录 + 事件去重分离 | §8 审计表重放产生 2 行、业务事件表仍 1 行；§12 upsert 仍 1 行 |
| 订阅枚举放宽（B-01） | §12b 3 新状态 + 8 新事件逐值 PASS（0053，无新迁移） |
| 双 GUC fail-closed | §6 审计 no/scope/actor→0、both→1；§11 lifecycle 无/单 GUC→0、双→1、legacy context→0 |
| append-only | §4 触发器存在 + gcos_app 无 UPDATE/DELETE；§8 UPDATE/DELETE 拒绝 |
| Up/Down/ReUp | §10（0054）、§11（0055）Down→ReUp→final Down 通过 |
| 冻结文件不变 | `evidence/01_FROZEN_HASHES.txt`，见下 |

## 3. 冻结三文件 SHA256（实测=基线）
```
session.guard.ts       ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de
platform.guard.ts      1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81
payment-state-machine  b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9
```

## 4. 新增 / 改动文件 SHA256
```
9c867174fe34d93a45b4297ed8a2a242c904b638072a983da740b693fc4ccb80  infrastructure/db/0054_phase36_webhook_audit.sql
ed6690a306893cfc2a2a438ad4c4698ecbc4381d98048d9a734730661bfbc860  infrastructure/db/0054_phase36_webhook_audit.down.sql
ba9d1c3d9bd0ac8cc8ed5c5507fe07d9e4d0c0dff968b0e78e4806efa9aa47ee  infrastructure/db/0055_phase36_account_lifecycle_dual_guc.sql
04e0b27e1cfdf469a1e6d4056ff5c68ddbebb0584ea79b0362c20b24d6e12cbb  infrastructure/db/0055_phase36_account_lifecycle_dual_guc.down.sql
fcfe647a779ed4e9811a95de4bb663b69c63f34c798bc842eda65025e2ffb44a  apps/api/src/providers/webhook-audit-persistence-mode.ts
35a86c8ed3fff4e543c018d0248e69caef19f4166dac7c74b0be796d2fb583ad  apps/api/src/providers/webhook-audit-persistence-mode.test.ts
ff8de961893a50ab104298a18d7766551f11c7db8e5f958eeb9304d10ffbd056  apps/api/src/providers/adapters/postgres-webhook-audit.store.ts
1fbf1ffdd6c8510abe062dfaaec19d7fd5b00d0a8baf6e4a3e6f1de0669d20d3  apps/api/src/providers/adapters/postgres-webhook-audit.store.test.ts
b1117d068b4521d013f197442ca13215965e6fee1911cf68c751be359d1929de  apps/api/src/providers/providers.module.ts
de5fe6452381e8c8d6078c5909713f215143362db0ba5d1fed419fe71da8a3ec  apps/api/src/identity/postgres-account-lifecycle.store.ts
2969951b17bf60ca91da6f6cd4d921b9ea7b6cd6d269ee4b344f249a8fb46c86  scripts/phase36-db-verify.sh
```

## 5. Evidence SHA256
```
58887338a9ba4066b9a18ca9a0265c92b8542935d5279f402b32a0f910adb8f2  evidence/02_PG16_ISOLATED_VERIFY.log
b7666e4664426863c1d58e899a90be39376b4d68ff26ce6dbdbb9b050a19702b  evidence/03_UNIT_TESTS_PROVIDER_IDENTITY_OUTBOX.log
fec5f0fe910ce5e490e645a0bc52965f60ede9e926dc524afd9f05f2e4aee048  evidence/01_FROZEN_HASHES.txt
```

## 6. 测试执行
- TSC 全量：exit 0，0 error。
- Vitest 定向（mode+adapter+webhook security）：3 文件 12/12；更正后全套件（providers+identity+outbox）：21 文件 111/111。
- 证据：`evidence/03_UNIT_TESTS_PROVIDER_IDENTITY_OUTBOX.log`、`evidence/03_TEST_SUMMARY.txt`。
