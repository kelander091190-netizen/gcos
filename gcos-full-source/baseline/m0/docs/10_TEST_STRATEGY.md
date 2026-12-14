# GCOS M0-01 · 10 测试策略（Test Strategy）

> 原则：未实际执行测试不得声称通过；仅静态阅读不得声称已运行；仅 Mock 成功不得宣称 LTP。测试必须使用至少 2 租户、2 买家、多角色、零位/两位/三位币种与失败 Provider mock。

## 1. 测试分层

| 层 | 范围 | 通过条件 |
| --- | --- | --- |
| 单元 | 金额计算、状态机 reducer、费率命中、退款冲回、quote hash、i18n fallback | 关键分支覆盖率 100%；无浮点金额 |
| 集成 | API + DB + RLS + 队列 + 文件存储 | 跨租户隔离、事务一致性 |
| 契约 | OpenAPI schema、request/response、错误码、幂等 | CI 校验格式、breaking change、客户端生成兼容 |
| E2E（Mock） | 六条 P0 流程纵向切片 | CI 报告、事件记录、Mock Provider 响应 |
| 安全 | IDOR、越权、密钥扫描、Webhook 安全、文件安全、渗透 | Critical/High 关闭 |
| 恢复 | 备份恢复、DLQ 重放、告警、灾备 | 恢复后订单/支付/账本/文件引用一致 |

## 2. 核心自动化测试矩阵（PRD 附录 K.3）

| 领域 | 必须覆盖 | 通过条件 |
| --- | --- | --- |
| 商户准入 | GCOS approved/Provider not enabled；action_required；restricted；国家/类别拒绝 | 草稿可用；Live payment 全关；状态与证据可追溯 |
| 租户权限 | 篡改 tenant id、URL、Header、search、cache、file key、export | A/B 跨域访问全拒绝 |
| 商品版本 | 订单前变更、下架、文件替换、表单 schema 修改 | 历史 Quote/Order 用原版本 |
| Quote | 过期、重复提交、多标签页、跨商户、价格变化、FX 过期 | Quote immutable；一 Quote 最多一单；过期重报价 |
| 费用 | 四种收入分离；buyer fee + commission 并存；政策冲突 | 订单/商户账单/GCOS ledger 可复算，无浮点差异 |
| 退款 | 全额/部分/多次/拒绝/失败/超时/退款与拒付并发 | 原币种、冲回矩阵、幂等正确；Provider 未确认不标完成 |
| 支付事件 | 成功/失败/processing/requires_action/重复乱序/无效签名/late success/amount mismatch | 状态不伪造；无重复扣款/履约；异常进 case |
| Payout | balance 未提供/pending/reserved/failed/capability disabled | 不生成虚拟余额；未批准按钮禁用 |
| 文件安全 | 伪装 MIME、恶意文件、扫描超时、隔离文件、签名链接过期、越租户下载 | 未扫描/感染不可发布下载；短效签名 |
| Trust/Safety | 材料缺失、临时下架、申辩、独立复核、恢复、重复侵权 | 完整案件时间线；未授权角色不能决定/访问证据 |
| 运营 | UTM 同意状态、注册漏斗、激活事件、删除请求 | 无不必要 PII；拒绝追踪不影响交易 |
| 运维 | 队列积压、DLQ、Provider timeout、DB failover、备份恢复、密钥扫描 | 告警可达；恢复一致 |

## 3. MVP 测试用例最低要求（PRD J + 配套 T-001~T-044）

| 主题 | 最低用例数 | 通过标准 |
| --- | --- | --- |
| 租户隔离／IDOR | 15 | 跨租户读写删下载筛选注入均拒绝并有审计 |
| Guest checkout／claim | 10 | 有效认领、过期 token、重复/并发认领、不同邮箱、订单号泄露 |
| Quote／购物车 | 12 | 过期、价格变化、多商户冲突、多标签页、并发消耗、币种不一致 |
| 收费与退款 | 20 | 四类分离、全额/部分/拒绝、舍入边界、重复退款、跨币种拒绝 |
| 支付状态机 | 15 | 成功/失败/pending/重复乱序 Webhook/迟到/金额不匹配/超时 |
| 文件安全 | 12 | 扩展名伪装、MIME 不匹配、病毒、扫描超时、隔离下载、配额 |
| Owner／权限 | 10 | Owner 转移、离职恢复、角色提升、双人审批、撤销即时生效 |
| 运维／恢复 | 8 | 队列 DLQ、重放、备份恢复、告警、staging 真实支付阻断 |

## 4. B 路径专项测试

- 执行 `09_MONEY_FLOW_B_PATH.md` §9 的 B-001~B-014。
- Sandbox contract tests：onboarding、payment、fee allocation、payout、refund、dispute、negative balance、reconciliation。
- FX 矩阵 FX-001~FX-007；Payout Center PC-001~PC-007。
- LTP 通过标准：真实交易、商户资金归属 Provider 可核实、Provider 结算事实、GCOS 收入可独立追溯、逐笔对账差异为零或有审批 case、售后运维可用。

## 5. CI/CD 门禁

- 格式化、Lint、TypeScript strict、单元、集成、契约测试全通过。
- 覆盖率：总体行覆盖 ≥80%；财务计算、状态机、租户授权分支 100%。
- 依赖漏洞、Secret 扫描、SAST、镜像扫描；Critical/High 未批准不得合并。
- Migration 可审查；生产迁移备份检查、向后兼容、回滚/补偿。
- Staging smoke + E2E；生产发布人工审批；**AI Agent 不得自行部署 Live 交易**。

## 6. 本阶段（M0-01）测试执行结果

| 检查项 | 状态 | 说明 |
| --- | --- | --- |
| YAML 语法验证（07_OPENAPI_P0.yaml） | 见最终汇报 | 用 PyYAML 解析验证 |
| Markdown 完整性（12 份） | 见最终汇报 | 逐份检查标题与结尾 |
| P0 需求追踪覆盖率 | 100%（102/102） | 见 02 RTM |
| 业务代码测试 | 不适用 | 本阶段不编写业务代码；无代码测试可执行 |
| 真实支付测试 | 禁止 | 不建立真实支付连接 |
| Mock E2E | 未开始 | M4 阶段执行；本阶段不声称通过 |

> M0 交付为本设计通过静态一致性检查，不代表运行时行为已验证；运行时测试在 M1–M8 逐步执行并留存日志。
