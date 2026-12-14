# Phase 20 剩余缺口

## P0 — 商业发布硬阻断

1. **Migration 0043 未执行**：仅文件存在；隔离 PG16 Up/Down、结构验证、RLS/DEFINER 负向测试未做。
2. **Provider 外部依赖**：合同、Sandbox、能力矩阵十项、Webhook 验签、retrieve 权威回查、退款/拒付/对账均未闭合。
3. **真实资金**：GCOS 不做 MoR、钱包或二次清算；资金事实不得从 Mock 升级为真实。
4. **生产 MFA enforce**：未授权；生产邮件与真实身份资料未授权。
5. **在线 cutover**：Fulfillment / MerchantEntityBinding / Ops / Outbox / AccountLifecycle 仍默认 memory；未做逐模块重启与原子性验证。
6. **health ready 真依赖探针**：DB/Redis 仍可能 skip，不能据此声称生产就绪。

## P1 — 产品与治理

7. **真实浏览器 E2E**：B-01～B-05 已源码闭合，但未在 seeded 隔离环境做 authenticated 端到端点击验证。
8. **购物车恢复覆盖**：B-05 依赖仍有效的服务端会话锚点；旧会话完全过期/撤销后无法恢复。
9. **V2 Migration 控制表**：0043 未登记，历史 19 项差异仍在；本阶段未写控制表。
10. **W3 高级交互**：模板中心 API、吸附参考线、完整键盘 tab-order 仍为 Phase18/19A 遗留。
11. **Fulfillment 权威语义**：`FulfillmentOrderAuthority` 仍 `MOCK_ONLY`；PG Repository 不等于真实履约授权。
12. **财务审批与期间锁定**：FIN-004/005 未闭合。

## P2 — 范围与规划

13. 订阅 / entitlement / 资源计量 / 账单范围未澄清。
14. 自定义域名、套餐库存、CMS 高级工作流仍为 PRD 0.3 授权后项目。
15. GEO / Corridor / 法律税务需外部决策。
16. 收尾完整备份因 I 盘空间不足失败；实施前权威备份仍有效，但需在释放空间后由创始人授权完成新的完整备份与恢复抽样。失败暂存目录保留；后续清理被批量删除安全门禁阻挡，未擅自删除。

## 本阶段明确不宣称

- 不宣称商业发布就绪。
- 不宣称生产数据持久化已完成。
- 不宣称 Ops/Outbox/AccountLifecycle 已在线切流。
- 不宣称真实 Provider 或真实资金能力。
- 不把单测 / fake-pool / 静态扫描等同于隔离 PG16 或生产运行态证据。
