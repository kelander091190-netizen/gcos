# 交付 4 — 仍未完成的真实功能缺口

> 历史快照（2026-12-19 04:05）。本轮 `GCOS-UNIFIED-INTERNAL-CLOSURE-001` 已完成内部闭环，最终状态以 `../GCOS_DELIVERY_GCOS-UNIFIED-INTERNAL-CLOSURE-001_20261219/00_FINAL_143_MATRIX.csv` 为准；下表中部分条目（如 AUTH-006）已不再适用。

以下为内部尚未闭合的功能缺口，均**不属于**本轮可安全补齐边界（需 schema 授权/定价决策/生产基础设施/真实 Provider），如实保留，不虚标 DONE。

| 类别 | 需求ID | 缺口性质 | 阻塞边界 |
|---|---|---|---|
| PARTIAL_GAP | AUTH-006 | 历史记录：曾写“无 changeEmail/changePassword”；本轮已真实开放端点并测试，见最终矩阵 | 已闭环，不再适用 |
| PARTIAL_GAP | AUTH-007 | 平台用户限制与身份申诉有实现，账户级限制/申诉闭环缺失 | 内部授权/决策或需后续实施 |
| PARTIAL_GAP | AUTH-008 | requestIdentityExport返回NOT_SUPPORTED_IN_SOURCE_IMPL且仅身份资料；账户关闭全量导出未闭合 | 内部授权/决策或需后续实施 |
| PARTIAL_GAP | TEN-003 | 平台用户角色可管理，团队邀请与商户细粒度RBAC不完整 | 内部授权/决策或需后续实施 |
| PARTIAL_GAP | TEN-004 | 角色分配/撤销的商户细粒度RBAC不完整 | 内部授权/决策或需后续实施 |
| PARTIAL_GAP | TEN-007 | 导出范围与关闭资质domain已实现，但签名导出交付/PG case未闭合 | 内部授权/决策或需后续实施 |
| PARTIAL_GAP | ONB-001 | 商户资料表单存在，部分字段/审核联动不完整 | 内部授权/决策或需后续实施 |
| PARTIAL_GAP | ONB-004 | 商品类别字段存在，准入政策判定未建模；product.service.test.ts本轮SKIP | 内部授权/决策或需后续实施 |
| PARTIAL_GAP | ONB-005 | 身份申诉有实现，商户复审申诉完整流程未闭合 | 内部授权/决策或需后续实施 |
| PARTIAL_GAP | BUY-010 | 官网本地化实现，买家交易链路本地化不完整 | 内部授权/决策或需后续实施 |
| PARTIAL_GAP | ORD-007 | 自动验收决策逻辑正确保护争议/退款，但无持久化调度器/API自动触发接线 | 内部授权/决策或需后续实施 |
| PARTIAL_GAP | PAY-003 | 商户支付资格闸门环境级实现，Provider能力级资格未建模 | 内部授权/决策或需后续实施 |
| PARTIAL_GAP | PAY-014 | 环境隔离与密钥管理边界部分实现，Provider密钥轮换未闭合 | 内部授权/决策或需后续实施 |
| PARTIAL_GAP | FIN-003 | 三方diff检测已实现，但持久化case创建与API运行未验证 | 内部授权/决策或需后续实施 |
| PARTIAL_GAP | FIN-004 | 财务审批职责分离部分实现(平台权限)，完整审批流未验证 | 内部授权/决策或需后续实施 |
| PARTIAL_GAP | FIN-006 | 差异工单有设计，独立升级流程未运营化 | 内部授权/决策或需后续实施 |
| PARTIAL_GAP | FILE-006 | 文件magic/类型校验已实现测试PASS；容量与滥用保护(P1)不完整 | 内部授权/决策或需后续实施 |
| PARTIAL_GAP | NOT-002 | 通知队列+送达日志内存outbox实现；重启丢失，持久化未接线 | 内部授权/决策或需后续实施 |
| PARTIAL_GAP | SUP-002 | 工单+客服受控访问内部实现测试PASS；SLA自动升级不完整 | 内部授权/决策或需后续实施 |
| PARTIAL_GAP | SUP-003 | SLA状态计算已实现，但持久化SLA记录与API受schema gap阻塞 | 内部授权/决策或需后续实施 |
| PARTIAL_GAP | ADM-002 | 商户/账户管理读与状态变更已实现，KYB资料桥接不完整；无对应测试文件 | 内部授权/决策或需后续实施 |
| PARTIAL_GAP | ADM-003 | 费率政策部分实现(fee-policy)，国家政策台与capability registry缺失 | 内部授权/决策或需后续实施 |
| PARTIAL_GAP | ADM-005 | 运营看板/风险队列有读面，独立风险规则/评分缺失；无测试文件 | 内部授权/决策或需后续实施 |
| PARTIAL_GAP | GEO-006 | 语言/币种本地化部分实现，FX未实现 | 内部授权/决策或需后续实施 |
| PARTIAL_GAP | SEC-001 | 安全规则+扫描部分落地，无完整SDL门禁；无测试文件 | 内部授权/决策或需后续实施 |
| PARTIAL_GAP | SEC-003 | 输入/输出/网络安全部分实现(web层)，未完整验收；无测试文件 | 内部授权/决策或需后续实施 |
| PARTIAL_GAP | SEC-005 | 审计基础+platform-audit-query有实现，统一日志检索不足；无测试文件 | 内部授权/决策或需后续实施 |
| PARTIAL_GAP | SEC-006 | 隐私/DSR部分实现，全量导出未支持(requestIdentityExport NOT_SUPPORTED) | 内部授权/决策或需后续实施 |
| PARTIAL_GAP | OPS-001 | 健康服务live/ready+限流基础存在；ready无条件返回ready=true(假阳性)，未接真实依赖检查 | 内部授权/决策或需后续实施 |
| PARTIAL_GAP | OPS-002 | SLA breach/escalation计算已实现，告警投递仅outbox/NOOP | 内部授权/决策或需后续实施 |
| PARTIAL_GAP | OPS-004 | 备份制度+工具存在，独立恢复演练未执行；无测试文件 | 内部授权/决策或需后续实施 |
| PARTIAL_GAP | OPS-006 | P1容量成本管理未实现，纳入P16-F后续阶段 | 内部授权/决策或需后续实施 |
| PARTIAL_GAP | AN-003 | 平台运营报表部分实现(有读面)，未完整验收；无测试文件 | 内部授权/决策或需后续实施 |

- **OPS-005**：灾备与服务连续性 — 需生产基础设施与书面授权（DEC/授权阻塞）。
- **FIN-005 真实资金结算部分**：内部导出已完成，真实资金结算属 EXT 外部。