# 未完成事项与 PG16 后续验证清单

状态：SOURCE ONLY / RUNTIME PENDING

---

## 1. 本轮明确未完成

| 项目 | 状态 | 原因 |
|---|---|---|
| 0024 Up/Down 执行 | NOT EXECUTED | 本任务禁止 SQL/DB 操作 |
| 0024 V2 Ledger 注册 | NOT REGISTERED | 需独立执行授权 |
| PG16 财务 Ledger E2E 库 | NOT CREATED | 需专用库授权与身份证据 |
| 运行态 RLS / DEFINER 验收 | NOT VERIFIED | 无数据库连接 |
| 真实并发退款 | NOT VERIFIED | 需 PG16 事务/锁验证 |
| Provider settlement report 接入 | NOT IMPLEMENTED | 需真实/沙箱 Provider 授权 |
| 收入、税务、Provider fee 政策 | PENDING | 需 Finance 批准与合同引用 |
| 真实 Provider / 真实资金 / 退款 / 结算 | NOT AUTHORIZED | 明确禁止 |
| 生产部署 / 商业发布 | NOT AUTHORIZED | 明确禁止 |

历史 DOWN 测试库 `gcos_mvp05_rt_down_test` 本轮未触碰，也不得作为财务 Ledger E2E 库替代。

---

## 2. PG16 专用库前置条件

1. 创始人确认专用库名与隔离边界。
2. 建立独立身份证据：PG 版本、库名、当前用户、容器/卷身份。
3. 建立独立 V2 Ledger 状态快照。
4. 仅在该库执行 0024 Up；不得改 0001–0023。
5. 执行 0024 Down fail-closed 负向测试；任何非空Financial事实必须拒绝。
6. 生成独立备份、运行态日志与 SHA 清单。
7. 完成后保持历史 DOWN 库原状。

---

## 3. PG16 运行态验证分组

依据 `FINAL_POSTGRES16_TEST_MATRIX.md`，共 67 项（P0 61，P1 6）。本轮未执行任何一项。

| 分组 | 重点 | 当前 |
|---|---|---|
| 结构与约束 | 14 表、唯一索引、CHECK、FK、不可变触发器 | NOT EXECUTED |
| RLS / tenant context | FORCE RLS、跨租户拒绝、NULL tenant 平台门禁 | NOT EXECUTED |
| DEFINER / ACL | 固定 search_path、PUBLIC REVOKE、最小 EXECUTE、owner 属性 | NOT EXECUTED |
| 事件幂等 | 同键同摘要、同键不同摘要、首次摘要不可变 | NOT EXECUTED |
| Journal | 借贷平衡、币种隔离、MEMO 拒绝、不可变 | NOT EXECUTED |
| 退款累计 | round-half-up、scaled residual、上限、负 delta、generation | NOT EXECUTED |
| 同事务结算 | Order CAS、Entitlement、Bridge、Event、Transition、Audit 原子性 | NOT EXECUTED |
| UNKNOWN 恢复 | 全存在/全不存在/部分存在三分法 | NOT EXECUTED |
| Down fail-closed | 非空拒绝、空库可回滚 | NOT EXECUTED |
| PAY-EI / PAY-SM 回归 | 冻结 reducer、履约信号、冲突告警 | NOT EXECUTED |

FINAL SOURCE GATE 新增的 PG16 必测项（仍 NOT EXECUTED）：

| 分组 | 重点 | 当前 |
|---|---|---|
| Tenant GUC 负向 | `gcos_app` 自行设置 `app.tenant_id` 时 DEFINER 必须按输入 tenant 与 GUC 一致性拒绝；跨租户查询零行 | NOT EXECUTED |
| Platform reader 正向/负向 | dedicated `gcos_financial_platform_app` 可读平台行；`gcos_app` 设置 `app.financial_platform=1` 仍不可读/不可写 | NOT EXECUTED |
| Role precondition | `gcos_app/gcos_test_app` 若是 reader 成员，0024 源文件必须 fail-closed | NOT EXECUTED |
| ALREADY_PAID 一致性 | paid order + entitlement/bridge 缺失或状态不符必须 REJECTED + audit，不得 ALREADY_FULFILLED | NOT EXECUTED |

---

## 4. 进入商业发布前仍需关闭

- `GCOS-MVP05-PAYMENT-ORDER-END-TO-END-INTEGRATION-001` 的运行态结构基线裁决（0016–0022 与三张缺失表）。
- Financial Ledger PG16 67 项验证。
- 真实 Provider Sandbox 事件、退款、对账文件闭环。
- Finance 政策：费用承担方、收入确认时点、税务边界、Provider fee。
- 生产 DB/Redis、密钥、云部署与 S6–S8 授权。

`COMMERCIAL RELEASE STATUS: NOT READY`
