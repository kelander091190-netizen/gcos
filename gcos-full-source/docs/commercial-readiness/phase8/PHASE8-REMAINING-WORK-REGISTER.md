# Phase 8 — 剩余工作登记册

任务编号：`GCOS-PHASE8-INTERNAL-RUNTIME-ACTIVATION-001`

状态说明：Phase 8 完成了隔离环境内部运行模式激活与真实 API/Worker E2E 验收；下列事项属于**本阶段未执行、需新授权或外部依赖**，不构成商业发布就绪。

## 一、本阶段新发现的缺口

| ID | 事项 | 状态 | 证据/依赖 |
|---|---|---|---|
| W-P8-001 | 平台 legal-hold 权限未授予：`platform:account:legal-hold` 缺失，真实 API 403 | 未关闭 | `runtime/P8_B_LIFECYCLE_RUNTIME.evidence.json`；需平台角色权限治理与新授权 |
| W-P8-002 | MFA 恢复码 API 字符集不一致，设备丢失 unbind 不可用；恢复码耗尽人工复核未实现 | 未关闭 | `MFA-RECOVERY-SOP.md`；承接 Phase 7 W-P7-005 |
| W-P8-003 | 重复 Ops API 请求幂等（无 idempotency key） | 未执行为 PASS | `runtime/P8_C_FAULT_INJECTION.evidence.json` G-F-06 |
| W-P8-004 | Worker claim 后 mark 前崩溃的进程级注入 | 未执行 | G-F-07；需要受控窗口钩子 |
| W-P8-005 | lease 过期后第二 Worker 重新 claim 的进程级注入 | 未执行 | G-F-08；0031 fencing 仅有 Phase 7 PG16 证据 |
| W-P8-006 | API 遭遇数据库暂时不可用窗口 | 未执行 | G-F-09；需网络/代理故障注入 |
| W-P8-007 | API business commit 前崩溃 | 未执行 | G-F-10；需事务前受控 kill |
| W-P8-008 | Buyer Ops 列表接口在 guest 会话下返回空数组，与 DB 行数不一致 | 待产品化复核 | `runtime/P8_A_OPS_RUNTIME.evidence.json`；不影响创建与持久化 PASS |
| W-P8-009 | `verify:baseline` 缺少 `GCOS_M0_BASELINE_MANIFEST.md` | 环境/基线文件缺失 | `runtime/regression/06-baseline.log`；冻结哈希已手工 2/2 匹配 |

## 二、承接 Phase 7 的授权事项（仍未授权）

| ID | 事项 | 状态 |
|---|---|---|
| W-P7-001 | `OPS_PERSISTENCE_MODE=postgres` 在线灰度切换 | 未授权；Phase 8 仅在隔离进程激活 |
| W-P7-002 | `ACCOUNT_LIFECYCLE_PERSISTENCE_MODE=postgres` 在线切换与存量迁移 | 未授权；Phase 8 仅在隔离进程激活 |
| W-P7-003 | Ops merchant/platform 写调用点 PG 原子路径全覆盖 | 未授权；Phase 8 覆盖 Buyer 路径 |
| W-P7-004 | MFA 商业化 enforce 切换 | 未授权；`MFA_ENFORCEMENT_MODE=shadow` |
| W-P7-005 | 恢复码耗尽人工身份复核 | 外部依赖；与 W-P8-002 合并处理 |
| W-P7-006/007 | 导出包真实生成与清理执行器 | 未授权，需法律/合规裁决 |

## 三、新增能力边界

| ID | 事项 | 状态 |
|---|---|---|
| W-P8-010 | 真实通知投递（邮件/短信/Webhook/Provider）替换 NOOP sink | 未授权；本阶段只验证 NOOP SENT 语义 |
| W-P8-011 | 生产规模负载测试、p95/p99、长时稳定性 | 未执行；本阶段只有小样本耗时观察 |
| W-P8-012 | 0032 Down 的权威库执行与在线迁移 | 禁止；Down 破坏性已在隔离库确认 |

## 四、外部商业依赖（Phase 5/6 延续）

- D-1 首发 Corridor 七字段裁决；D-2 Provider 合同与资金架构；D-3 KYB/KYC 合规域；D-8 Commercial Pilot Exit S0–S5：均 PENDING。
- 真实 Provider、真实资金、真实 Webhook、对账、结算、Payout、邮件、云部署、真实身份资料：全部未连接。

## 五、边界声明

```text
PHASE8_IMPLEMENTATION: PASS_WITH_GAPS
INTERNAL_RUNTIME_READINESS: PASS_WITH_GAPS
COMMERCIAL_RELEASE: NOT_READY
```

隔离环境 postgres 模式激活成功，不等于生产 cutover 授权；所有缺口均需单独裁决、授权或外部依赖落地。
