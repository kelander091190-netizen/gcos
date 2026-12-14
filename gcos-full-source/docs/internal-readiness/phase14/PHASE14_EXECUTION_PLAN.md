# Phase 14 执行计划（待创始人批准后生效）

任务编号：`GCOS-PHASE14-READINESS-GAP-CONSOLIDATION-001`  
建议实施任务编号：`GCOS-PHASE14-CORE-RELIABILITY-AND-GOVERNANCE-CLOSURE-001`  
基线：`PHASE14_GAP_CONSOLIDATION_REPORT.md`  
状态：`PENDING_FOUNDER_APPROVAL`  
本计划不包含生产、真实 Provider、真实资金、真实身份资料或商业 MFA enforce 的执行授权。

## 1. 计划目标

在 Phase 13 已验收基线上，集中关闭可内部完成的数据持久化、Outbox/任务治理、证据口径、验收与安全边界缺口；把 Provider、法律、KYB/KYC、税务、生产环境依赖作为单独授权工作流跟踪。完成后只可声明“内部可靠性收敛”，不得声明商业发布就绪。

## 2. 推荐范围

### 2.1 纳入 Phase 14 默认范围（内部路径）

- `DAT-05`：隔离 PG16 运行库控制表与文件级 Migration Ledger 对账。
- `DAT-06`：默认单测 gate 与真实集成 gate 双报告。
- `DAT-02`、`DAT-04`、`IN-04`：Ops 写路径、audit/outbox 同事务、at-least-once 语义、非 create 幂等边界。
- `IN-03`：平台报表上限/口径治理，保持 RLS、UTC、按币种分组与 Mock 标识。
- `SEC-02`、`PRD-01`、`PRD-02`、`PRD-06`：隔离账号、authenticated E2E、视觉基线、运营 SOP。
- `SEC-05`：NOOP/MOCK 标签与 fail-closed 防回归。
- `DEC-01`、`DEC-04`、`DEC-08`、`DEC-09`：可在不接外部系统的情况下形成裁决文档。

### 2.2 不纳入默认范围

- 任何生产数据库、生产 Migration、生产部署或云资源变更（`EXT-08`）。
- Airwallex/LIVE 或其他真实 Provider 接入、真实 Webhook、真实资金、真实 Payout、真实对账（`EXT-01～EXT-05`、`EXT-09`）。
- 真实 KYB/KYC、税务服务、生产邮件/短信/工单、商业 MFA enforce（`EXT-06/07/10`、`SEC-03`）。
- 修改 PAY-SM、payment.ts/webhook.ts/amount.ts、Checkout、Refund R2、FeeLine、Financial Ledger v1、冻结 Migration、两个冻结守卫、M0 baseline。
- 删除历史备份、冻结文件、生成产物副本（`IN-06`、`DEC-09` 先做清单，不做删除）。

## 3. 工作流与并行关系

| 工作流 | 任务 | 可并行 | 前置条件 | 产出 |
|---|---|---|---|---|
| W14-A · 持久化与事务 | DAT-05、DAT-02、DAT-04、IN-04 | 与 B/C 并行 | 创始人批准内部范围；隔离 PG16 可用 | PG 对账报告、事务测试、幂等边界文档 |
| W14-B · 双 gate 与证据 | DAT-06、SEC-05 | 与 A/C 并行 | 无外部依赖 | 两份 gate 报告、skipped 明细、标签防回归测试 |
| W14-C · 验收与客户就绪 | PRD-01、SEC-02、PRD-02、PRD-06、DEC-08 | A 完成后部分依赖；PRD-02 可先行 | 隔离账号授权；不得用真实身份 | E2E 证据、视觉基线、SOP、验收人记录 |
| W14-D · 报表与内部产品 | IN-03、DEC-01、DEC-04、DEC-09 | 与 A/B 并行 | DEC-01/04 仅裁决；迁移需单独授权 | 报表口径决策、权限矩阵决策、W3 设计决策、架构债登记 |
| W14-E · 外部依赖准备 | EXT-01～EXT-11、DEC-06/07 的资料整理 | 仅文档准备 | 不联系/不接入真实 Provider；不提交资料 | 外部确认清单、合同/凭证/法律税务问题清单 |
| W14-F · 集中验收与收尾 | 全量 gate、证据索引、备份（仅代码变更时） | 最后执行 | A–E 产出齐全 | `PHASE14_FINAL_REPORT.md`、证据索引、备份日志 |

## 4. 实施方法

### W14-A 持久化与事务

1. 先做只读对账：文件级 Ledger 48/48 与隔离库 V2 控制表逐项比对，列出 0027/0029/0036/0037–0039 的差异来源。
2. 在隔离 PG16 中按授权补齐控制表记录；不得写生产；保留执行前后 dump、SQL 日志与差异表。
3. 对 Ops 写路径逐项确认：业务行、audit、outbox 是否同事务；非 create 操作是否有幂等键或明确文档化限制。
4. Worker 侧验证 fencing、dead-letter、重试与 at-least-once 语义；保留 3 条历史 DEAD_LETTER，不删除。
5. 输出“可切换/不可切换”结论，不自行改变默认运行模式。

验收命令与证据建议沿用 Phase 13 模式：隔离数据库真路径测试、定向 API/Worker 测试、快照 digest、执行前后只读结构对比。所有 skipped 必须保留原状。

### W14-B 双 gate 与证据

1. `GATE_UNIT_DEFAULT`：typecheck、lint、format、默认单测、build、baseline、ledger、eligible static checks。
2. `GATE_INTEGRATION_ISOLATED`：显式 `RUN_DB_TESTS` 等受控开关下的隔离 PG16、Worker、HTTP 冒烟。
3. 输出 `PHASE14_GATE_REPORT.md`，逐项列出 gate、exit code、证据路径、skipped 原因与可关闭条件。
4. `SENT`、Mock、NOOP 标签用静态测试与页面文案检查锁定；不得删除 `factMode`。

### W14-C 验收与客户就绪

1. 创建隔离 merchant/platform 测试账号，账号仅用于测试，不提交真实 KYB/KYC。
2. 编写 authenticated 浏览器 E2E：登录、RBAC 拒绝、订单/退款/结算/报表只读、W3 草稿保存与预览；所有写操作限定隔离租户与 Mock 数据。
3. 建立四类模板 × 三断点截图基线与人工评审清单；视觉 diff 只作为内部回归，不宣称生产视觉就绪。
4. 形成结算中心与报表运营 SOP，明确七状态、fail-closed 原因、禁止表达和升级路径。

### W14-D 报表与内部产品

1. 对 400/200 上限形成三种方案：保留并标注、分页聚合、新增受控只读函数；默认不触碰 0007 冻结语义。
2. DEC-01 输出独立 Decision Request；未获裁决前不扩 SUPPORT/VIEWER，不改 onboarding 权限位。
3. DEC-04 在唯一 PageDoc/schemaVersion 内给出 Layout/Data Binding/自由画布设计，明确禁止脚本、SQL 与服务端函数调用。
4. DEC-09 只做架构债与重复产物清单，不做删除。

### W14-E 外部依赖准备

只整理 Phase 11 `EXT-A/L/OPS` 清单与需要创始人/法务/Provider 回答的问题，不建立真实账户、不提交身份资料、不连 Sandbox。外部事实不得写成 ENABLED。

## 5. 测试与验收门槛

| 门槛 | 要求 |
|---|---|
| 全量测试 | 不得新增 skipped 以掩盖失败；skipped 列出依赖与影响 |
| 构建 | typecheck / lint / format / build 全部 exit 0 |
| Baseline | `verify:baseline` 21/21 |
| Ledger | `verify-migration-ledger` 以当前权威口径 PASS；运行库控制表差异单独说明 |
| 冻结 | 两个 Guard 哈希匹配；PAY-SM / FeeLine / Financial Ledger / 冻结 Migration 无变更 |
| 安全 | 安全回归 15/15；敏感扫描 0 hit；租户负向测试通过 |
| 运行态 | 隔离 API/Worker/Web 启动、冒烟与停止后端口释放均有证据 |
| 资金边界 | 无真实 Provider、无真实资金、无 payout 执行、无可提现余额字段 |
| 浏览器 | 匿名 smoke 可复用；authenticated 未授权时保持 `NOT_TESTED_NO_ISOLATED_CREDENTIALS` |

## 6. 备份与变更治理

- 本计划与 Phase 14 只读报告阶段不建备份。
- 若创始人批准实施且产生真实代码/Migration/配置变更，执行前按 `GCOS-INFRA-DUAL-AREA-BACKUP-POLICY-004` 创建 `--code-change --no-prune` 完整备份，验证 CRC 与恢复样本，再开始变更。
- 完成后再次创建收尾备份并更新 CURRENT。普通文档只增量同步；不删历史备份。
- 任何 Migration 变更必须新增独立编号与 up/down 文件，不修改冻结 Migration；隔离 PG16 先 Up→Down→Up，再运行真路径。

## 7. 授权与升级路径

| 事项 | 当前状态 | 需要额外批准 |
|---|---|---|
| 内部代码/Migration 实施 | `NOT_AUTHORIZED` | 创始人确认 Phase 14 实施范围与代码变更备份 |
| 隔离测试账号 | `NOT_AUTHORIZED` | 账号角色、范围、有效期与验收人 |
| 在线模式 cutover | `NOT_AUTHORIZED` | DEC-03 + 故障恢复验收 |
| 真实 Provider/Sandbox | `NOT_AUTHORIZED` | DEC-06/07 + 合同与凭证 |
| 生产 DB/部署 | `NOT_AUTHORIZED` | 独立变更窗口、回滚与备份 |
| 真实资金/KYB/KYC/税务 | `NOT_AUTHORIZED` | 法务/税务/Provider 书面结论 |
| 商业 MFA enforce | `NOT_AUTHORIZED` | DEC-02 + EXT-07 + 回滚方案 |

## 8. 完成定义

Phase 14 只有满足以下条件才可标记 `PHASE14_IMPLEMENTATION: PASS_WITH_GAPS` 或更高：

1. 默认范围内的每个缺口都有关闭证据或书面保留理由。
2. 双 gate 报告齐全，skipped 不被计入 passed。
3. 隔离 PG16 控制表与文件级账本差异闭合或有明确豁免证据。
4. authenticated E2E 若未执行，必须保持 `NOT_TESTED_NO_ISOLATED_CREDENTIALS`，不得用 API 401 替代。
5. 冻结语义、Guard、baseline、资金边界无回归。
6. 所有外部依赖仍单独列在 `EXT` 清单，未用 Mock 结果宣称商业发布就绪。

## 9. 结论

推荐 Phase 14 先实施 W14-A/B/D 的内部可靠性与证据治理，再在隔离账号授权后执行 W14-C；W14-E 仅准备问题清单，不接外部依赖。外部 P0 未闭合前，`COMMERCIAL_RELEASE` 恒为 `NOT_READY`。
