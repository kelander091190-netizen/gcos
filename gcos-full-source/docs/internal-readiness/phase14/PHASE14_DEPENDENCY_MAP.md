# Phase 14 缺口依赖图

任务编号：`GCOS-PHASE14-READINESS-GAP-CONSOLIDATION-001`  
说明：本图描述缺口之间的先后关系与升级条件，不代表任何实施已获授权。  
ID 定义见 `PHASE14_GAP_CONSOLIDATION_REPORT.md`。

## 1. 依赖总览

```mermaid
flowchart LR
  DEC01[DEC-01 权限边界] --> SEC01[SEC-01 平台/ onboarding 权限]
  DEC02[DEC-02 MFA 与通知渠道] --> SEC03[SEC-03 MFA enforce]
  DEC02 --> PRD04[PRD-04 自助恢复边界]
  SEC03 --> EXT10[EXT-10 商业 enforce 切换]
  EXT07[EXT-07 邮件/短信/工单/实名复核] --> SEC03
  EXT07 --> EXT10

  DEC03[DEC-03 在线 cutover] --> DAT01[DAT-01 默认模式]
  DEC03 --> DAT07[DAT-07 故障恢复证据]
  DAT01 --> DAT02[DAT-02 Ops 写路径/outbox 同事务]
  DAT05[DAT-05 控制表对账] --> DAT02
  DAT02 --> DAT07
  DAT02 --> IN04[IN-04 非 create 幂等]
  DAT04[DAT-04 at-least-once 语义] --> DAT02
  DAT07 --> EXT08[EXT-08 生产迁移/部署]

  DAT05 --> DAT06[DAT-06 双 gate 报告]
  DAT06 --> GATE[Phase14 集中验收]
  SEC05[SEC-05 NOOP/MOCK 标签] --> GATE

  DEC08[DEC-08 隔离账号/验收人] --> PRD01[PRD-01 隔离测试账号]
  PRD01 --> SEC02[SEC-02 authenticated 浏览器 E2E]
  SEC02 --> PRD02[PRD-02 视觉回归基线]
  PRD06[PRD-06 结算/报表 SOP] --> GATE
  SEC02 --> GATE
  PRD02 --> GATE

  DEC04[DEC-04 W3 高级设计] --> IN01[IN-01 Layout/Data Binding/自由画布]
  DEC05[DEC-05 W3 外部能力] --> IN02[IN-02 模板市场/域名/CDN/i18n]
  IN02 --> EXT08
  IN01 --> GATE

  DEC06[DEC-06 商业条款/Provider 路线] --> EXT01[EXT-01 合同/Corridor]
  DEC07[DEC-07 外部预算与时间表] --> EXT01
  EXT01 --> EXT02[EXT-02 主体准入]
  EXT01 --> EXT03[EXT-03 数字商品/分账/reserve]
  EXT01 --> EXT04[EXT-04 Payout/对账]
  EXT02 --> EXT05[EXT-05 Sandbox/Webhook/能力矩阵]
  EXT03 --> EXT05
  EXT04 --> EXT05
  EXT01 --> EXT06[EXT-06 法律/税务]
  EXT05 --> EXT09[EXT-09 真实资金闭环]
  EXT06 --> EXT09
  EXT08 --> EXT09
  EXT09 --> REL[商业试运行候选]
  EXT10 --> REL
  SEC01 --> REL
  DAT07 --> REL
  GATE --> REL
```

## 2. 关键路径

### 2.1 内部可靠性路径

```text
DEC-03 → DAT-01 → DAT-02 → DAT-07 → Phase14 集中验收 → 商业试运行候选
              ↑        ↑
            DAT-05   DAT-04 / IN-04
```

`DAT-07` 是内部 cutover 的硬门禁：没有故障恢复与回滚证据，不得把隔离模式验证升级为在线切换授权。

### 2.2 外部资金事实路径

```text
DEC-06/07 → EXT-01 → EXT-02/03/04 → EXT-05 → EXT-09 → 商业试运行候选
                  ↘ EXT-06 ───────────────↗
```

`EXT-05` 未闭合前，能力矩阵十项必须保持 `PENDING_PROVIDER_CONFIRMATION`；`EXT-09` 未闭合前，真实支付、退款、Payout 与对账均不得声明可用。

### 2.3 认证态验收路径

```text
DEC-08 → PRD-01 → SEC-02 → PRD-02 → Phase14 集中验收
```

API 401 与匿名 smoke 不能替代 `SEC-02`；若 `PRD-01` 未授权，保持 `NOT_TESTED_NO_ISOLATED_CREDENTIALS`。

### 2.4 W3 高级设计路径

```text
DEC-04 → IN-01 → GATE
DEC-05 → IN-02 → EXT-08（仅域名/DNS/SSL/CDN 部分）
```

`IN-01` 必须在唯一 PageDoc/schemaVersion 与共享 Renderer 上实现，不得新建 W3-only Layout 引擎；`IN-02` 涉及外部基础设施的部分不得在 Phase 14 默认范围内实施。

## 3. 并行通道

| 通道 | 可并行任务 | 互相约束 |
|---|---|---|
| A · 持久化 | DAT-05、DAT-02 准备、DAT-04、IN-04 | 与 B 共用隔离库变更窗口；不得并发写同一控制表 |
| B · 证据 | DAT-06、SEC-05 | 可独立产出；最终汇入 GATE |
| C · 验收 | PRD-02、PRD-06 | SEC-02 需 PRD-01 授权后启动 |
| D · 产品决策 | DEC-01、DEC-04、DEC-09；IN-03 设计 | DEC-04 关闭前不实现 IN-01 |
| E · 外部准备 | EXT-01～EXT-11 的资料整理 | 只做问题清单；不连接、不提交、不授权 |

## 4. 硬依赖明细

| 下游 | 必须先完成 | 原因 |
|---|---|---|
| SEC-01 | DEC-01 | 未裁决前不得静默扩大 0026 SUPPORT/VIEWER 或 onboarding 权限位 |
| SEC-02 | PRD-01 | 没有隔离账号时无法进行 authenticated 点击验收 |
| SEC-03 / EXT-10 | DEC-02 + EXT-07 | enforce 依赖真实投递、人工复核与回滚方案 |
| DAT-01 / DAT-07 | DEC-03 | 在线 cutover 与默认模式属于新授权 |
| DAT-02 | DAT-05 | 控制表口径未对账前，不足以证明 PG 写路径权威 |
| IN-04 | DAT-02 | 幂等范围依赖 Ops 写路径与事务边界定义 |
| IN-01 | DEC-04 | 自由画布、Layout、Data Binding 涉及产品与安全取舍 |
| IN-02 | DEC-05 + EXT-08 | 域名、DNS/SSL、CDN 涉及外部基础设施与生产变更 |
| EXT-02/03/04 | EXT-01 | 主体、商品、分账与 Payout 能力以合同/平台关系为前提 |
| EXT-05 | EXT-01/02/03/04 | Sandbox 与 Webhook 验证需要账号、主体与能力范围 |
| EXT-09 | EXT-05 + EXT-06 + EXT-08 | 真实资金闭环需要 Provider 事实、法律税务结论与生产变更 |
| 商业试运行候选 | GATE + DAT-07 + SEC-01 + EXT-09 + EXT-10 | 内部、安全、资金与认证链路必须同时闭合 |

## 5. 不形成依赖的原则

- Phase 13 已通过的 PAY-SM、Checkout、Refund R2、FeeLine、Financial Ledger、冻结 Guard、M0 baseline 不再作为 Phase 14 的前置开发项。
- 全量测试中 171 skipped 是声明性跳过，不产生新的实施依赖；只在 `DAT-06` 双报告中说明原因。
- 历史 3 条 DEAD_LETTER 与重复生成产物保留为证据，不构成删除任务的前置。
- Mock / 隔离 PG16 证据不产生对真实 Provider 的依赖豁免；外部路径必须独立闭合。

## 6. 停止条件

出现以下任一情况，对应工作流必须停止并报告创始人，不得自行绕过：

1. 需要写入生产数据库、真实 Provider、真实资金或真实身份资料。
2. 需要修改冻结语义、冻结 Guard、M0 baseline 或删除冻结/备份文件。
3. 隔离库控制表与文件级 Ledger 出现无法解释的差异。
4. authenticated E2E 需要真实身份或生产账号。
5. 商业 MFA enforce 切换缺少投递、恢复与回滚证据。
6. W3 高级设计被迫新建第二套 Layout/Renderer/发布引擎。
