# DEPENDENCY SECURITY REVIEW

## 1. 本轮实测（原始数据）

命令：`pnpm audit --json > evidence/pnpm_audit_unified.json`（工作区 `E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`）
退出码：`1`（检测到漏洞），记录于 `evidence/pnpm_audit_unified.exit`。
JSON SHA256：`4571553ae6c33997b0afde6f18025b2a4b98b1ca354ba7b0c720683e3ac088ec`。

| 指标 | 数值 |
| --- | --- |
| `metadata.dependencies` | 705 |
| `critical` | 3 |
| `high` | 18 |
| `moderate` | 31 |
| `low` | 6 |
| `info` | 0 |
| `AUDIT_EXIT` | 1 |

对比上一工作包记录（critical 3 / high 18 / moderate 30 或 29 / low 6）：本轮重算为 **moderate 31**，critical/high 未变化；**未执行任何依赖升级或修复**。

## 2. 风险说明

- 3 个 critical 与 18 个 high 主要来自 API/Web 工具链与运行时传递依赖（pnpm 工作区 monorepo 解析；具体 advisory 列表见 `evidence/pnpm_audit_unified.json` 的 `advisories` 与 `vulnerabilities` 节点）。
- 本轮工作包未修改 `package.json`/lockfile，也未运行 `pnpm update`/`overrides`：重大版本升级涉及构建链（Next.js/Vite/NestJS/Vitest）与接口兼容，需要单独依赖整改工作包与回归测试窗口，不能在未验证情况下强行升级。
- API 运行时仅使用 `gcos_app` 非 superuser/非 bypassrls 数据库角色；即便依赖被利用，数据库层 FORCE RLS + 最小授权（本包 0056/0057）限制了横向影响面。

## 3. 本轮已做的缓解

1. `order_access` 撤销 `UPDATE/DELETE`，仅保留 SELECT/INSERT（0056）。
2. 任务中心分页参数严格校验，消除 `Number()` 隐式转换/`Infinity` 类输入进入 SQL 参数的风险（`ops-task.dto.ts`）。
3. 任务中心审计与业务同事务，避免审计伪造/丢失（`ops-task.service.ts`）。

## 4. 建议（下一工作包）

- 按 severity 排序处理 3 critical / 18 high：优先 `pnpm why <pkg>` 定位直接/传递来源，采用 `pnpm.overrides` 锁定已修复版本或升级直接依赖；每步跑 `pnpm -r typecheck`、`pnpm -r test`、`pnpm -r build` 与 E2E 冒烟。
- 引入 `pnpm audit --prod` 与 CI 门禁（critical=0、high=0 才允许发布）；记录 SBOM。
- 对无法立即升级的项，评估运行时可达性并记录补偿控制（WAF/输入校验/禁用特性）。

## 5. 结论

依赖安全状态：**OPEN / FAIL（未修复）** —— 3 critical、18 high 仍存在；本轮仅完成了真实重算与留证，未虚假声明已修复。
