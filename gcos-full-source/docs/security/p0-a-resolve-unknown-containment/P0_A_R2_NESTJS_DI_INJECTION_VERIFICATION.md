# P0-A-R2 NestJS DI 注入验证报告

- 任务编号：`GCOS-POST-E-P0-A-R2-RUNTIME-SECURITY-VERIFICATION-001`

## 1. 结论

```text
COMPILED_DI_CONFIGURATION: PASS
RUNTIME_DI_VERIFICATION: BLOCKED
DEFAULT_FAIL_CLOSED_RUNTIME_CONFIRMED: NO
ENV_OVERRIDE_RUNTIME_CONFIRMED: NO
DI_ADAPTER_OVERRIDE_DETECTED: NO
```

当前编译产物中的 DI 注册关系是正确的：`REFUND_UNKNOWN_RECOVERY_EVIDENCE` 绑定 `FailClosedUnknownRecoveryEvidenceAdapter`，`RefundService` 注入该 token。但完整 NestJS 应用未能启动，因此无法从实际容器证明 `RefundService.evidenceLookup` 的运行态对象身份与默认适配器行为。

## 2. 编译产物 DI 配置核验

`apps/api/dist/refund/refund.module.js` 中存在：

```js
{ provide: refund_tokens_1.REFUND_UNKNOWN_RECOVERY_EVIDENCE,
  useClass: fail_closed_unknown_recovery_evidence_adapter_1.FailClosedUnknownRecoveryEvidenceAdapter }
```

`RefundService` 工厂注入列表包含：

```text
REFUND_REPOSITORY
REFUND_MOCK_ADAPTER
REFUND_LEDGER
REFUND_ENTITLEMENT_REVOCATION
REFUND_UNKNOWN_RECOVERY_BINDING
REFUND_UNKNOWN_RECOVERY_EVIDENCE
```

`apps/api/dist/refund/refund.service.js` 构造函数将第六个参数保存为：

```js
this.evidenceLookup = evidenceLookup;
```

编译产物模块图继续显示：

```json
{
  "status": "PASS",
  "entry": "dist/main.js",
  "loads_refund_service": true,
  "loads_fail_closed_adapter": true,
  "loads_order_binding_adapter": true,
  "reachable_old_gcc_recovery_branch_files": []
}
```

上述仍是静态/编译产物证据，不等同于 NestJS 容器运行态证据。

## 3. 运行环境覆盖检查

启动前相关环境变量名称检查未发现：

```text
REFUND_UNKNOWN_RECOVERY_EVIDENCE
UNKNOWN_RECOVERY
EVIDENCE_ADAPTER
```

隔离启动命令中也没有设置任何覆盖 refund evidence 适配器的环境变量或测试配置。

但运行态探针原计划执行的 `app.get(REFUND_UNKNOWN_RECOVERY_EVIDENCE)` 对象身份检查没有发生，因为 Nest 应用未启动。因此：

```text
ENV_OVERRIDE_RUNTIME_CONFIRMED: NO
DI_ADAPTER_OVERRIDE_DETECTED: NO
```

这里“未检测到覆盖”只表示当前静态配置和启动命令中没有发现覆盖，不代表运行态证明。

## 4. 隔离启动失败对 DI 验证的影响

隔离探针通过 `--require` 注入，捕获 `NestFactory.create()` 返回的应用实例；若成功，计划验证：

- `app.get(REFUND_UNKNOWN_RECOVERY_EVIDENCE)` 是否为 `FailClosedUnknownRecoveryEvidenceAdapter`；
- `RefundService.evidenceLookup` 是否与 DI 解析出的证据适配器为同一对象；
- `RefundService.bindingLookup` 是否与 DI 解析出的 binding 适配器为同一对象；
- `adapter.retrieve()` 是否返回 `UNAVAILABLE / PROVIDER_AUTHORITATIVE_EVIDENCE_MISSING`；
- 实际加载模块是否包含历史 dist 路径。

实际失败：

```text
Nest can't resolve dependencies of the PaymentInternalController (?, PAYMENT_RECOVERY_WORKER)
```

因此 `NestFactory.create()` 未返回 app，运行态探针输出文件 `P0_A_R2_RUNTIME_PROBE.json` 未生成。

## 5. 阻断根因

`apps/api/src/payment-intake/payment-internal.controller.ts` 中第一参数使用 type-only import：

```ts
import type { PaymentIntakeService } from './payment-intake.service';

constructor(
  private readonly intake: PaymentIntakeService,
  @Inject(PAYMENT_RECOVERY_WORKER) private readonly worker: PaymentRecoveryWorker,
) {}
```

编译产物 `apps/api/dist/payment-intake/payment-internal.controller.js` 生成：

```js
__metadata("design:paramtypes", [Function, Function])
```

Nest 因此把第一参数当作 `Function` token 解析，而不是 `PaymentIntakeService` 类 token。该模块虽注册了 `PaymentIntakeService` provider，但 token 不匹配，导致全应用启动失败。

此问题不是 P0-A 新增、不是网络隔离桩造成、不在本任务修复授权内。

## 6. 建议整改方向（未实施）

需要另行授权源码修复后重新走备份、构建与 R2 验证。修复方向应是将第一参数显式绑定为稳定的注入 token，例如：

- 为 `PaymentIntakeService` 增加显式 `@Inject(PaymentIntakeService)`，并确保 `PaymentIntakeService` 是值导入而非 type-only import；或
- 定义专用 token 并在模块与控制器中一致使用。

本任务只记录建议，未修改源码、测试或编译产物。
