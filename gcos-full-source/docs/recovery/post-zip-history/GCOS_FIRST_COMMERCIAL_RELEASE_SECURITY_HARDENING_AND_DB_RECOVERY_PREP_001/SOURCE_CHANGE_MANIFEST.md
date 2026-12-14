# 源码差异清单

## 1. 范围与基线

- 任务：`GCOS-FIRST-COMMERCIAL-RELEASE-SECURITY-HARDENING-AND-DB-RECOVERY-PREP-001`
- 修改前基线：`I:/GCOS/GCOS_BACKUP_20261201_154459/project_workspace/GCOS_WORKSPACE_20261127`
- 工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
- 对比范围：`apps/api/src/**` 与 `.env.example`
- 对比结果：新增 9、修改 9、删除 0；未发现范围外源码变化。
- 完整哈希见 `SHA256SUMS.txt`；逐行 diff 见 `evidence/SOURCE_DIFF_AFTER.diff`。

## 2. 文件清单

| 文件 | 类别 | 状态 | 修改前 SHA-256（截断） | 修改后 SHA-256（截断） | 行数 |
|---|---|---|---|---|---|
| `.env.example` | 安全配置说明 | MODIFIED | 8defca9a4ff14bd5... | dfb6b83319c92672... | 63 → 68 |
| `apps/api/src/app.module.ts` | 限流模块接线 | MODIFIED | c2560d8f190e6d86... | 5e14f9d12b96802c... | 40 → 42 |
| `apps/api/src/auth/auth.controller.ts` | Cookie Secure + 注册/登录限流 | MODIFIED | b336ff4ad6728856... | ed49051f6a39e821... | 67 → 83 |
| `apps/api/src/common/api-error.ts` | 限流错误码 | MODIFIED | e6114ffaeab1ec73... | df44f711f694140a... | 91 → 92 |
| `apps/api/src/common/deployment-environment.test.ts` | 环境分类单测 | ADDED | ABSENT... | 7a647af300cd7a0b... | 0 → 101 |
| `apps/api/src/common/deployment-environment.ts` | 环境分类统一入口 | ADDED | ABSENT... | ba7d4ab9498dba4c... | 0 → 89 |
| `apps/api/src/common/rate-limit/rate-limit-rule.ts` | 限流规则与 key 构造 | ADDED | ABSENT... | feb3c892e67574f2... | 0 → 101 |
| `apps/api/src/common/rate-limit/rate-limit-store.ts` | 限流存储接口 | ADDED | ABSENT... | 24d3cc897fc8adaf... | 0 → 37 |
| `apps/api/src/common/rate-limit/rate-limit-tokens.ts` | 限流 DI token | ADDED | ABSENT... | 404863ccf0179389... | 0 → 3 |
| `apps/api/src/common/rate-limit/rate-limit.guard.ts` | 全局限流守卫 | ADDED | ABSENT... | fc43e6510d9c47e0... | 0 → 62 |
| `apps/api/src/common/rate-limit/rate-limit.module.ts` | 限流模块 | ADDED | ABSENT... | 0b4be6a35d5a22d1... | 0 → 37 |
| `apps/api/src/common/rate-limit/rate-limit.test.ts` | 限流单测 | ADDED | ABSENT... | bc4a8246ef582a8c... | 0 → 191 |
| `apps/api/src/common/rate-limit/redis-rate-limit.store.ts` | Redis Lua 原子计数 | ADDED | ABSENT... | 142ea3967bb42d7f... | 0 → 51 |
| `apps/api/src/config.ts` | Mock 支付 / 环境默认 Fail Closed | MODIFIED | 4902385d789033c5... | 8addbc4e74947c5f... | 30 → 32 |
| `apps/api/src/main.ts` | TRUST_PROXY 显式配置 | MODIFIED | a9cbedf58244db8e... | 7a700bb059746015... | 40 → 43 |
| `apps/api/src/order/order.service.ts` | Mock 支付 Fail Closed | MODIFIED | a32c74ad8650571c... | 895bf9a47c044ea6... | 706 → 699 |
| `apps/api/src/order/public-order.controller.ts` | 公开订单/支付限流 | MODIFIED | 6b3aa0a44fae4c82... | 9bb6500c7881e25e... | 76 → 94 |
| `apps/api/src/platform/platform-auth.controller.ts` | Cookie Secure + 平台登录限流 | MODIFIED | 485a1972c4ee025c... | 88d9d2ad5f497115... | 65 → 73 |

## 3. 禁止范围核对

- `cart/`、`quote/` 目录：未修改。
- `checkout`、`ledger`、`refund`、`provider` 独立源码目录：当前源码树中不存在；也未新增相关文件。
- `order/order.service.ts` 的变化仅限 Mock 支付调用门禁；未改变订单领域、金额、支付 Provider 或结算逻辑。
- `db/**` 配置源码与 DB 配置修复权威清单：本轮未修改；由独立静态核验复验。
- 未新增运行时依赖；`package.json` 与 `pnpm-lock.yaml` 未修改。

## 4. 结论

SOURCE_CHANGE_SCOPE: PASS
