# GCOS-PHASE4-RECONCILIATION-PLATFORM-SCOPE-ACCEPTANCE-001

任务：`GCOS-PHASE4-INTERNAL-P0-READINESS-CLOSURE-IMPLEMENTATION-001` / P0-B  
状态：**PASS（隔离 PG16 运行态）**  
证据：`docs/internal-platform-completion/phase4-runtime/P0_B_RECONCILIATION_PLATFORM_SCOPE_EVIDENCE.json`  
目标库：`gcos_phase4_p0_b_reconciliation_pg16_rt_001`  
模板库：`gcos_phase3_runtime_integration_001`  
隔离授权：`GRANT gcos_financial_platform_reader TO gcos_app`（仅隔离库）

## 1. 验证目标

关闭 Phase 3 中 Reconciliation Platform Scope 因缺少可登录财务平台测试角色而产生的验证阻断，验证：

- 平台可见性函数 fail-closed。
- Platform Scope 开案、读取与权限边界。
- Tenant Scope 与 Platform Scope 不越权。
- 缺失上下文、权限不足、格式错误均 fail-closed。
- 不修改历史账本，不授予生产角色。

## 2. 结果

证据共 14 steps，最终 `PASS`。

| 场景 | 结果 |
|---|---|
| 授权前 `gcos_financial_platform_visible()` | `f` |
| 授权前 malformed platform case | `FINANCIAL_PLATFORM_CONTEXT_REQUIRED` |
| 授权前 platform open | `FINANCIAL_PLATFORM_CONTEXT_REQUIRED` |
| 隔离 GRANT 后平台可见性 | `t` |
| Platform Scope 开案 | `VHN4RYMQ2AAMYGZ4P5B6H63XVW` |
| Platform case 行 | `PLATFORM|NULL|OPEN|300|06VCM2M60NJ6H85BCD3VD1XJX4` |
| Platform 带 tenantId | `FINANCIAL_PLATFORM_TENANT_NOT_NULL` |
| `gcos_app` 直读 `reconciliation_case` | `permission denied for table reconciliation_case` |
| Tenant Scope 无上下文 | `FINANCIAL_TENANT_MISMATCH` |
| Tenant Scope 正确开案 | `1RCAFCQ13M6NTMAJ97QRZZXPCE` |

## 3. 权限与审计边界

- 使用正式应用身份 `gcos_app` 执行开案；平台能力来自隔离库显式授予的角色，而非模拟绕过 SECURITY DEFINER。
- `gcos_app` 无 `reconciliation_case` 直读权限；读取路径仍受 DEFINER/RLS 设计约束。
- 差异开案仅调用既有 `gcos_financial_open_reconciliation`，没有 UPDATE/DELETE 历史账本。
- 未在 `postgres` 或任何生产库执行 GRANT；证据脚本仅操作 `gcos_phase4_*` 隔离库。

## 4. 需求状态影响

- FIN-003 / FIN-006 的“Platform Scope 环境阻断”缺口已关闭。
- 两项主状态仍为 B；真实 Provider 三方对账、生产平台角色配置、独立差异升级流程仍未完成。
- 不将隔离 PG16 验证表述为生产环境验证。

结论：**P0-B 隔离运行态验收 PASS；真实三方对账仍为商业阻断项**。
