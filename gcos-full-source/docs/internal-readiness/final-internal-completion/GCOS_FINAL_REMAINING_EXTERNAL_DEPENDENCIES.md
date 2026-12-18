# GCOS_FINAL_REMAINING_EXTERNAL_DEPENDENCIES — 外部依赖与冻结事项

- 任务书 `GCOS-FINAL-INTERNAL-COMPLETION-AND-RELEASE-READINESS-001` §13：真实外部服务、生产环境、资金与身份 Provider 均冻结；内部必须提供领域模型、接口契约、Capability Gate、Mock/Sandbox、失败处理、审计、配置隔离与明确状态展示。
- 本文件列出**真实外部依赖未接入**的项目与内部已完成部分；不得把 Mock 结果写成真实服务成功。

| 编号 | 冻结事项 | 状态 | 内部已完成 / 证据 | 未接入影响 |
|---|---|---|---|---|
| EXT-01 | 真实支付 Provider / 真实资金 | BLOCKED_EXTERNAL | MOCK_ONLY 支付状态机、支付意图/重复通知/乱序事件幂等、订单关联、审计；Commerce E2E P01–P04 PASS（明确 MOCK_ONLY），`GCOS_COMMERCE_END_TO_END_REPORT.md` | 无真实收款、结算、提现；不得宣称真实支付能力 |
| EXT-02 | 真实退款 / 资金退回 | BLOCKED_EXTERNAL | 内部退款状态机与接口（buyer/platform refund controllers），冻结证据 422；K 流程 HTTP 端到端 NOT_RUN | 真实资金未退回，退款状态仅为内部记录 |
| EXT-03 | MinIO 对象存储生产启用 | BLOCKED_EXTERNAL | Storage Adapter 接口 + Mock/Test Storage，下载授权链与 presigned URL 生成 O03 PASS（签名/版本/sha256 字段），`file-object` 安全状态机与 9 类拒绝审计 | 未验证真实对象字节下载/过期策略/生产权限；MOCK 不等于真实存储 |
| EXT-04 | ClamAV 真实扫描 | BLOCKED_EXTERNAL | 扫描状态机 UPLOADED→PENDING_SCAN→SCANNING→CLEAN/INFECTED/SCAN_FAILED；Mock Scanner 全链与 9 类拒绝（INFECTED/SCAN_FAILED fail-closed） | 无真实恶意样本扫描结果，生产扫描状态未知 |
| EXT-05 | 真实身份 / KYC/KYB Provider | BLOCKED_EXTERNAL | 统一身份模型（UBO/DIRECTOR/LEGAL_REP/AUTHORIZED_REP）、五值审核状态机、补件/驳回/重新提交/申诉、平台与商户隔离；`identity-provider.mock.ts:36` Mock | 不得保存或伪造真实身份材料；真实核验结果不可得 |
| EXT-06 | 真实邮件 / 短信 / 推送 Provider | BLOCKED_EXTERNAL | 内部通知中心、通知事件模型、Mock Sender 与队列接口；真实 SMTP/短信未启用 | 不保证真实送达，订阅/退订需真实 Provider 后验证 |
| EXT-07 | 真实社交平台 OAuth / 发布 | BLOCKED_EXTERNAL | Media Mock Adapter（auth_mode=MOCK）、渠道配置、发布任务/重试/死信/reconcile、真 PG16 故障注入 3/3、平台监控 8 路由 | Mock 成功不得写成真实发布；不得连接真实账号 |
| EXT-08 | 真实第三方风控评分 | BLOCKED_EXTERNAL | 内部风险规则、风险事件、人工处置与审计；无第三方评分接入 | 风险分为内部规则结果，不是外部评分 |
| EXT-09 | 真实税务 / 法律合规 / 地区准入 | BLOCKED_EXTERNAL | PRD 中 GEO-001/003/004/005 与合规项标 BLOCKED_EXTERNAL；服务端费用引擎为 BigInt 版本化，不计算真实税费 | 未取得法律税务确认，不能宣称地区合规 |
| EXT-10 | 生产数据库 / 生产部署 / Ledger 阶段 B | BLOCKED_AUTH | 0001–0066 仅隔离 PG16 scratch 验证；权威 Ledger 未改，`PHASE B: NOT AUTHORIZED`；未连接生产 | 无生产执行证据，禁止擅自切换 |
| EXT-11 | 多实例 Step-up Ticket 共享存储（Redis） | BLOCKED_AUTH | 进程内 Map、重启失效、跨实例实测 `MFA_STEP_UP_INVALID`；`GCOS_FINAL_ARCHITECTURE_DECISIONS.md` DEC-05 提供 Store 接口/原子 consume 方案 | 生产多实例部署需架构决策与外部基础设施授权 |
| EXT-12 | 真实资金结算 / Creator Payout | BLOCKED_EXTERNAL | Payout Center 只展示，无钱包、无托管、无二次清算；Ledger observation-only 只读 API | 不构成真实提现或资金划转能力 |

## 通用 Capability Gate 要求
上述每项在代码与 UI 中必须：
- 有明确能力状态（MOCK_ONLY / BLOCKED_EXTERNAL / NOT_READY），不得用成功文案掩盖；
- Adapter 接口与实现隔离，Mock 不得被真实调用路径误用；
- 失败/超时走明确错误码、重试与审计；
- 配置隔离（env/feature flag），生产模式默认 fail-closed；
- 外部接入文档记录凭证、合同、权限与验收条件。

## 结论
这些外部依赖不构成内部开发失败，但**商业发布 READY 必须以真实 Provider、生产部署、合规确认和独立审计为前提**。当前 `COMMERCIAL_RELEASE=NOT_READY`。
