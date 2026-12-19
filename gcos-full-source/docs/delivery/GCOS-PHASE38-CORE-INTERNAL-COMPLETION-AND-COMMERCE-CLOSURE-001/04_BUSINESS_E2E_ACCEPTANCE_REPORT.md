# 业务端到端验收报告

## 本轮 E2E 范围与结论
本轮为缺陷收尾轮，不重复已通过的全业务链路验收。对任务书 §15.3 的六条链路，逐条给出**当前实测依据来源**，不把测试通过数冒充需求完成数。

| 业务链路 | 本轮依据 | 结论 |
|---|---|---|
| 交易链路（商品→购物车→订单→支付意图→支付状态→履约→退款→财务） | API 全量回归 pass；ORD/FEE/PAY 属已实现+Provider 授权边界 | 内部 PASS；真实资金 PASS_WITH_GAPS（BLOCKED_EXTERNAL） |
| SaaS 链路（套餐→订阅→entitlement→权限→用量→配额→账单） | 订阅状态机 49 passed；**本轮修复 PG 续费幂等持久化并有真实 PG16 前后证据**；配额/账单保持披露 | 订阅/entitlement 内部 PASS；配额 entitlement 联动与定价 PASS_WITH_GAPS（授权/商业边界） |
| 建站链路（入口→模板→编辑→保存→发布→公开→版本→回滚） | Phase30 历史浏览器证据沿用；本轮未重跑、未重写 | PASS_WITH_GAPS（本轮未重跑，不伪造新证据） |
| 文件链路（上传→隔离→扫描→状态→授权下载） | API 全量回归 pass；MinIO/ClamAV 属外部 | 内部 PASS；真实扫描 BLOCKED_EXTERNAL |
| 平台运营链路（平台身份→权限→报表→告警→处理→审计） | reporting/SLA 代码核验 + API 全量回归 pass；DEFINER 全链路未本轮验证 | PASS_WITH_GAPS |
| 灾备链路（备份→校验→隔离恢复→验证→记录） | recovery-drill.service.test pass；备份元数据历史遗留不一致见 08 | 内部演练 PASS；生产级 NOT_IMPLEMENTED |

## 本轮新增的真实 E2E 证据（唯一一项）
**SaaS 续费幂等端到端（真实 PG16）**：
- 前置：隔离 scratch 库，0001..0071 迁移 73/0，播种 tenant。
- 动作：createTrial → ACTIVATE → RENEW_START → RENEW_SUCCEEDED(2027-01) → 新仓库实例重放同一 eventKey。
- 断言：APPLIED 后 billingPeriodKey/appliedRenewalKeys 持久化；重放返回 DUPLICATE_EVENT；DB 中该 event_key 恰好 1 行。
- 结果：修复前失败（billingPeriodKey=undefined），修复后 1 passed / 0 failed。
- 日志：`evidence/subscription_renewal_idempotency_pg16.log`、`evidence/subscription_renewal_idempotency_BEFORE_FIX_reproduction.txt`

## 不伪造声明
- 未把 env-gated SKIP 计为 PASS。
- 未把隔离环境验证写成生产验证。
- 未把 mock/in-memory 写成真实 Provider/持久化。
