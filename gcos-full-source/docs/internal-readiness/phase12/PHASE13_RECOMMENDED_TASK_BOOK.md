# Phase 13 Recommended Task Book

任务编号（建议）：`GCOS-PHASE13-COMMERCE-DEPTH-AND-GOVERNANCE-001`  
前置：Phase 12 `PASS_WITH_GAPS`  
性质：推荐任务书，不是已批准执行令。

## 1. 建议目标

把 Phase 12 已打通的内部商业链路推进到“运营可用、治理清晰、证据可审计”，仍不连接真实 Provider、真实资金或生产环境。

建议判定项：

```text
COMMERCE_OPERATIONS:            PASS_WITH_GAPS / PASS
BUILDER_W3_DEPTH:               PASS_WITH_GAPS
PLATFORM_GOVERNANCE:            PASS_WITH_GAPS
INTERNAL_RELIABILITY:           PASS_WITH_GAPS
COMMERCIAL_RELEASE:             NOT_READY
```

## 2. 工作流 A · 运营闭环

- 商户入驻草稿/提交接入资料向导，服务端能力闸保持 DENY 默认。
- 商品发布与审核状态形成商户→平台→买家的完整状态时间线。
- 数字服务履约独立时间线页，与支付状态严格分离。
- 退款/争议处理形成商户与平台双视角，金额字段标注业务口径。
- 结算中心按 Phase 11 F5 七状态分栏实现只读视图，禁止“可提现余额”。

## 3. 工作流 B · 权限与租户

- 为 `/merchant/*` 写操作建立服务端细粒度角色矩阵，不靠前端隐藏。
- 建立无 RLS 表替代隔离矩阵：0031 / 0035 / 0036 / buyer / outbox。
- 保留 SUPPORT/VIEWER 权限边界，任何扩展需新 Decision Request。
- 平台 legal-hold 与 MFA 恢复复核形成完整操作页与证据链。

## 4. 工作流 C · 建站系统

- 在既有引擎上增强 W3：顶层拖放插入、区块属性面板、预览一致性。
- 为 AutosaveQueue 增加刷新前 flush 与明确未保存提示，不丢草稿。
- Layout 独立 schema 与版本化需设计决策，禁止另起第二套引擎。
- 模板市场、自定义域名、多语言与 CDN 策略单列授权。

## 5. 工作流 D · 可靠性与治理

- `.env.example` 运行模式已显式化；继续建立 CI 中“默认单测 vs 真实集成 gate”双报告。
- Migration apply-order 单一索引与决策出处链接；不改冻结脚本与编号。
- response/money 语义收敛需授权设计；在此之前保持同步测试。
- DI/HTTP 动态拓扑可按只读 tracing 任务补强，不宣称静态图已覆盖。
- Worker NOOP delivery 边界写入运维手册；禁止把 SENT 表述为真实外发。

## 6. 工作流 E · 报表与体验

- 商户统计与平台报表改为服务端聚合，口径、时间范围、数据来源随图表展示。
- 三套 Shell 完成可访问性与像素级截图验收；移动端焦点管理、ESC 关闭抽屉。
- 空状态、错误态、加载态覆盖全部核心表格与表单。

## 7. 不在 Phase 13 默认范围

- Airwallex 生产 API、Sandbox 凭证、真实 Connected Account。
- 真实支付、退款、分账、Payout、KYC/KYB 与生产税务服务。
- 生产数据库、生产 Migration、生产部署、商业 MFA enforce。
- 删除生成产物重复副本、历史备份或冻结文件。

## 8. 验收与备份

代码变更仍须执行 I 盘 `--code-change --no-prune` 正式备份、CRC 与恢复样本验证；集中验收需包含 typecheck / lint / test / build、baseline、migration ledger、安全回归、冻结守卫与敏感扫描。
