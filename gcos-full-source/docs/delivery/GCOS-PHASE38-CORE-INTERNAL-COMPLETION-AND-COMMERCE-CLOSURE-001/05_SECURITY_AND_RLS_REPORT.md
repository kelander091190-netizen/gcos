# 安全与 RLS 报告（NEW_GAP-001~004 只读复核）

本轮按 §10 要求对四个 DB 安全遗留项做**只读风险分析**，未改冻结 SQL、未执行 0067–0070 生产迁移、未绕 RLS、未改 SECURITY DEFINER owner、未改 gcos_app 权限、未创建生产对象。

## 复核依据
- 迁移源码：0067–0070 与 0053/0044（FORCE RLS 策略片段已在 pre-flight 读取）。
- 历史证据：`chat gpt审核/` 既有 `GCOS_FINAL_REPORT_20261219.md` 与 isolation 验证日志（沿用，不重复执行）。
- 当前隔离库角色：`gcos_app` 对两张订阅表为 SELECT/INSERT/UPDATE，事件表 SELECT/INSERT；无 BYPASSRLS（0053 内有 fail-closed 断言）。

## 四项只读结论
| ID | 问题 | 只读复核结论 | 本轮动作 |
|---|---|---|---|
| NEW_GAP-001 | app.tenant_id 由 gcos_app 透传，非 DB 边界 | 风险属实：GUC 由应用层 SET LOCAL，trusted app 可设置。缓解依赖应用层 withTenant 与 FORCE RLS 政策。 | 无改动；需创始决策是否引入 DB 级不可伪造租户上下文 |
| NEW_GAP-002 | 16 个 SECURITY DEFINER 函数 owner 为 migadmin（超级用户） | 风险属实：DEFINER 以超级用户执行，权限面偏大。改 owner 需生产授权且可能影响现有调用。 | 无改动；输出 Decision Request（见下） |
| NEW_GAP-003 | ops_sla_rule / media_channel_provider 存在 USING true 全域读策略 | 风险属实：策略对Platform全域可读。是否收窄属平台数据可见性商业/安全决策。 | 无改动；输出 Decision Request |
| NEW_GAP-004 | gcos_reconciliation_case_list_v2 可被 gcos_app EXECUTE 且函数体读平台 GUC | 风险属实：EXECUTE 面偏宽。撤销权限可能破坏对账调用。 | 无改动；输出 Decision Request |

## Decision Request（摘要，需 ChatGPT/创始人决策）
1. **NEW_GAP-002**：方案 A 保持现状+最小权限审计；方案 B 将 DEFINER owner 改为专用低权限角色（需逐个验证函数体依赖）。推荐 B 但需授权窗口与回滚脚本。影响：所有 DEFINER 调用方。回滚：恢复 owner 至 migadmin。
2. **NEW_GAP-003**：方案 A 保持 Platform 全域可读；方案 B 增加 tenant 维度或角色维度谓词。推荐先做数据分级再定。影响：SLA/媒体渠道平台读面。回滚：恢复 USING true。
3. **NEW_GAP-004**：方案 A 保留 EXECUTE；方案 B REVOKE gcos_app 并改由平台 DEFINER 包装。推荐 B。影响：对账列表调用。回滚：GRANT EXECUTE 归还。
4. **NEW_GAP-001**：方案 A 维持应用层 GUC（现状）；方案 B 引入 DB 级 session 绑定。推荐在平台权限模型统一设计时处理。

## 本轮安全正面事实
- 本轮新增 SQL 只在既有 withTenant 事务内、参数化、无跨租户路径。
- `event_key` 的 UNIQUE(tenant_id,event_key) 是**收紧**，不放松任何权限。
- 敏感信息复扫见 `evidence/`（见 06/09），无本地绝对路径/凭据泄露。
