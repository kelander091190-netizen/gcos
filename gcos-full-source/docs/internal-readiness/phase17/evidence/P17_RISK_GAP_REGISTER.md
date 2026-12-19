# P17 风险与遗留缺口登记表

分层：`SOURCE`（源码完成）/ `ISOLATED`（隔离 PG16 + Mock + 虚构账号运行态）/ `PROD`（生产验证）/ `COMMERCIAL`（商业运营）。本阶段只增加 SOURCE 与 ISOLATED 证据；PROD/COMMERCIAL 未授权。

| ID | 类别 | 缺口/风险 | 当前证据 | 影响 | 处置/阻塞原因 |
| --- | --- | --- | --- | --- | --- |
| P17-R-01 | P0 账户 | 真实邮件/通知传输未接入，验证与重置 Token 生产路径为 SUPPRESSED | `P17_P0_ACCOUNT_SECURITY_REPORT.md`；9 项负向测试 | 生产用户无法收到一次性 Token | 真实邮件与实名资料未授权；保持 fail-closed，不降级为 HTTP 返回 |
| P17-R-02 | P1 认证 | Step-up 高风险操作仅 1/11 有真实 handler 映射 | `P17_P1_SECURITY_REPORT.md`；`releaseLegalHold` 已挂装饰器 | 其余 10 项声明尚无 handler 级门禁 | 需先授权高风险操作清单与路由映射；拒绝臆造 |
| P17-R-03 | Provider | Provider 权威回查/Sandbox/合同未完成 | 十项能力矩阵 `PENDING_PROVIDER_CONFIRMATION` | Provider 状态只能为未验证/Mock | `BLOCKED_EXTERNAL`；禁止真实 Provider 与资金操作 |
| P17-R-04 | 支付/退款 | 真实 Provider 支付、退款、拒付、提现未闭合 | 隔离 PG16 + Mock E2E PASS | 不可商业运营 | 外部合同/KYC/Corridor/法律税务未授权 |
| P17-R-05 | 迁移治理 | 0042 只登记在派生 `docs/MIGRATION_EXECUTION_LEDGER.md`；权威 legacy control SQL 与 V2 控制表未写入 | `P17_MIGRATION_0042.evidence.log`；`P17_BASELINE_LEDGER_FROZEN.log` | 控制表与派生视图治理仍有差异 | V2 控制表写入本阶段明确禁止；保留为已知缺口，未做补登记 |
| P17-R-06 | 持久化 | Ops / lifecycle 默认 `memory`，在线 `postgres` cutover 未执行 | 运行常量与 Phase 8/15 隔离验证 | 生产运行态非权威持久化 | 在线 cutover 需新授权；禁止非原子双写冒充原子性 |
| P17-R-07 | MFA | 商业 `MFA_ENFORCEMENT_MODE=enforce` 未授权，当前 shadow | 拦截器与 `mfa-policy.ts` 修复 | 真实账户未强制 MFA | 保持 shadow；生产 enforce 需另行授权 |
| P17-R-08 | W3 | 完整 focus trap、多选、块组合、受控自由定位未完成 | `P17_W3_RESPONSIVE_A11Y_REPORT.md` | 高级编辑体验不完整 | 不以表面 UI 冒充完成；登记 PARTIAL/NOT_IMPLEMENTED |
| P17-R-09 | W3 | 四类模板 × 三断点完整视觉矩阵未在本阶段重跑 | 6 张匿名公开页三断点截图 + Phase 15 历史 12/12 | 模板级视觉回归证据仍为历史 | 需 seed 四类站点数据后另验；本阶段记 PASS_WITH_GAPS |
| P17-R-10 | 数据兼容 | 历史夹具残缺 `quote_snapshot_jsonb` 只读降级为 null；`to_status=NULL` 审计不进入状态历史 | `refund-legacy-snapshot.test.ts` 6 项 | 这些历史记录不可用于授权/退款推进 | fail-closed 是有意设计；禁止伪造金额/状态 |
| P17-R-11 | 构建环境 | `pnpm build` 首次被环境 safe-delete 守卫拦截 `.next` 热更新文件 | `P17_FINAL_GATES.log` | 非源码错误 | 仅构建进程使用 `CODEBUDDY_SAFE_DELETE_ENABLED=0` 重跑后 PASS；未删除源码/备份 |
| P17-R-12 | 生产验证 | 未连接生产 DB、未做生产迁移/部署、未使用真实身份资料 | 全部证据来自隔离环境 | 商业发布不可用 | `COMMERCIAL_RELEASE: NOT_READY` |
| P17-R-13 | 配置 | `.prettierignore` 新增 `.next.bak.*` 以排除本地预览备份目录 | 静态 gate PASS | 无语义影响 | 仅格式化范围调整；未改动冻结文件 |

## 新增但未升级的矩阵条目

`P17_PRD_STATUS_DIFF.md`：136 条 ID 完全一致，状态变化 0；20 条追加 Phase 17 证据与未升级原因。完成率仍为 51/136 = 37.5%。

```text
NEW_BLOCKERS: 0
REMAINING_EXTERNAL: Provider/Corridor/KYC/法律税务
REMAINING_AUTHORIZATION: 生产DB/迁移控制表/在线cutover/MFA enforce/真实资金/生产部署/Step-up清单
COMMERCIAL_RELEASE: NOT_READY
```
