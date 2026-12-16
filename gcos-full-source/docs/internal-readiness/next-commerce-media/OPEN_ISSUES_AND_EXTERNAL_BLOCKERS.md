# OPEN_ISSUES_AND_EXTERNAL_BLOCKERS — 未解决问题与外部阻断

## 外部阻断（BLOCKED_EXTERNAL）

| 项 | 状态 | 说明 |
| --- | --- | --- |
| 真实 ClamAV 恶意扫描连通性 | BLOCKED_EXTERNAL | 隔离环境无 clamd；Mock（EICAR）与既有 worker 代码已就绪，真实连通未验证 |
| 真实 MinIO 对象存储端到端上传/下载 | BLOCKED_EXTERNAL | 本轮未启动 MinIO 实例做真实字节闭环；文件安全单测/隔离 PG 验证通过 |
| 真实社交 OAuth / 发布 Provider | BLOCKED_EXTERNAL（冻结） | 按任务书仅内部 Mock Channel Adapter；真实 OAuth/发布不实现 |
| 生产数据库/部署/真实资金 | 冻结 | 仅隔离 scratch PG16 |

## 待决策（BLOCKED_DECISION，不阻塞其余工作）

| 编号 | 内容 | 当前处理 |
| --- | --- | --- |
| D-001 | 平台双 GUC 信任边界加固（推荐独立平台 DB 角色 + 连接池） | 保持双 GUC 事务本地，报告标注 PASS_WITH_GAPS，不宣称不可伪造 |
| D-002 | Migration Ledger V2 Phase B 登记 0052–0060 | 不写权威 Ledger，隔离 PG16 验证 |
| D-003 | SLA 7 条规则业务时限/优先级/升级角色 | 规则禁用 + PENDING_BUSINESS_DECISION，不虚构时限 |
| D-004 | 生产文件扫描引擎（ClamAV vs Mock） | 默认 Mock，显式 clamav 切换 |
| D-005 | Lead 联系方式保留期限/撤回同意流程 | retention_until 默认 NULL |

## 未完成实现 / 缺口（NOT_IMPLEMENTED）

| 项 | 说明 |
| --- | --- |
| 依赖 Critical 3 / High 18 修复 | 未修复（审计已重跑，`DEPENDENCY_SECURITY_REPORT.md`）；商业发布阻断项 |
| HTTP E2E（15.4） | 本阶段未执行（`HTTP_E2E_REPORT.md`） |
| 浏览器 E2E（15.5） | 本阶段未执行（`BROWSER_E2E_REPORT.md`） |
| 交易闭环 A–M 端到端复跑（10.5） | 本阶段未执行（`COMMERCE_E2E_REPORT.md`） |
| 公开追踪链接 `/t/:slug` 匿名访问与限流 | 未实现（需公开路由安全评审）；当前事件经认证 `POST /api/v1/media/attribution/ingest` |
| 平台侧 Media 跨租户监控接口 | 无平台 Media 只读 API，未虚构页面；平台仅 Outbox/SLA/任务中心/文件事件可用 |
| Media 分发 `DRAFT` 状态 HTTP 暴露 | 未暴露（创建即 QUEUED，可带未来 schedule_at） |
| `MEDIA_RATE_LIMITED` 限流器 | 仅错误词汇表保留，无限流中间件 |
| Lead 自动保留清理任务 | 未实现（字段已预留） |
| 文书下载拒绝事件的逐条审计写入 | `file_security_event` 已建表/授权，下载拒绝路径未逐条写事件 |
| 任务中心 PG 级并发压测脚本 | 未单独编写；由条件 UPDATE 语义 + 单测覆盖 |
| Media 迁移 0060 的 `file_id` 外键 | 逻辑引用 `file_object.id`（无 FK，类型/顺序原因见 DB 文档） |
| 平台权限细粒度位（Outbox/SLA 写复用 `platform:refund:decide`） | 未引入新权限位，待产品/安全决策 |
