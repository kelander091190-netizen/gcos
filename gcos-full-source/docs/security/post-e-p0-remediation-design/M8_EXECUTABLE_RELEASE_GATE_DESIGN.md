# M8 Executable Go / No-Go Release Gate Design

任务：`GCOS-COMMERCIAL-V1-POST-E-P0-REMEDIATION-DESIGN-001` 阶段 F  
性质：DESIGN_ONLY  
结论：**M8 GATE DESIGN: PASS_WITH_LIMITATIONS**  
限制：当前工作区不是 Git 仓库、baseline manifest 缺失、浏览器 E2E 缺失、真实 Provider 合同与能力审批未闭合。

---

## 1. 设计目标

建立可执行、可审计的发布决策门禁，使任何商业发布决策都必须基于完整证据，而不是基于 CI PASS、开发阶段完成、Mock PASS 或人工口头确认。

必须明确：

```text
CI PASS != 商业发布批准
开发阶段完成 != 真实资金操作授权
Mock / Sandbox PASS != Live Provider 已获准
PG16 Runtime PASS != 生产环境 READY
创始人阶段批准 != 后续阶段自动授权
```

发布门禁必须输出：

1. 机器可读状态：`M8_RELEASE_STATUS.json`
2. 人类可审计报告：`M8_RELEASE_EVIDENCE_REPORT.md`
3. 阻断项清单：`M8_BLOCKERS.md`
4. 创始人 Go/No-Go 决策记录模板。

---

## 2. 当前证据基线

### 2.1 当前 CI

文件：`.github/workflows/ci.yml`

当前步骤：

```text
pnpm install --frozen-lockfile
pnpm verify:baseline
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
@gcos/contracts validate:openapi
pnpm build
git grep 密钥扫描
```

结论：这是构建/静态检查型流水线，不是发布门禁。

### 2.2 缺失证据

| 项目 | 当前状态 |
|---|---|
| Baseline Manifest | `scripts/verify-baseline.mjs` 查找 `GCOS_M0_BASELINE_MANIFEST.md`，文件缺失，命令退出码 2 |
| Git commit/diff/tag | 工作区无 `.git`，`git status`、`git tag -l` 均失败 |
| 浏览器 E2E | 无 Playwright/Cypress/Puppeteer 配置、依赖或测试代码；无截图/录屏 |
| PG16 Runtime | 存在归档服务层证据，但不是生产部署证据 |
| Migration Registry | 有脚本与归档验证，但未进入 CI |
| Provider 合同/能力审批 | 未闭合 |
| 安全、法务、财务、运营审查 | 无可执行签核记录 |
| 创始人最终 Go/No-Go | 不存在 |
| MUST 规则保护 | 无机器强制检查 |

### 2.3 已有但不能越权解释的证据

- `RELEASE_ACCEPTANCE_POLICY.md` 是 ACTIVE 制度文本，但不是执行证据。
- E 阶段 PG16 12/12 PASS 是隔离测试证据，不是生产发布证据。
- Post-E 审计报告是安全诊断，不是整改完成证据。
- CURRENT 备份是版本保存证据，不是发布批准。

---

## 3. 门禁输入模型

### 3.1 证据类别

| 类别 | 必填证据 | 缺失处理 |
|---|---|---|
| 源码质量 | typecheck、lint、format:check、test、build | BLOCK |
| Baseline | `GCOS_M0_BASELINE_MANIFEST.md`、verify 输出 | BLOCK |
| 版本控制 | Git HEAD、commit、diff、tag、clean status | BLOCK |
| API 契约 | OpenAPI lint、frozen contract SHA | BLOCK |
| Migration | Registry verify、Up/Down 生命周期、SHA、rollback | BLOCK |
| PG16 Runtime | 隔离环境测试、结果 JSON、日志、fail-closed 验证 | BLOCK |
| 浏览器 E2E | 真实浏览器流程、截图/录屏、断言输出 | BLOCK |
| 安全 | Post-E P0 全部关闭证据、负向测试、验签/Registry 证据 | BLOCK |
| Provider | 合同、官方文档、能力审批、Sandbox/Live 边界 | BLOCK |
| 财务 | Ledger v1 observation-only、无虚假 Journal、资金流说明 | BLOCK |
| 法务/KYB | 身份/KYB、税务、条款、数据处理审查 | BLOCK |
| 运营 | 人工调查、退款、对账、告警、runbook | BLOCK |
| 备份 | POLICY-004 正式备份、SHA、CRC、restore sample、CURRENT | BLOCK |
| 创始人签核 | 明确 Go/No-Go 决策 | BLOCK |

### 3.2 机器可读状态

设计输出示例：

```json
{
  "gateId": "M8-RELEASE-GATE",
  "evaluatedAt": "ISO-8601",
  "workspaceRoot": "...",
  "sourceVersion": {
    "gitHead": null,
    "tag": null,
    "clean": null
  },
  "checks": [
    {
      "id": "TYPECHECK",
      "status": "PASS | FAIL | SKIPPED | NOT_VERIFIABLE",
      "evidenceRef": "...",
      "sha256": "...",
      "blocking": true
    }
  ],
  "summary": {
    "pass": 0,
    "fail": 0,
    "skipped": 0,
    "notVerifiable": 0,
    "blockers": []
  },
  "decision": "NO_GO | PENDING | GO"
}
```

严格规则：

- `SKIPPED` / `PENDING` / `UNKNOWN` / `NOT_VERIFIABLE` 不得计为 PASS。
- 任何 blocking check 非 PASS，`decision` 必须为 `NO_GO` 或 `PENDING`，不得为 GO。
- 人类签核不能替代机器证据。
- 机器全部 PASS 也不能自动产生创始人批准。

---

## 4. 门禁阶段设计

### 4.1 Stage 0：版本与基线锁定

必须：

1. 确认 Git 仓库存在。
2. 工作区 clean。
3. 记录 HEAD、commit message、author、timestamp。
4. 创建或确认 release tag。
5. 生成 `GCOS_M0_BASELINE_MANIFEST.md`。
6. 执行 `verify:baseline` PASS。
7. 锁定 SHA-256 manifest。

当前阻断：

```text
NO_GIT_REPOSITORY
BASELINE_MANIFEST_MISSING
```

### 4.2 Stage 1：静态质量门禁

必须：

- `pnpm typecheck`
- `pnpm lint`
- `pnpm format:check`
- `pnpm test`
- `pnpm build`
- OpenAPI validate
- 密钥扫描
- `verify:migration-ledger`

当前状态：

- 部分脚本存在。
- 全仓 lint/format 有历史债务。
- `verify:baseline` 不可用。
- `verify:migration-ledger` 未进入 CI。
- 不得把历史债务静默忽略。

### 4.3 Stage 2：隔离运行态门禁

必须：

- PG16 独立隔离数据库。
- Migration Up/Down 生命周期。
- RLS、DEFINER、role、outbox、worker、幂等、conflict、fail-closed 测试。
- 结果 JSON 与日志归档。
- 对 `PASS_WITH_DISCLOSED_HARNESS_ERROR` 等状态单独判定，不得自动包装为 PASS。

当前状态：已有归档服务层证据，但不能替代本轮发布版本的重新验证。

### 4.4 Stage 3：浏览器 E2E 门禁

必须覆盖真实浏览器主要流程：

- Buyer 注册/登录。
- Cart → Quote → Checkout → Mock Pay。
- 商家订单查看。
- 平台退款提交/解析入口。
- 平台 Ledger/Risk 只读页面。
- 关键负向提示与权限拒绝。
- 截图/录屏、控制台错误、网络失败记录。

当前状态：不存在，BLOCK。

### 4.5 Stage 4：安全整改门禁

必须满足：

- SEC-01 仍 PASS，不回退。
- P0-01 M8 门禁实施并验证。
- P0-02 Webhook 安全实施并被负向测试覆盖。
- P0-03 Capability Registry 全入口覆盖并验证。
- P0-04 `resolveUnknown` 证据链实施并通过负向测试。
- P1/P2 要么关闭，要么被创始人明确接受为发布风险并有补偿控制。
- 所有 Provider 具体细节不得伪造。

当前状态：全部 P0 OPEN，BLOCK。

### 4.6 Stage 5：外部依赖与合规门禁

必须：

- Provider 合同和官方文档。
- Provider 能力审批与商户账户证明。
- Webhook 签名/轮换协议。
- Retrieve API、退款、对账、结算、Payout 契约。
- KYB/KYC、税务、条款、隐私与数据处理审查。
- 法务/财务/安全/运营签核。

当前状态：NOT_VERIFIABLE / BLOCKED。

### 4.7 Stage 6：创始人最终决策

机器门禁全部 PASS 后，仍需创始人明确：

```text
GO
NO_GO
CONDITIONAL_GO（必须列出条件与残余风险）
```

禁止自动批准。禁止把阶段授权解释为最终 Go。

---

## 5. 发布决策矩阵

| 状态 | 含义 |
|---|---|
| `GO` | 所有 blocking checks PASS，且创始人明确 GO |
| `CONDITIONAL_GO` | 创始人明确接受残余风险与条件，且条件可执行、可审计 |
| `PENDING` | 证据仍可补齐，等待流程 |
| `NO_GO` | 存在任一阻断项或创始人未批准 |
| `NOT_VERIFIABLE` | 缺外部依赖，不能判定 |

当前建议状态：

```text
M8_RELEASE_STATUS: NO_GO
```

原因：四项 P0 未关闭，且版本、baseline、浏览器 E2E、Provider 合同与创始人最终签核均缺失。

---

## 6. CI 与 M8 的关系

CI 只负责：

- 提交级快速反馈。
- 静态检查。
- 单元测试。
- 契约 lint。
- 密钥扫描。
- 未来可加入 migration ledger verify。

M8 门禁负责：

- 版本锁定。
- 完整证据链。
- 隔离运行态。
- 浏览器 E2E。
- 外部依赖与合规。
- 创始人决策。

不得把 CI PASS 写成 M8 PASS。

---

## 7. 文件输出设计

| 文件 | 内容 |
|---|---|
| `M8_RELEASE_STATUS.json` | 机器可读状态 |
| `M8_RELEASE_EVIDENCE_REPORT.md` | 人类审计报告 |
| `M8_BLOCKERS.md` | 阻断项、责任、证据路径、解除条件 |
| `M8_CHECKS/*.json` | 每项检查原始输出 |
| `M8_SHA256_MANIFEST.txt` | 证据 SHA-256 |
| `M8_FOUNDER_DECISION.md` | 创始人 Go/No-Go 决策模板 |

---

## 8. 测试设计

### 8.1 门禁自身测试

- 所有检查 PASS 且创始人 GO → GO。
- 任一检查 FAIL → NO_GO。
- 任一检查 SKIPPED → 不得 GO。
- 任一检查 NOT_VERIFIABLE → 不得 GO。
- 创始人未签核 → 不得 GO。
- 证据 SHA 不匹配 → NO_GO。
- 证据过期 → NO_GO。
- Manifest 缺项 → NO_GO。

### 8.2 负向测试

- 伪造 Git tag。
- baseline manifest 缺失。
- 浏览器 E2E 只有日志无截图。
- PG16 结果存在但没有命令/输入/日志。
- P0 报告声称完成但负向测试缺失。
- Provider 能力无审批证据。
- CURRENT 备份未验证。

---

## 9. 当前阻断清单

```text
BLOCK-M8-01: 工作区非 Git 仓库
BLOCK-M8-02: GCOS_M0_BASELINE_MANIFEST.md 缺失
BLOCK-M8-03: 浏览器 E2E 与截图/录屏缺失
BLOCK-M8-04: P0-01~P0-04 未关闭
BLOCK-M8-05: Provider 合同/API/能力审批未闭合
BLOCK-M8-06: 法务/财务/运营/安全签核缺失
BLOCK-M8-07: MUST 规则保护未实施
BLOCK-M8-08: 创始人最终 Go/No-Go 决策缺失
```

---

## 10. 设计结论

```text
M8_GATE_DESIGN_STATUS: PASS_WITH_LIMITATIONS
M8_GATE_IMPLEMENTED: NO
CURRENT_M8_RELEASE_STATUS: NO_GO
SOURCE_MODIFIED: NO
DATABASE_MODIFIED: NO
REAL_FUNDS_TOUCHED: NO
F_G_H_AUTHORIZED: NO
IMPLEMENTATION_AUTHORIZED: NO
```

本设计定义可执行发布门禁；不表示已实施，不表示商业发布 READY。
