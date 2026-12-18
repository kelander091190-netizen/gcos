# 12_REMAINING_ISSUES — 未完成项与阻塞原因

> ⚠️ **推送后状态（POST-PUSH-003）**：本报告正文 HEAD/推送字段为实施结束快照（`bc1244df…`，未推送）的历史口径。REMEDIATION-002 成果其后已由用户授权推送，当前权威 HEAD=`a66bd830…`（本地=远端 delivery、clean；main=`aeeb3afd…` 未动）；详见 `docs/internal-readiness/final-internal-completion/GCOS_POST_PUSH_STATE_003.md`。

最终状态口径：`DONE / IMPLEMENTED_UNVERIFIED / PARTIAL / NOT_IMPLEMENTED / BLOCKED_EXTERNAL / BLOCKED_AUTH / DEFECT`。本轮未发现需要新增 `DEFECT` 的未修复缺陷；历史 DEFECT 保留在 `history/`。

## 1. 外部依赖（BLOCKED_EXTERNAL，8 项）

ONB-003 / PAY-006 / PAY-009 / ADM-004 / GEO-001 / GEO-003 / GEO-004 / GEO-005。

原因：真实 Provider / Corridor / KYC / 法律 / Sandbox 未授权或不可用。Mock / Sandbox / INTERNAL_SIMULATION 不得写成真实能力。

## 2. 授权与决策（BLOCKED_AUTH / DEC-01…DEC-07，9 项 + 架构项）

- STORE-003 / CAT-006 / CAT-007 / CAT-008 / PAY-013 / CMS-001 / CMS-002 / CMS-003 / GEO-002：需创始人授权或 PRD 0.3 降级解锁。
- DEC-01/02/03：0067、16 个 DEFINER、35 张无 RLS、19 张 DELETE、`USING(true)`、reconciliation 残余。
- DEC-04/05：Step-up Ticket 跨实例持久化与共享方案；本轮只用决策证据记录，不改存储语义。
- DEC-06：账户关闭删除范围 / 法务保留期；服务保持 never deletes data。
- 冲突 C：多租户主租户选择；冲突 D：MFA enforce 默认值（保持 shadow）。

## 3. 矩阵内部缺口（PARTIAL / IMPLEMENTED_UNVERIFIED）

63 项可内部完成缺口的逐项事实核验见 `evidence/GAP_TRIAGE_002.md`。要点：

- 多数 PARTIAL 的真实阻塞是授权/决策边界，不是代码缺失；不得为完成率改 DONE。
- SUB-001…004、USAGE-001…003 等已有真实代码与测试通过，但持久化/计费/API 授权未决策，状态保留 PARTIAL。
- IMPLEMENTED_UNVERIFIED 5 项（TEN-005、STORE-002、ORD-004、PAY-007、ADM-007）需真实浏览器/HTTP 运行证据归档。
- FIN-005、OPS-005 仍 NOT_IMPLEMENTED：缺运行证据与独立灾备演练。
- 20 项完整浏览器 E2E 全集：NOT_RUN，不虚报 PASS。

## 4. 本轮新增但仍 OPEN

- Step-up：进程内 Map 跨实例不共享；无显式运行时 kill switch；body 绑定为可选（不传 `requestBody` 时按旧 unbound 票兼容）。已修复 body 绑定、审计 sink、并发原子消费，但 DEC-04/05 仍待决策。
- 账户关闭：卖家侧检查由 P0-3.2 执行体处理；DEC-06 范围决策未定。
- 报告一致性：5 项不一致已逐份比对收口；但最终 HEAD 仅追加台账/备份证据，业务测试区间仍为 `86b97501…`–`340f253b…`，本轮已补跑 API/Web 全量测试与隔离 DB 验证，版本覆盖关系见 `08_TEST_REPORT.md`。

## 5. 明确不宣称

- 不宣称商业发布 READY：`COMMERCIAL_RELEASE=NOT_READY`。
- 不宣称真实支付/退款/Provider/OAuth/身份/KYC/MinIO/ClamAV 验收通过。
- 不宣称生产 Migration、生产部署、生产恢复演练已执行。
- 不宣称 SKIP / NOT_RUN / BLOCKED 为 PASS。

## 6. Git 状态

- 基线 HEAD 与最终交付 HEAD 均为 `bc1244df1530bd5678760e16444b4780bc5cd2fc`（本轮未生成新提交，未推送）。
【推送后更新 POST-PUSH-003】本段为实施结束快照历史口径；其后已由用户授权推送，当前权威 HEAD=`a66bd83024bcc2dec5a9e9608062dec4178f548a`（本地=远端 delivery、clean），详见 `docs/internal-readiness/final-internal-completion/GCOS_POST_PUSH_STATE_003.md`。
- `main` 仍为 `aeeb3afde795c2aa420bf9b8df99c031f2bffa6c`，未改动。
- 交接目录与本轮交付目录未提交 Git，按边界不提交、不推送。
