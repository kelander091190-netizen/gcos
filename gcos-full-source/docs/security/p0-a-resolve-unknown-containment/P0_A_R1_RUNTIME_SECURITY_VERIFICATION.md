# P0-A-R1 编译产物安全验证

- 任务编号：`GCOS-POST-E-P0-A-R1-DIST-ARTIFACT-SAFETY-ALIGNMENT-001`

## 1. 结论

```text
COMPILED_ARTIFACT_SECURITY_STATUS: PASS
DEFAULT_FAIL_CLOSED: PASS
ARBITRARY_DIGEST_DENIED: PASS
DUPLICATE_RECOVERY_SINGLE_POSTING: PASS
REAL_API_PROCESS_RUNTIME: NOT_EXECUTED
DB_REDIS_PROVIDER_CONNECTED: NO
REAL_FUNDS_TOUCHED: NO
```

本验证在官方 `nest build` 重新生成的 `apps/api/dist` 上执行。验证脚本只加载编译后的退款领域模块与测试 helper，不 bootstrap NestJS，不连接 DB / Redis / Provider，不访问真实资金接口。

## 2. 验证脚本

路径：

```text
docs/security/p0-a-resolve-unknown-containment/evidence/P0_A_R1_COMPILED_RUNTIME_CHECK.js
```

SHA-256：

```text
456dd7cfb1eddf23284f4d1571a1f4d5abcd1be543f1c5536750718a36b00ed4
```

执行命令：

```bash
NODE_PATH="E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/apps/api/node_modules" \
node "E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/docs/security/p0-a-resolve-unknown-containment/evidence/P0_A_R1_COMPILED_RUNTIME_CHECK.js" \
"E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/apps/api/dist"
```

## 3. 官方构建后结果

```json
{
  "dist": "E:\\AI智能\\2026-11-27-22-41-29\\GCOS_WORKSPACE_20261127\\apps\\api\\dist",
  "checks": [
    ["default_fail_closed", "PASS"],
    ["arbitrary_64hex_digest_denied", "PASS"],
    ["duplicate_recovery_single_posting", "PASS"]
  ],
  "status": "PASS"
}
```

## 4. 检查项说明

### 4.1 default fail-closed

生产默认证据适配器不可用时，`resolveUnknown()` 必须失败关闭。

实际断言：

- 错误码：`REFUND_AUTHORITATIVE_EVIDENCE_MISSING`
- reason code 包含：`PROVIDER_AUTHORITATIVE_EVIDENCE_MISSING`
- 退款状态保持：`UNKNOWN`
- `providerFundSource` 保持：`UNKNOWN`
- ledger posting 调用数：`0`
- entitlement revocation 调用数：`0`

结论：PASS。

### 4.2 arbitrary 64-hex digest denied

任意 64 位十六进制 digest 不能作为权威证据触发成功恢复。

实际断言：

- 未提供可信权威证据时，即使输入符合 digest 格式，也必须失败关闭；
- 不推进金融状态；
- 不写入 `GCOS_CASH_CLEARING`；
- 不触发 Ledger posting；
- 不触发 entitlement revocation。

结论：PASS。

### 4.3 duplicate recovery single posting

重复 / 并发恢复尝试不能产生重复 posting。

实际断言：

- 多次恢复尝试中，最多一次成功进入授权后状态；
- 重复调用拒绝并保持安全状态；
- helper 中 ledger posting 调用不超过一次。

结论：PASS。

## 5. 静态 GCOS_CASH_CLEARING 检查

对官方构建产物中的核心文件执行文本检索：

```text
apps/api/dist/refund/refund.service.js
```

检索模式：

```text
GCOS_CASH_CLEARING|providerFundSource:\s*input\.resolution
```

结果：无匹配。

这证明旧分支：

```js
providerFundSource: input.resolution === 'SUCCEEDED' ? 'GCOS_CASH_CLEARING' : record.providerFundSource
```

未进入当前正式 `refund.service.js`。

注意：`mock-refund.adapter.js` 中仍存在正常 Mock 退款执行链路的 `GCOS_CASH_CLEARING` 字段；该字段不属于 P0-A `resolveUnknown()` UNKNOWN 恢复分支，且 P0-A 独立验收已单独归因。真实 Provider 接入时必须重新评估。

## 6. 证据层级区分

| 层级 | 本任务是否执行 | 结论 |
|---|---:|---|
| 静态源码检查 | 是 | P0-A 源码未改，Binding / fail-closed 逻辑保持 |
| 隔离 TypeScript 编译 | 是 | 编译成功，哈希与 P0-A 验收产物一致 |
| 官方 `nest build` | 是 | PASS |
| 编译产物加载级验证 | 是 | 三项安全验证 PASS |
| 静态启动模块图检查 | 是 | 启动入口加载安全产物 |
| NestJS 完整启动 | 否 | 未执行 |
| 真实 DB / Redis 连接 | 否 | 未执行 |
| 真实 Provider 回查 | 否 | 未执行 |
| 真实资金 / 退款 / 结算 | 否 | 未执行 |
| 生产部署 | 否 | 未执行 |

因此，本报告的 PASS 是**编译产物安全验证 PASS**，不是真实 API 运行态 PASS。

## 7. 边界结论

本任务验证的是：官方构建产物不再携带旧 UNKNOWN 恢复分支，且 fail-closed 行为在编译产物中保持有效。

未验证、未授权、未执行的内容不得由本报告推定通过：P0-04 Provider 权威证据合同、真实 Provider 接入、真实资金流、生产环境部署、F/G/H 阶段。
