# PHASE33 缺口登记册（GAP REGISTER）

TASK_ID: `GCOS-PHASE33-PAYMENTS-FUNDS-SUBSCRIPTIONS-001`
纪律: 所有未闭合项如实标记，禁止记为 PASS，禁止伪造。集成后复核本册。

## 1. BLOCKED_AUTH（需独立书面授权）

| ID | 事项 | 说明 | 解锁条件 |
|---|---|---|---|
| GAP-AUTH-01 | 权威迁移账本 V2 Phase B 补登 | 0050/0051 本阶段新增 0052 未注册权威账本；历史 0043/0044/0046–0049 APPLIED 状态未裁决。禁止伪造 APPLIED。 | 创始人独立书面授权 + 7 项前置清单 |
| GAP-AUTH-02 | 生产 cutover / 生产 MFA enforce | 未授权，默认仍 memory 模式 | 新授权 |
| GAP-AUTH-03 | 真实收费启用 | 2% 等费率仅为目标参考，需合同 + Provider + 法律确认 | 合同/Provider/法律确认 |

## 2. BLOCKED_EXTERNAL（外部 Provider / 环境）

| ID | 事项 | 说明 | 解锁条件 |
|---|---|---|---|
| GAP-EXT-01 | 真实 Provider 生产接入 | Airwallex 等 LIVE 一律 DISABLED，能力 PENDING_PROVIDER_CONFIRMATION | Provider 合同 + Sandbox + 能力书面确认 + 新授权 |
| GAP-EXT-02 | 真实资金扣款/退款/分账/结算/提现 | 本阶段全部 Sandbox/Mock，authoritative=false | 真实 Provider + 法律合规 + 新授权 |
| GAP-EXT-03 | 真实 Provider 对账文件/争议通知接入 | 未接入，标注 NOT_LIVE | Provider 能力确认 |
| GAP-EXT-04 | MinIO/ClamAV 等镜像（若 E2E 需要） | Phase26 记为 BLOCKED_EXTERNAL，镜像缺失 | 镜像可用 + 授权 |
| GAP-EXT-05 | 真实身份文件/KYB 原件处理 | 未授权上传/存储/处理 | 法律合规 + 新授权 |

## 3. 持久性与运行态缺口（如实 PASS_WITH_GAPS）

| ID | 事项 | 本阶段处理 |
|---|---|---|
| GAP-PERS-01 | Ops 六 Port 同步 domain service 仍 useExisting InMemory | Phase32 遗留；核对对本阶段影响，在线 cutover 未授权，保留 |
| GAP-PERS-02 | Ops/Outbox/AccountLifecycle 默认 memory 运行模式 | 切换需新授权，非法值 fail-closed 已实现 |
| GAP-PERS-03 | 资金观察行（financial observation）InMemory labelled | C 组增量：PG adapter + 事实标签；无外部结算 feed 仍为 OBSERVATION_ONLY |
| GAP-PERS-04 | 0043 缺表导致服务履约 / E2E 阻断 | 隔离库验证裁决；不碰生产 |

## 4. 测试与证据缺口

| ID | 事项 | 说明 |
|---|---|---|
| GAP-TEST-01 | 完整浏览器 E2E 场景 | Phase32 fail-closed 脚本就绪；本阶段视隔离服务编排与 fixture 情况如实标记 PASS/PARTIAL/BLOCKED |
| GAP-TEST-02 | 故障恢复全项（Redis 重启、Worker 中断等） | 以隔离环境实际可执行项为准，未跑的不写 PASS |

## 5. 未来真实 Provider 接入所需确认（记录，不实施）
- Provider 合同 / 法律角色（是否 MoR）/ 税务责任。
- 支持国家/币种/支付方式/商户主体类型书面确认。
- Connected Account / 分账 / 退款 / 部分退款 / 争议通知 / 对账文件 / 自动结算能力确认。
- 真实 Webhook 签名与端点、密钥安全管理、沙箱到生产的合规切换路径。

## 6. 商业边界（永久不建）
- GCOS 不做 MoR（除非未来独立法律决策）、不托管本金、不建钱包/可提现余额、不自行二清。
- 生产 DB / Provider / 真实资金 / 真实身份 / 云部署 / 商业 MFA enforce 均未授权。

最终状态: `COMMERCIAL_READINESS = NOT_READY`、`REAL_PROVIDER_READINESS = NOT_READY`、`PRODUCTION_READINESS = NOT_READY`（除非另有明确授权）。工程能力判定见 `PHASE33_FINAL_ACCEPTANCE.md`。
