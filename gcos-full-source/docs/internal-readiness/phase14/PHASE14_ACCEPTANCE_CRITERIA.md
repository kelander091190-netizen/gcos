# Phase 14 验收标准

任务编号：`GCOS-PHASE14-READINESS-GAP-CONSOLIDATION-001`  
适用范围：Phase 14 启动前范围核定及创始人批准后的内部实施路径。  
注意：本文件定义门槛，不表示任何实施已获授权或已执行。

## 1. 判定等级

| 等级 | 含义 |
|---|---|
| `PASS` | 全部标准满足，证据齐全且可追溯 |
| `PASS_WITH_GAPS` | 核心门槛满足，但保留已登记且不影响当前阶段目标的风险 |
| `BLOCKED` | 依赖外部事实、缺失凭证或新授权，无法判定通过 |
| `NOT_TESTED` | 明确未执行；必须写明原因，不得记为通过 |
| `NOT_READY` | 商业发布或真实资金路径未就绪 |

## 2. 通用门槛

以下门槛适用于所有 Phase 14 实施工作：

1. 无生产数据库、生产 Provider、真实资金、真实身份资料、生产邮件、云部署或商业 MFA enforce 操作。
2. PAY-SM、Checkout、Refund R2、FeeLine、Financial Ledger、冻结 Migration、两个 Guard 与 M0 baseline 无变更。
3. `COMMERCIAL_RELEASE: NOT_READY`；Mock/隔离 PG16/NOOP 证据不得被写成真实能力。
4. 全量 gate 输出 exit code 与证据路径；skipped 单列原因，不计入 passed。
5. 租户上下文只由 `SessionGuard` 派生；不接受客户端 `tenantId`；跨租户负向测试通过。
6. 金额以 minor unit 字符串表示，按币种分组，不做隐性 FX；不显示可提现余额。
7. 真实代码变更前按 POLICY-004 完成 `--code-change --no-prune` 备份并验 CRC/恢复样本；无代码变更不建备份。
8. 所有新文件、修改文件、测试命令、日志与结论进入 `PHASE14-EVIDENCE-INDEX.json`。

## 3. 按工作流验收

### W14-A 持久化与事务

| ID | 缺口 | 验收标准 | 必需证据 | 判定 |
|---|---|---|---|---|
| DAT-05 | 隔离库控制表 | 文件级 Ledger 与隔离库 V2 控制表逐项对账；0027/0029/0036/0037–0039 差异闭合或书面豁免；生产库未触碰 | 前后 schema dump、控制表查询、apply 日志、差异表 | PASS / PASS_WITH_GAPS |
| DAT-02 | Ops 写路径与 Outbox | 业务行、audit、outbox 同事务；失败回滚；Worker fencing 与 dead-letter 重试可验证；无 memory/postgres 非原子双写 | PG16 真路径测试、事务日志、Worker 日志、负向测试 | PASS / BLOCKED |
| DAT-04 | at-least-once 语义 | 明确宣称 at-least-once；consumer 幂等键验证；3 条历史 DEAD_LETTER 保留；新事件可追踪 | 文档、测试日志、dead-letter 快照 | PASS |
| IN-04 | 非 create 幂等 | append evidence、reply、reopen、notification read 逐项实现幂等或保留明确限制；canonical hash 不存明文敏感信息 | 单测、API 测试、限制说明 | PASS / PASS_WITH_GAPS |

补充门槛：任何 Migration 都必须有独立编号、up/down、隔离 PG16 Up→Down→Up、权限/RLS/append-only 静态检查；不得修改冻结 Migration。

### W14-B 双 gate 与证据

| ID | 缺口 | 验收标准 | 必需证据 |
|---|---|---|---|
| DAT-06 | 双 gate | `GATE_UNIT_DEFAULT` 与 `GATE_INTEGRATION_ISOLATED` 两份报告齐全，exit code 明确；skipped 171 等项逐项列依赖与影响 | `PHASE14_GATE_REPORT.md`、gate 日志、skipped 明细 |
| SEC-05 | NOOP/MOCK 标签 | 报表、结算、治理视图、API 响应保留 `factMode`、`paymentMode`、NOOP 标签；静态测试禁止余额/可提现/payout_execute 字段 | 静态测试、API 响应样例、页面截图或 DOM 证据 |

不得把 `GATE_INTEGRATION_ISOLATED` 的 Mock/隔离结果并入 `GATE_UNIT_DEFAULT`，也不得把 skipped 归为 passed。

### W14-C 验收与客户就绪

| ID | 缺口 | 验收标准 | 必需证据 |
|---|---|---|---|
| PRD-01 | 隔离账号 | 账号仅存在隔离环境，角色最小权限，有有效期与回收方案；不提交真实 KYB/KYC | 授权记录、账号清单（不含秘密）、回收记录 |
| SEC-02 | authenticated E2E | 商户与平台关键路径点击通过；验证 401/403、角色差异、订单/退款/结算/报表只读与 W3 草稿保存；console error 0 | E2E 脚本、结果 JSON、截图、失败复现路径 |
| PRD-02 | 视觉回归 | 四类模板 × 三断点共 12 组基线；diff 阈值、人工评审清单、可访问性检查通过 | 截图基线、评审记录、diff 报告 |
| PRD-06 | 运营 SOP | 结算七状态、不可结算原因、证据来源、禁止表达和升级路径完整；用例覆盖“履约完成≠资金到账”等边界 | SOP 文档、抽检记录 |

若 `PRD-01` 未授权，`SEC-02` 判定必须为 `NOT_TESTED_NO_ISOLATED_CREDENTIALS`，不能用 API 401 或匿名 smoke 替代。

### W14-D 产品与权限决策

| ID | 缺口 | 验收标准 | 必需证据 |
|---|---|---|---|
| DEC-01 / SEC-01 | 平台权限边界 | Decision Request 明确 SUPPORT/VIEWER 与 onboarding 权限位；未裁决前权限不变；裁决后 role matrix/guard/controller 一致 | 决策文档、权限矩阵、负向测试 |
| IN-03 | 报表上限 | 400/200 上限被保留并标注，或经授权改为分页/受控聚合；UTC、按币种、RLS 与 Mock 标识不回退 | 报表响应、API 测试、迁移/函数证据 |
| DEC-04 / IN-01 | W3 高级设计 | 决策明确 Layout、Data Binding、自由画布边界；实现仍在唯一 PageDoc/schemaVersion 与共享 Renderer；无脚本/SQL/服务端函数注入 | 决策文档、Schema、安全测试、响应式测试 |
| DEC-09 / IN-05/06 | 架构债与产物 | 10 项遗留逐项关闭/豁免；重复产物仅做清单，未授权不删除 | 架构债登记、权威产物 manifest、SHA 清单 |

### W14-E 外部依赖准备

| ID | 范围 | 验收标准 | 判定 |
|---|---|---|---|
| EXT-01～EXT-11 | 文档准备 | 问题清单包含对象、证据要求、责任人、关闭条件；不连接、不提交、不授权 | PASS（仅准备） |
| EXT-01～EXT-11 | 实际事实 | 官方合同/确认、法律税务意见、Sandbox 凭证与验证、生产变更授权齐全 | BLOCKED 或 NOT_READY，直到外部证据到位 |

外部准备文档不得把任何 `PENDING_PROVIDER_CONFIRMATION` 或 `UNVERIFIED_FROM_OFFICIAL_DOCS` 写成 ENABLED。

## 4. 全局集中验收门槛

| 项目 | 门槛 | 当前可复用基线 |
|---|---|---|
| typecheck / lint / format / build | 全部 exit 0 | Phase 13 全 0 |
| 全量测试 | 无新增失败；skipped 单列 | Phase 13 1291 passed / 171 skipped |
| `verify:baseline` | 21/21 | Phase 13 PASS |
| `verify:migration-ledger` | 当前权威口径 PASS；运行库差异单独说明 | Phase 13 48 files PASS |
| 冻结守卫 | 2/2 匹配 | Phase 13 PASS |
| 安全回归 | 15/15 PASS | Phase 13 PASS |
| 敏感扫描 | 0 hit | Phase 13 564 文件 0 hit |
| 隔离运行态 | API/Worker/Web 启动、冒烟、停止后端口释放 | Phase 13 API 3102、Web 3000 |
| 浏览器 | 匿名 smoke PASS；authenticated 按授权判定 | Phase 13 4/4；authenticated NOT_TESTED |
| 资金边界 | 无真实 Provider/资金/Payout/余额字段 | Phase 13 PASS |

## 5. 商业试运行候选门槛

即使 Phase 14 内部实现全部通过，以下任一未闭合时仍不得进入商业试运行候选：

1. `DEC-02/03/06/07` 未完成书面裁决。
2. `EXT-01～EXT-10` 任一 P0 外部依赖未取得可接受证据。
3. `DAT-07` 在线 cutover 故障恢复证据缺失。
4. `SEC-02` authenticated 浏览器 E2E 缺失或 `SEC-03` MFA enforce 链路未验证。
5. 真实支付/退款/Payout/对账未完成 Provider 权威事实与内部账本一致性验证。
6. 生产数据库、生产部署或真实 Provider 未获得独立变更授权。

## 6. 最终判定模板

Phase 14 实施完成后允许使用的判定句式：

```text
PHASE14_IMPLEMENTATION: PASS_WITH_GAPS
INTERNAL_RELIABILITY: PASS_WITH_GAPS 或 BLOCKED（按实际）
ACCEPTANCE_EVIDENCE: PASS_WITH_GAPS
EXTERNAL_DEPENDENCY_ISOLATION: PASS
COMMERCIAL_RELEASE: NOT_READY
```

不得使用：

```text
COMMERCIAL_RELEASE: READY
PROVIDER_FUNDS_VERIFIED: true（除非 EXT-05/09 有外部证据）
REAL_PAYOUT_ENABLED: true（除非独立授权并验证）
MFA_ENFORCEMENT_ENABLED: true（除非 DEC-02/EXT-10 授权）
```

## 7. 结论

Phase 14 的验收核心不是“多做功能”，而是把可靠性、权限、证据与外部事实分层闭合。内部 PASS 只降低试运行风险，不构成商业发布授权。
