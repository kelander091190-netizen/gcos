# Phase31 商户与平台管理闭环 — 最终交付报告

任务：`GCOS-PHASE31-MERCHANT-PLATFORM-COMPLETE-001` + `GCOS-PHASE31-MERCHANT-PLATFORM-DETAILED-IMPLEMENTATION-001`
执行模式：四并行实施工作流 + team-lead 独立集成验收。
授权：用户显式授权两本任务书全部实施；四项前置授权（在线 cutover / 0043-0044 隔离执行 / 0046 创建 / 账本验证器修复）已落实于隔离环境。

## 0. 结论

| Gate | 结果 |
|---|---|
| 冻结边界（三哈希） | `PASS`（逐字节未变） |
| Migration 隔离执行与回滚 | `PASS`（0043/0044 + 0046-0049，17 断言全过） |
| 后端安全修复 | `PASS`（7 项 FIXED，见下） |
| 前端真实接线 | `PASS`（40 页接真实 API，W3 引擎未触碰） |
| 集成测试 | `PASS`（API 1084/Web 103，0 failed） |
| typecheck / build | `PASS`（隔离 build 目录规避宿主 safe-delete shim） |
| baseline / ledger / 敏感扫描 | `PASS`（21/21、54/54、0 hit） |
| 权威 V2 账本补登 | `BLOCKED_AUTH`（需单独授权，未静默伪造） |
| ops 六 Port 全量 PG / ADM-006 完整落地 | `PARTIAL`（领域与端点已实现，durable adapter/DB 角色/运行时消费点待补） |
| 真实 Provider / 资金 / 身份 / 生产 cutover | `BLOCKED`（生产未授权，不在本轮范围） |
| `COMMERCIAL_RELEASE` | `NOT_READY` |

**判定：`ENGINEERING_GATE = PASS`；`PHASE31_FINAL_RESULT = PASS_WITH_GAPS`（工程实现与隔离验证完成，生产级要素与权威账本登记未授权，不得记为商业可用）。**

## 1. 实施范围与真实变更

### 1.1 数据层（工作流A/D，报告 20/21/24）
- **账本验证器修复**：删除 `verify-migration-ledger-v2.py` 与 `migration_ledger_executor_v2.py` 中硬编码 `True` 的"SIGNATURE SHA 48/48 一致"，改为逐文件实算 SHA256 并比对，输出真实 PASS/FAIL 与差异。新增 4 项篡改检测单测，共 28/28 OK。独立复跑：`SUMMARY pass=12 fail=0`，篡改一个 expected SHA 后验证器返回 FAIL + 退出码 1。
- **新 Migration 0046–0049**（各 Up/Down）：0046 商户邀请（状态机 + token_hash UNIQUE + append-only 事件表）、0047 RBAC 三表、0048 ops_task（显式不复用支付域 worker_task；PLATFORM 行 scope 双 GUC fail-closed）、0049 经营配置（tenant PK + JSONB + version 乐观锁）。8 表全部 ENABLE+FORCE RLS + policy，身份只引用既有 `app_user(id)`，未自建 identity 表，冻结的 0006/0013/0014 与 payment 语义未触碰。
- **隔离执行验证**：容器 `gcos-migverify-pg16` / 库 `gcos_full_mig_verify_008`（仅隔离，未连生产）。0043/0044 与 0046-0049 均完成 Up → 结构核验 → 行为测试 → Down 逆序回滚 → Re-Up 恢复。行为断言 T0–T16 共 17 项全 PASS，覆盖：正确 GUC 读本租户行、错误/空 GUC fail-closed、跨租户 INSERT 被 WITH CHECK 拒绝、append-only 事件表 UPDATE/DELETE 被 `PHASE1_APPEND_ONLY_VIOLATION` 拒绝、0048 PLATFORM 行默认不可见且须 `scope='1'`+actor 非空、0049 version 条件递增。执行前后各 pg_dump 留证，Down 后表清单与执行前逐行一致。
- **team-lead 独立抽验**：实连隔离库确认 8 表 `relforcerowsecurity=true`、append-only 触发器在场；非采信报告自述。

### 1.2 后端（工作流B，报告 22）
7 项安全修复 FIXED（均附 file:line 与测试）：
1. Website 写操作角色门（`MerchantRoleGuard`，6 处）
2. 账户注销 Owner 保护
3. `loadInvitationEvents` 跨租户裸 query → 强制 tenant scope
4. 审计 `actor_role` 恒写 OWNER → 取实时 DB membership
5. 入驻申诉 SoD（reviewer 服务端取，禁自审）
6. 平台通知收件人硬编码 `PLATFORM_SUPPORT` → 按角色解析
7. incident 写操作补 platform 权限位 + step-up
8.（第 10 项）幂等键：`x-request-id` 仅作 trace，Ops 改用服务端生成/校验的 `req.idempotencyKey`

PARTIAL/BLOCKED：
- ops 六 Port 仍 InMemory（仅 atomic PG partial path），durable adapter 未全接 → `PARTIAL`
- ADM-006 feature flag：领域服务、五维 scope、乐观锁、maker-checker、MFA、guard、create/mutate/evaluation 端点与单测已实现；三表、durable adapter、SRE DB 角色、运行时消费点仍 `BLOCKED`，生产 fail-closed。
- 三哈希复核未变。

### 1.3 前端（工作流C，报告 23）
- 40 页接真实 API：商户端 24（含订阅页）、平台端 16（含 feature-flags/incidents/ops/tasks）。地基：middleware 鉴权、ResourceState/AsyncButton/Tabs/Modal、ApiTable、useApiList；api-client 修为 DEMO_MODE 显式启用、4xx 不重试/5xx+网络最多 3 次、离线文案、CSRF 头；按 unified controller 真实路由补入 subscription/incident 10 个 operationId 到契约白名单（非绕过校验）。
- BLOCKED 页明确标注、无假数据：`/platform/ops/tasks`（后端无路由）、订阅 plans 目录端点、退款/履约写操作证据链、邮箱换绑/Owner 交接/自定义域名/政策页保存。
- W3 引擎零改动（team-lead 核对 lib/w3 与 components/w3 目录 mtime 无变化），未碰 Phase30 三入口与八个商品 Block。

### 1.4 集成阶段抓到并修复的合规回归
team-lead 独立跑 API 全量测试发现 2 failed，真因是前端重写页面丢了合规文案（后端误判为"与我无关"）。**没有改测试绕过，而是恢复真实文案**：
- dashboard/reports 页恢复 `REPORTING_MOCK_WARNING` + UTC/币种/来源标识（禁止 Mock 冒充真实收入）。
- settlement 页补 `Provider 资金事实` 七状态卡（GCOS 不托管本金的硬边界声明）。
修复后 API 全量 1084 passed / 0 failed。

## 2. 集成验收证据（team-lead 独立执行）

| 检查 | 命令 | 结果 | 证据 |
|---|---|---|---|
| API 全量测试 | `pnpm --filter @gcos/api test` | 1084 passed / 196 skipped / **0 failed** | `evidence/P31_API_TEST_FINAL.log` |
| Web 全量测试 | `pnpm --filter @gcos/web test` | 10 文件 / 103 passed | `evidence/P31_FRONTEND_TEST.log` |
| typecheck | `pnpm typecheck` | exit 0 | `evidence/P31_TYPECHECK.log` |
| build | `NEXT_DIST_DIR` 隔离 + `next build` | exit 0（默认目录撞宿主 safe-delete shim，非代码问题；见 `P31_BUILD.log` 的 `SAFE_DELETE_BULK_CONFIRM_REQUIRED`） | `evidence/P31_BUILD_ISOLATED.log` |
| baseline | `node scripts/verify-baseline.mjs` | 21/21 PASS | `evidence/P31_BASELINE.log` |
| migration ledger | `node scripts/verify-migration-ledger.mjs` | 54/54 PASS | `evidence/P31_LEDGER.log` |
| 冻结三哈希 | sha256sum 逐字节比对 | 全部 UNCHANGED | 本报告 §0 + `evidence/P31_D2_FREEZE_HASHES_AFTER.txt` |
| 账本验证器 | `verify-migration-ledger-v2.py` | pass=12 fail=0，篡改检测 FAIL | `evidence/P31_D_VERIFY_LEDGER_AFTER_FIX.log` |
| 敏感扫描 | grep 密钥/私钥/口令模式 | 0 hit | 本报告 §2 |

## 3. 未闭合项（如实披露，不得记为 PASS）

1. **权威 V2 账本补登**：0043/0044 + 0046-0049 未写入权威控制文件账本。按仓库规则需新增控制文件版本 + 同步 baseline 24/48 断言 + 独立书面授权，超出"账本验证器修复"授权。隔离执行事件已在独立证据账本 `PHASE31_ISOLATED_EXECUTION_LEDGER.md` 记录真实哈希，**未伪造权威 APPLIED**。
2. **ops 六 Port 全量 PG + ADM-006 完整落地**：领域/端点已实现，durable adapter、0037 之后所需的 feature flag 三表、SRE DB 角色、运行时 gate 消费点未接，生产路径 fail-closed。
3. **生产级要素**：真实 Provider、资金、真实身份、生产邮件、云部署、商业 MFA enforce、生产 DB cutover 均未授权、未执行。
4. **端到端浏览器 E2E**：本轮聚焦工程门禁与隔离数据验证，未跑全平台浏览器 E2E（列为后续独立验收）。
5. **端到端 pages 无后端端点的 BLOCKED 项**：见 §1.3，页面明确标注、无假数据冒充。

## 4. 合约与审计边界

- 冻结四哈希未变；payment 状态机、`fact.to` 唯一履约出口、payment.ts/webhook.ts/amount.ts、0006/0013/0014/finalize 签名、intent 白名单与退款语义均未触碰。
- GCOS 仍不做 MoR、不托管本金、不建钱包、不自行二次清算。
- 生产 DB / Provider / 真实资金 / 真实身份资料 / 生产邮件 / 云部署 / 商业 MFA enforce 均未授权。

## 5. 交付物索引

- 本报告 `00_PHASE31_FINAL_DELIVERY_REPORT.md`；工作流报告 20/21/22/23/24 + `PHASE31_ISOLATED_EXECUTION_LEDGER.md`。
- 证据 64 份在 `evidence/`（API/Web 测试、baseline/ledger、build、迁移 Up/Down/Re-Up 日志、pg_dump、行为测试、表清单 diff、冻结哈希、SHA256）。
- 源码变更：85 个文件（apps/api/src、apps/web/src、infrastructure/db/0046-0049、scripts 验证器）。
