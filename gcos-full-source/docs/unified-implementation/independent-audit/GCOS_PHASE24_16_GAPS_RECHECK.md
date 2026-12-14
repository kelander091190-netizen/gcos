# GCOS Phase24 16 项历史缺口独立复核

GENERATED_AT: 2026-12-10T00:25:27+08:00

```text
GAP_RECHECK_RESULT: PARTIAL
RESOLVED: 0
PARTIAL: 6
BLOCKED: 9
UNVERIFIED: 1
```

| # | 缺口 | 独立状态 | 证据 | 结论 |
|---|---|---|---|---|
| 1 | 退款权威证据链 | BLOCKED | refund_request=422 REFUND_AUTHORITATIVE_EVIDENCE_MISSING | 保持 BLOCKED |
| 2 | Buyer Master ID 全链绑定 | BLOCKED | identity_links=401; buyer_identity_link 未 FORCE RLS | 保持 BLOCKED |
| 3 | 数字服务履约 | BLOCKED | service fulfillment BLOCKED_MIGRATION_0043 | 保持 BLOCKED |
| 4 | Migration 0028/0042/0043 | BLOCKED | 0043 哈希未变，未执行、未授权 | 保持 BLOCKED |
| 5 | public.identity_entity | BLOCKED | RLS 快照 MISSING | 保持 BLOCKED |
| 6 | ClamAV/MinIO/Worker | BLOCKED | clamav=0; timeout tests skipped | 保持 BLOCKED |
| 7 | Ops Ticket 状态流转 | PARTIAL | create/list 2xx，重启 200；无完整状态机 | PARTIAL |
| 8 | Dispute 证据/裁决/审计 | PARTIAL | create/list 2xx；无裁决审计闭环 | PARTIAL |
| 9 | Risk/SLA 持久化 | PARTIAL | domain unit tests pass; no API/repository | PARTIAL |
| 10 | W3 D2 完整矩阵 | UNVERIFIED | 仅 HTML/gallery/detail 200 | UNVERIFIED |
| 11 | Finance 并发审批与锁定 | PARTIAL | 单链 create/decide/read/lock 2xx；无并发 | PARTIAL |
| 12 | 默认 Repository cutover | BLOCKED | 最终报告明确默认 memory | 保持 BLOCKED |
| 13 | RLS FORCE 覆盖 | PARTIAL | product/customer_order true; buyer_identity_link/ops_ticket/ops_dispute false | PARTIAL |
| 14 | Provider/资金/身份/通知/生产 MFA | BLOCKED | 均未授权，无运行证据 | 保持 BLOCKED |
| 15 | 团队邀请真实邮件 | PARTIAL | invite 2xx；token 模拟投递 | PARTIAL |
| 16 | 统一领域能力上线闭合 | PARTIAL | 11 files +15 tests; API NOT_EXPOSED | PARTIAL |

本表不把“测试文件存在”或“接口 200”等同于完整业务闭环。Migration 0043、生产 DB、真实 Provider、真实资金、真实身份资料、生产通知和生产部署均未执行。隔离 PG16 的 200/201 只能证明虚构数据在隔离环境中的接口与持久化读回。
