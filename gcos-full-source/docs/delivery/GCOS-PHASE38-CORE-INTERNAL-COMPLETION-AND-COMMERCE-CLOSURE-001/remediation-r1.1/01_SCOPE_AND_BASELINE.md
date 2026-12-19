# 01 — 范围、基线与执行边界

## 1. 任务标识

- 任务：`GCOS-PHASE38-R1.1-AUTHORITATIVE-COMMERCE-CLOSURE-REMEDIATION-001`
- 性质：Phase38 R1 之后的集中补修、真实业务接线、并发安全修复、集成验收。
- 执行分支：`delivery/internal-closure-full-source-20261219`
- 权威基线 HEAD：`b6fd090c1cb38b8a791bc34e07a660e5041c6c32`
- `main` 当前指向：`aeeb3afde795c2aa420bf9b8df99c031f2bffa6c`
- 权威源码工作区：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`
- Git 交付克隆：`C:\Users\Administrator\gcos_git_work\gcos_remediation_clone`
- Git 源码子树：`gcos-full-source/`

开始前已核对：本地 HEAD、远端 delivery HEAD、`git status --short` 和 `main` 指向。本地与远端 delivery 均处于 `b6fd090c…`，工作区干净；未覆盖远端新增提交，未修改 `main`，未强推，未重写历史，未合并 PR。

## 2. 本轮目标

把 R1 已建立的服务端权威套餐、订阅、续费、用量和配额能力，从内部模拟验证推进到真实业务闭环：

`套餐目录 → 订阅 → Entitlement → 可信业务事实 → 用量计量 → 数据库级原子配额预留 → 真实业务执行 → 确认或释放 → 用量和配额查询`

## 3. 必须完成的范围

1. 真实业务用量事件接线：视频发布、帖子发布、文件存储。
2. 数据库级配额原子性，替代单进程 `QuotaReservationLedger`。
3. 真实业务动作前置拦截：`Reserve → Execute → Confirm` / `Reserve → Execute Failed → Release`。
4. 套餐与权限继续由服务端权威决定。
5. 续费可信事件边界保持不变，不宣称接入真实支付。
6. 解释 R1 交付清单与 Git 差异争议，尤其是 `postgres-unified.repository.ts`。
7. 真实应用模块集成验收。
8. 工程回归，逐项记录真实退出码，SKIP 不计 PASS。
9. 独立安全备份、verify、隔离恢复演练。

## 4. 明确不做

- 不连接生产数据库，不执行生产迁移。
- 不连接真实支付，不触发真实扣款、退款或出款。
- 不删除、不重建、不覆盖 `I:\GCOS\CURRENT`。
- 不绕过 RLS、RBAC、MFA、CSRF 或 Capability Gate。
- 不关闭 safe-delete 保护，不强制删除 `.next`。
- 不把 CMS 内存演示服务、模拟控制器测试或平台管理员手工提交事件当作真实业务闭环。

## 5. R1 成果保护

本轮确认以下 R1 成果仍在，未回退：

- `apps/api/src/unified/plan-catalog.ts`：服务端权威套餐目录。
- 客户端只提交 `planId` / `planVersion`；`features`、`entitlements`、`usageLimits`、`allowPause`、`allowDowngrade` 来自服务端目录。
- `apps/api/src/unified/trusted-renewal.ts`：可信续费来源、`RENEW_START` 商户边界、`RENEW_SUCCEEDED` 内部可信边界。
- `billing_period_key`、`applied_renewal_keys`、`event_key` 与唯一约束。
- PG16 续费幂等持久化。
- 财务导出分页、CSV 公式注入防护、财务审批并发修复。
- 平台权限 metadata、MFA fail-closed、tenant usage 去重键。
- R1 20 项 SaaS E2E、RLS 证据、PG16 证据。

## 6. `postgres-unified.repository.ts` 差异核查

任务书要求解释“R1 文档称未修改，而 Git diff 显示修改”的争议。核查结论如下：

| 检查项 | 结果 |
|---|---|
| `git diff ed857230..HEAD -- apps/api/src/unified/postgres-unified.repository.ts` | 空 |
| R1 前后 Git blob | 同为 `c6ec7008bf2bd2301ec01d89a7dd7cdb48475cc4` |
| Git 克隆工作区 SHA-256 | `d9aef7a5ae1f8f093e3539d7bc02bd11d8b0a489bcb46abffc1222d59a56e092` |
| 权威源码工作区 SHA-256 | 同上 |
| 相对 `main` 的状态 | `A`，因为 delivery 分支整体新增了 R1 源码体系 |
| 相对 R1 基线 | 未修改 |

因此“相对 main 为新增”和“R1 前后未修改”并不矛盾。本轮未为让报告一致而篡改任何 Git 记录。

## 7. 安全备份硬门

源码修改前已完成独立安全备份，配置：`rolling_config_R1_1_SAFETY_B.json`，目标：`I:/GCOS_R1_1_SAFETY_20261219B`。

第一版配置 `rolling_config_R1_1_SAFETY.json` 因日志写在 sourceRoot 内，bootstrap 扫描期间日志文件大小变化，导致 `size mismatch`；失败日志已归档。第二版将日志目录移到 sourceRoot 之外，bootstrap PASS，独立 verify PASS，之后才解除源码冻结。详见 `10_BACKUP_RESTORE_EVIDENCE.md`。
