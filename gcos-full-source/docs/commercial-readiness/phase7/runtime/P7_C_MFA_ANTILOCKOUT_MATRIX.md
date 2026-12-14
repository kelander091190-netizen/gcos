# Phase 7 Workstream C — MFA 防锁死矩阵与启用前检查表

任务编号：`GCOS-PHASE7-INTERNAL-PLATFORM-CLOSURE-001`
性质：内部平台工程验证。**不启用商业化 MFA enforce 切换。**
`MFA_ENFORCEMENT_MODE` 在生产/预生产默认 `enforce` 是配置默认值；本阶段实际部署环境未切换，仍保持内部 `shadow/off`。

## 一、角色 × 强制 MFA × 可达恢复路径矩阵

| 角色（scope） | 强制 MFA | 未注册时可达端点（防锁死） | 高风险 step-up | 恢复路径 |
|---|---|---|---|---|
| MERCHANT_OWNER | 是 | `mfa/enroll`, `mfa/confirm`, `login`, `logout`, `me`, 邮件/密码重置, `revokeAll`, `mfa/unbind` | account_closure, bulk_export, legal_hold_release 等 | TOTP / 恢复码 / `mfa/unbind`（需活体因子） |
| MERCHANT_ADMIN | 是 | 同上 | 同上 | 同上 |
| MERCHANT_SUPPORT / VIEWER | 否 | 全部（仅受各自授权约束） | 不强制 | 不适用 |
| PLATFORM_OWNER / ADMIN | 是 | `beginPlatformMfa`, `confirmPlatformMfa`, `login`, `logout`, `me`, 恢复端点, `mfa/unbind` | 全部 11 项高风险操作 | TOTP / 恢复码 |
| PLATFORM_FINANCE / POLICY_APPROVER | 是 | 同上 | fee_policy_publish, corridor_open, provider_live_switch 等 | 同上 |
| PLATFORM_SUPPORT / VIEWER | 否 | 全部 | 不强制 | 不适用 |
| Buyer / Guest | 不适用（独立 guard） | 买家会话与 CSRF 自成体系 | 不适用 | 不适用 |

**防锁死不变量**：任何被强制的角色，在未注册 MFA 时仍能到达注册端点和恢复端点；`MFA_SAFE_HANDLERS` 显式包含这些 handler。全局拦截器先于 handler 执行，但对这些 handler 跳过 enrollment 门禁。

## 二、真实因子流程验证结果（PG16，7/7 PASS）

| 场景 | 结果 | 证据 |
|---|---|---|
| 注册：secret 加密落库（AES-256-GCM），confirmed 前 disabled | PASS | `P7_C_MFA_FLOW.vitest.json` 用例1 |
| 用**真实 TOTP code** 确认，启用因子并签发 8 个一次性恢复码 | PASS | 用例2 |
| 错误形状 code 不会误启用 | PASS | 用例3 |
| step-up 接受真实 TOTP 与恢复码；恢复码**恰好一次**消费 | PASS | 用例4 |
| 无 code 的 step-up fail-closed | PASS | 用例5 |
| 解绑需活体因子，解绑后恢复码销毁（设备丢失安全） | PASS | 用例6 |
| 失败登录锁定（5 次/15 分钟）与显式解锁可用 | PASS | 用例7 |

## 三、设备丢失与恢复

- **主因子丢失**：使用确认时签发的恢复码（SHA-256 摘要持久化，明文仅显示一次）完成一次 step-up。
- **恢复码耗尽**：`mfa/unbind` 需活体因子；若 TOTP 与恢复码均丢失，需平台管理员走人工身份复核流程（本阶段未实现自动化，登记为外部依赖）。
- **防锁死**：`revokeAll`（登出全部设备）在 safe-handler 列表中，被锁用户可主动清除会话；`clearFailedLogin` 由成功登录或管理员解锁触发。

## 四、商业化 enforce 启用前检查表（全部为待办，未执行）

| # | 检查项 | 状态 |
|---|---|---|
| 1 | 生产/预生产 `MFA_ENFORCEMENT_MODE=enforce` 显式切换与回滚预案 | PENDING（未授权） |
| 2 | 平台侧 `beginPlatformMfa/confirmPlatformMfa` 端点运行态连通 | 未在本阶段验证（内部现有实现） |
| 3 | 恢复码耗尽后的人工身份复核 SOP | PENDING（外部依赖） |
| 4 | 真实 TOTP 设备/认证器 App 的用户引导文档 | PENDING |
| 5 | `AUTH_MFA_ENCRYPTION_KEY` 生产密钥托管/轮换流程 | PENDING（禁止输出密钥） |
| 6 | 高风险操作 step-up 全覆盖审计告警 | PENDING |
| 7 | 强制角色清单随组织变更的评审机制 | PENDING |

**结论**：MFA 真实因子流程内部能力 PASS；商业化 enforce 启用为 `NOT_AUTHORIZED`，仅完成启用前检查表框架。
