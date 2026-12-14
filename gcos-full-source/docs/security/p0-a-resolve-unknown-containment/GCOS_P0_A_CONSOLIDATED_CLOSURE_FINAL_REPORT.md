# GCOS P0-A 综合修复与安全闭环最终报告

- 任务编号：`GCOS-POST-E-P0-A-CONSOLIDATED-CLOSURE-001`
- 关联任务：P0-A 源码隔离、P0-A 独立安全验收、P0-A-R1 编译产物对齐、P0-A-R2 隔离运行态验证
- 执行模式：一次集中识别、一次集中修复、一次集中构建与验收
- 报告性质：最终交付报告与剩余阻断清单

## 1. 最终状态

```text
CONSOLIDATED_IMPLEMENTATION_STATUS: PASS
OFFICIAL_API_BUILD: PASS
PRODUCTION_ENTRYPOINT_BOOTSTRAP: PASS
NESTJS_DEFAULT_DI_RUNTIME: PASS
DEFAULT_FAIL_CLOSED_EVIDENCE_ADAPTER: PASS
NESTJS_RUNTIME_NEGATIVE_TESTS: PASS
API_FULL_TEST_SUITE: PASS
WEB_FULL_TEST_SUITE: PASS
ISOLATED_PG16_REFUND_MATRIX: PASS
FROZEN_BOUNDARY: PASS
P0_A_FULL_CLOSURE: BLOCKED_BY_PROVIDER_CONTRACT
P0_04_CLOSURE: NO
P0_01_P0_02_P0_03_CLOSURE: NO
F_G_H_AUTHORIZED: NO
COMMERCIAL RELEASE STATUS: NOT READY
```

本任务完成授权范围内的集中修复与运行态验证。`node dist/main.js` 已能在隔离环境真实启动，NestJS 默认 DI 解析到 `FailClosedUnknownRecoveryEvidenceAdapter`，未验证 UNKNOWN 恢复不能推进金融状态。

但 **P0-A 完整关闭仍不成立**：Provider Retrieve API、合同、权威字段与状态枚举仍未闭合；真实 Provider 权威证据链、真实资金、生产部署、应用级跨进程 PG16 并发、响应丢失与服务中断恢复仍未验证或不在授权范围内。因此最终状态不能写为无保留 PASS，也不能declared 商业发布 READY。

## 2. 备份与变更治理

源码变更前完成正式完整备份：

```text
backup_id: GCOS_BACKUP_20261205_181415
trigger: CODE_CHANGE
verification: PASS
file_count: 21581
total_bytes: 2896434898
zip_count: 20
crc: PASS
restore_sample: 12/12 PASS
missing_files: []
prune: PRUNE_SKIPPED
deleted: []
current: GCOS_BACKUP_20261205_181415
```

证据：`evidence/P0_A_C_BACKUP_EVIDENCE.md`

备份在任何源码修改前完成；未删除历史备份，未执行 prune，未用报告同步代替代码变更备份。

### 变更审计

对以下范围共 329 个文件逐文件 SHA-256 对比备份：

```text
apps/api/src
packages/contracts/src
infrastructure/db
```

最终变更集合：

| 类型 | 文件 |
|---|---|
| 修改 | `apps/api/src/payment-intake/payment-internal.controller.ts` |
| 修改 | `apps/api/src/buyer/buyer.module.ts` |
| 修改 | `apps/api/src/refund/refund.module.ts` |
| 新增 | `apps/api/src/payment-intake/payment-internal.controller.di.test.ts` |

无其他源码、Migration、冻结语义文件变更。证据：`evidence/P0_A_C_CHANGE_AUDIT.json`

## 3. DI 修复与根因

### 3.1 原始阻断

`PaymentInternalController` 第一构造参数使用：

```ts
import type { PaymentIntakeService } from './payment-intake.service';
```

TypeScript 编译后 `design:paramtypes` 将该参数写为 `Function`，NestJS 按 `Function` token 解析，而模块注册的是 `PaymentIntakeService` 类 token，导致启动失败：

```text
Nest can't resolve dependencies of the PaymentInternalController (?, PAYMENT_RECOVERY_WORKER)
```

### 3.2 修复方式

改为运行时值导入：

```ts
// Value import is required so emitted design:paramtypes resolves the class token.
// PaymentRecoveryWorker remains type-only because its token is injected explicitly.
import { PaymentIntakeService } from './payment-intake.service';
import type { PaymentRecoveryWorker } from './payment-worker';
```

未伪造 `Function` provider，未使用空对象 provider，未绕过 DI，未隐藏启动错误。

编译后元数据确认：

```js
__param(1, Inject(PAYMENT_RECOVERY_WORKER))
__metadata("design:paramtypes", [payment_intake_service_1.PaymentIntakeService, Function])
```

第一参数已是 `PaymentIntakeService` 类 token；第二参数继续由显式 token 注入。

### 3.3 启动链路后续缺陷

修复第一处后，官方启动继续暴露 `RefundModule` 中 Buyer 守卫依赖不可见：

1. `BuyerSessionService` 不可见；
2. `BuyerCookieService` 不可见。

修复：

- `BuyerModule` 导出 `BuyerCookieService`、`BuyerSessionService`、`BuyerSessionGuard`、`BuyerCsrfGuard`；
- `RefundModule` 导入 `BuyerModule`。

未改变任何 Buyer 身份语义、权限语义或退款业务语义，仅补齐 NestJS 模块可见性。

### 3.4 全 API 同类缺陷检查

使用 TypeScript AST 全量扫描 252 个 API 源文件，识别“type-only import 且构造参数无 @Inject”的未解析 DI 风险：

```text
unresolved_type_only_di_count: 0
status: PASS
```

证据：

- `evidence/P0_A_C_DI_SCAN.js`
- `evidence/P0_A_C_DI_SCAN_RESULT.json`

结论：当前 API 无剩余未解析 type-only DI 注入。

## 4. 官方构建与 dist 对齐

官方构建命令：

```bash
pnpm --filter @gcos/api build
```

结果：

```text
Exit Code: 0
status: PASS
```

构建前当前 dist 均非破坏性归档，未删除：

```text
apps/api/dist_pre_p0a_r1_20261205
apps/api/dist_pre_consolidated_20261205
apps/api/dist_pre_consolidated_2_20261205
apps/api/dist_pre_consolidated_3_20261205
```

未发现 `package.json` 启动脚本引用任何历史归档 dist。正式启动入口仍为：

```json
"start": "node dist/main.js"
```

关键产物哈希：

| 文件 | SHA-256 |
|---|---|
| `dist/main.js` | `e964bc7a4bc8e909980baac6889e0c882112e6e19503986cb4fb72ab7c02d371` |
| `dist/payment-intake/payment-internal.controller.js` | `0e914104df5f20bec6171d4afdc603e7942ad8be93665114194cf95b978028c7` |
| `dist/refund/refund.service.js` | `4e85bbdfdf3c51103507ff74eed19e1527779b70ef81247798de1a65ca85ce11` |
| `dist/refund/refund.module.js` | `a2cb16b9721ff31e087f8ebc53b4fe89ae62b10968b0017d1064fda6673122c8` |
| `dist/refund/adapters/fail-closed-unknown-recovery-evidence.adapter.js` | `cbbc3b158ba756ad90f02e15fb47919da521d061e60a8e00cf092ed2194f5a9e` |
| `dist/refund/adapters/order-binding-unknown-recovery.adapter.js` | `af8e1d025ba509795b5e14b0aee37a7887f6b917e735b2a568f533c8aca3b4e1` |

全量 dist 清单：`evidence/P0_A_C_FINAL_DIST_SHA256.txt`

启动模块图：

```json
{
  "status": "PASS",
  "entry": "dist/main.js",
  "entry_exists": true,
  "dist_module_count": 157,
  "loads_refund_service": true,
  "loads_fail_closed_adapter": true,
  "loads_order_binding_adapter": true,
  "reachable_old_gcc_recovery_branch_files": []
}
```

编译产物安全验证：

```text
default_fail_closed: PASS
arbitrary_64hex_digest_denied: PASS
duplicate_recovery_single_posting: PASS
```

## 5. 真实 NestJS 运行态启动与 DI 证据

隔离启动条件：

- 工作目录：`apps/api`
- 入口：`node dist/main.js`
- 隔离端口：`43902`
- dummy DB / Redis / MinIO 配置
- `NODE_OPTIONS=--require` 预加载探针，仅 stub `pg` / `ioredis` / `bullmq`
- 未连接真实 Provider，未触碰真实资金，未执行 Migration/SQL

实际运行结果：

```text
exit_code: 0
runtime.cwd: .../GCOS_WORKSPACE_20261127/apps/api
runtime.argv1: .../apps/api/dist/main.js
runtime.api_port: 43902
health_probe.statusCode: 404
```

`404` 表示 HTTP 监听器可达，但 `/api/v1/health` 不是当前注册路径；不将健康端点本身声明为 PASS。

NestJS 默认 DI 证据：

```text
refund_service_class: RefundService
evidence_adapter_class: FailClosedUnknownRecoveryEvidenceAdapter
evidence_adapter_is_fail_closed: true
evidence_lookup_identity_matches_di: true
binding_lookup_identity_matches_di: true
default_evidence_result.kind: UNAVAILABLE
default_evidence_result.reasonCode: PROVIDER_AUTHORITATIVE_EVIDENCE_MISSING
env_override_names: []
historical_dist_modules: []
```

结论：正式 app 启动成功，默认 DI 使用 fail-closed 证据适配器，未发现运行态覆盖，历史 dist 未进入加载链路。

证据：

- `evidence/P0_A_C_RUNTIME_PROBE.js`
- `evidence/P0_A_C_RUNTIME_PROBE.json`
- `evidence/P0_A_C_BOOTSTRAP_STDOUT.log`

运行后状态：端口 `43902` 未监听，GCOS API `dist/main.js` 进程数 `0`。

## 6. NestJS 运行态退款负向验证

负向测试从 `apps/api/dist/refund/refund.module.js` 编译 NestJS TestingModule，覆盖真实编译模块和 Nest 解析出的 `RefundService`。默认场景不覆盖证据适配器；仅“authority-shaped digest mismatch”场景使用负向 fixture 返回权威形状证据，用于证明域校验拒绝，不声明为真实 Provider 权威证据。

| 场景 | 返回 | 状态 | generation | posting | revocation |
|---|---|---|---:|---:|---:|
| default fail-closed | `REFUND_AUTHORITATIVE_EVIDENCE_MISSING` | UNKNOWN | 不变 | 0 | 0 |
| Binding 缺失 | `NO_AUTHORITATIVE_BINDING` | UNKNOWN | 不变 | 0 | 0 |
| 任意 64-hex digest | `PROVIDER_AUTHORITATIVE_EVIDENCE_MISSING` | UNKNOWN | 不变 | 0 | 0 |
| 调用方传 SUCCEEDED | `PROVIDER_AUTHORITATIVE_EVIDENCE_MISSING` | UNKNOWN | 不变 | 0 | 0 |
| 金额不一致 | `AMOUNT_MISMATCH` | UNKNOWN | 不变 | 0 | 0 |
| 币种不一致 | `CURRENCY_MISMATCH` | UNKNOWN | 不变 | 0 | 0 |
| Binding digest 不可重算 | `BINDING_DIGEST_UNVERIFIABLE` | UNKNOWN | 不变 | 0 | 0 |
| generation 不匹配 | `REFUND_STATE_CONFLICT` | UNKNOWN | 不变 | 0 | 0 |
| 重复恢复 | fulfilled 0 / rejected 2 | UNKNOWN | 不变 | 0 | 0 |
| 权威形状证据 digest 不一致 | `EVIDENCE_DIGEST_MISMATCH` | UNKNOWN | 不变 | 0 | 0 |
| 不同 order item 并发拒绝 | fulfilled 0 / rejected 2 | 两侧 UNKNOWN | 不变 | 0 | 0 |

所有负向场景均保持：

```text
ledgerStatus: NOT_ATTEMPTED
providerFundSource: UNKNOWN
```

未观察到：

- `GCOS_CASH_CLEARING` 写入；
- Ledger posting；
- entitlement revocation；
- 成功 UNKNOWN 恢复。

结果：`NESTJS_RUNTIME_NEGATIVE_TESTS: PASS`

## 7. 并发、事务与故障边界

### 7.1 已验证

| 项目 | 结论 | 依据 |
|---|---|---|
| 同一 order item 重复恢复 | PASS | NestJS 运行态负向测试：0 fulfilled / 2 rejected / 0 posting |
| 不同 order item 并发恢复隔离性 | PASS_WITH_LIMITATIONS | NestJS TestingModule 内两个隔离 harness 并发均拒绝，无交叉状态变化；仅进程内 |
| PostgreSQL advisory transaction lock 与 DB 级并发 | PASS | 既有授权隔离库 `gcos_refund_r2_pg16_rt_001` 退款矩阵复验 102/102 PASS |
| 数据库事务失败回滚 | PASS | PG16 矩阵现有断言 |
| Ledger posting 与 entitlement DB 级一致性 | PASS | PG16 矩阵现有断言 |
| 客户端重试 / 重复请求 | PASS | PG16 矩阵 + NestJS 负向测试 |

PG16 矩阵结果：

```text
total: 102
pass: 102
fail: 0
blocked: 0
```

证据：

- `evidence/P0_A_C_REFUND_PG16_MATRIX.py`
- `evidence/P0_A_C_REFUND_PG16_TEST_RUN.log`
- `evidence/P0_A_C_REFUND_PG16_TEST_RESULTS.json`

### 7.2 未验证 / 不在授权范围

| 项目 | 状态 |
|---|---|
| 应用级跨进程 UNKNOWN 恢复并发 | NOT_TESTED |
| 过账成功但调用响应丢失 | NOT_TESTED |
| 服务进程中断与恢复后状态一致性 | NOT_TESTED |
| 真实 Provider 权威证据 retrieve | NOT_TESTED / BLOCKED_BY_PROVIDER_CONTRACT |
| 真实 Webhook 签名与密钥轮换 | NOT_TESTED / BLOCKED_BY_PROVIDER_CONTRACT |
| 生产环境部署与生产数据库 | NOT_AUTHORIZED |

上述项目不得计为 PASS。

## 8. 回归测试

| 项目 | 结果 |
|---|---|
| API typecheck | PASS |
| API 全量源码测试 | 536 passed / 159 skipped / 0 failed |
| Web 全量测试 | 113 passed / 0 failed |
| 定向 DI + P0-A + Refund controller + Buyer guard | 23 passed / 0 failed |
| 编译产物 runtime check | 3/3 PASS |
| NestJS runtime negative tests | 11/11 PASS |
| 隔离 PG16 退款矩阵 | 102/102 PASS |
| 官方 API build | PASS |

证据：

- `evidence/P0_A_C_API_FULL_TEST.log`
- `evidence/P0_A_C_WEB_TEST.log`
- `evidence/P0_A_C_COMPILED_RUNTIME_RESULT.json`
- `evidence/P0_A_C_RUNTIME_PROBE.json`

## 9. 冻结边界

变更审计覆盖 329 个源码/Migration 文件，实际仅 3 个修改 + 1 个新增。未发现以下冻结范围变更：

- PAY-SM；
- PAY-EI；
- Financial Ledger v1；
- Refund R2；
- Migration 0024；
- Migration 0025；
- Migration 0027；
- 权威 V2 Migration 控制 SQL。

未执行 Migration、SQL、RLS、角色、GRANT、DEFINER 修改。未连接真实 Provider，未触碰真实资金，未修改生产配置或部署，未启动 P0-B/C/D，未授权 F/G/H。

## 10. 剩余阻断清单

### BLOCKER-1：Provider 权威证据合同未闭合

```text
STATUS: BLOCKED_BY_PROVIDER_CONTRACT
IMPACT: P0_04_CLOSURE / P0_A_FULL_CLOSURE / COMMERCIAL_RELEASE
```

未取得真实 Provider Retrieve API、正式合同、权威字段、状态枚举、签名与密钥轮换协议。当前默认适配器保持 fail-closed 是正确的安全状态，但不是真实 Provider 权威证据链完成。

### BLOCKER-2：应用级跨进程与故障恢复未执行

```text
STATUS: NOT_TESTED
IMPACT: FULL_RUNTIME_CONCURRENCY_AND_FAULT_ACCEPTANCE
```

PG16 DB 级并发与回滚已验证，但应用级跨进程恢复、响应丢失、服务中断恢复仍缺少授权环境或 harness。不得由 DB 级 PASS 推断应用级 PASS。

### 非阻断历史事项

- `/api/v1/health` 返回 404，但 HTTP 监听器可达；健康端点路径问题不构成 P0-A 安全风险。
- `P0_A_R1_ARTIFACT_HASH_MANIFEST.md` 中 `refund-unknown-evidence.js` 的历史转录多余字符未在本任务修改；当前 dist 实际哈希与构建输出一致，已在前序 R2 报告中记录勘误建议。

## 11. 证据 SHA-256 索引

| 证据 | SHA-256 |
|---|---|
| `evidence/P0_A_C_BACKUP_EVIDENCE.md` | `4a112b038f3dd4d3daf41c0a17e98c98bd09649a8a7867867d0deb7316b953d7` |
| `evidence/P0_A_C_PRECHANGE_SOURCE_SHA256.json` | `9e39aa5552e69a568c944a763119d0353e59dfbb4253f95d7bf0a027eadcefa1` |
| `evidence/P0_A_C_POSTCHANGE_SOURCE_SHA256.json` | `d9ff9940989fbc76448d365d8bbca940132bcd7ad9a35c98ae6015cee014c245` |
| `evidence/P0_A_C_CHANGE_AUDIT.json` | `e40abf00f9b33951e003a649c62a3461e894df0fabd6f7bede474da21ba6da48` |
| `evidence/P0_A_C_DI_SCAN.js` | `8482c1997096503e37e67d0776f80148a2bbf6154c35908e4aa886122a4c2cd0` |
| `evidence/P0_A_C_DI_SCAN_RESULT.json` | `971ea2278f3ef99c5120349067deeeca7343045c039a02a22ea93b9d3c3495bd` |
| `evidence/P0_A_C_RUNTIME_PROBE.js` | `c96850ad8aa33e0dd8c1bd62ee3df5c94bc81d330e4e7aed6202d4c1d887711ea` |
| `evidence/P0_A_C_RUNTIME_PROBE.json` | `98b909c58c6ff13e3f25c4286e03ed7369a6abaf9dc91ed091d1e44f39ccc6eb8` |
| `evidence/P0_A_C_BOOTSTRAP_STDOUT.log` | `39b56ddd70a43d3568c1d178adc77f348242498f3797974764bb0616320ff2785` |
| `evidence/P0_A_C_ENTRYPOINT_GRAPH_RESULT.json` | `b990ba4ed4e47e7e09f15890582c3b5d977d377665c8e26bb27c0611b0c44d467` |
| `evidence/P0_A_C_COMPILED_RUNTIME_RESULT.json` | `4c38bbf6a6723a946910d16b750a24a734d42205d14e9fdad330c3a60f5779eba` |
| `evidence/P0_A_C_FINAL_DIST_SHA256.txt` | `728e75ca379901d935b343dd31da69e37f638752702bd77c02f13936199bb041a` |
| `evidence/P0_A_C_API_FULL_TEST.log` | `9a0b52ff68ea8c6529b33fb92c8a2bf6961d1ff718d17101e807033c9a488a514` |
| `evidence/P0_A_C_WEB_TEST.log` | `a4dbce3cac986aef032344b11b3d20a66ca41bb2643a0950d01fd79c45dffb625` |
| `evidence/P0_A_C_REFUND_PG16_MATRIX.py` | `954afe94b2bb4f08193e75628b9f6ec1a072bbde9f1f44d30aa6daf983599edf0` |
| `evidence/P0_A_C_REFUND_PG16_TEST_RUN.log` | `6e9ebd15087db2f9d363f71d7de01bff1a47c90815e3e1ab1dbabb0f49edd818d` |
| `evidence/P0_A_C_REFUND_PG16_TEST_RESULTS.json` | `6b299d3cd2879bd3092954a62d8dcfd52530499da450816f0f61f53416c335c9e` |

## 12. 最终语义

```text
本次综合修复与目标范围内验证：PASS
P0-A 完整关闭：BLOCKED_BY_PROVIDER_CONTRACT
P0-04 最终关闭：NO
商业发布 READY：NO
F/G/H：NOT_AUTHORIZED
```

不得将本报告的 `CONSOLIDATED_IMPLEMENTATION_STATUS: PASS` 解释为 P0-A 无保留关闭，也不得解释为真实 Provider 权威证据链完成或商业发布就绪。
