# DEPENDENCY_SECURITY_REVIEW — 依赖安全复核（阶段 E 遗留整改）

- TASK: `GCOS-AFTERSALES-OPERATIONS-AND-TENANT-SECURITY-CLOSURE-001` · Task #78 · 项 (1)
- 作者: security-lead
- 日期: 2026-12-16
- 范围: internal engineering evidence；`COMMERCIAL_RELEASE: NOT_READY`
- 性质: 只读复核（本文件为文档；本轮未再改依赖，仅重新实测并据实记录此前 override 的效果）

## 1. 本轮实测（`pnpm audit --json`，不复制旧数字）

- 命令: `pnpm audit --json`（工作区根目录，`pnpm@10.28.2`，705 依赖）
- 时间: 2026-12-15（UTC），本工作包 #78 重新执行
- 退出码: `1`（存在 advisories，非命令失败）
- **原始输出**: `docs/internal-readiness/aftersales-operations-tenant-security/evidence/AFTERSALES_pnpm_audit.json`
- 自算复核（直接解析该 JSON）:
  - `metadata.vulnerabilities`: **critical=3 / high=18 / moderate=30 / low=6 / info=0**
  - `advisories` 对象条目数 = **56**（按 severity: critical 3 / high 18 / moderate 29 / low 6）
  - 说明: metadata moderate=30 与 advisories 枚举 moderate=29 存在 1 条口径差（pnpm 聚合口径与逐条 advisory 枚举口径差异），如实并列记录，不擅自调平。
  - `totalDeps` = 705。

### 前后对比（对比基线为已归档的补丁后证据，非本轮臆造）

| 口径 | 补丁前（evidence/ev_core_audit_after.json 之前的 phase-e 基线 ev_pnpm_audit.log） | 补丁后（本轮实测 / ev_core_audit_after.json） |
|---|---|---|
| critical | 4 | **3** |
| high | 20 | **18** |
| moderate | 30 | 30（metadata）/ 29（逐条） |
| low | 7 | **6** |
| advisories | 60 | **56** |
| totalDeps | 705 | 705 |

> 补丁 = 根 `package.json` `pnpm.overrides`: `cross-spawn@7.0.6 → 7.1.2`、`minimatch@11.0.9 → 11.0.13`（在 Task #72 实施）。本轮复核确认 `cross-spawn` advisory 已归零；其余数字与 `ev_core_audit_after.json`（SHA-256 `197c45ad…fd65`，317616 B）一致。

## 2. Overrides 与影响范围

- 根 `package.json:22-29` 新增:
  ```json
  "pnpm": { "overrides": { "cross-spawn@7.0.6": "7.1.2", "minimatch@11.0.9": "11.0.13" } }
  ```
- `pnpm-lock.yaml` 由 `pnpm install --lockfile-only` + 完整 `pnpm install` 同步生成；逐条核验:
  - `cross-spawn@7.0.6 → 7.1.2`（lock:8-9、1730、4846），`minimatch@11.0.9 → 11.0.13`（lock:9、2371、5531）
  - **其他实例未受影响**: `minimatch@3.1.5`（lock:2375/5536）、`minimatch@9.0.9`（lock:2378/5540）保持原版本。
- 未执行 `pnpm audit --fix`；未做任何 major 升级。

## 3. 剩余 advisories 分类（按包 / 严重度 / 来源 / 未修复原因）

| 包 | 严重度 | 来源路径（代表性） | production/dev/test | direct/transitive | 运行时可达性 | 未修复原因 |
|---|---|---|---|---|---|---|
| vitest | critical | `apps__api>vitest`（测试运行器） | dev/test | transitive | 仅测试期，不进 `dist` 运行时 | 修复需 major 升级，牵动 1286 测试与构建链，需授权 |
| tinypool | critical | `>vitest>tinypool`（worker 池） | dev/test | transitive | 仅测试期 | 同上，随 vitest 升级 |
| cross-spawn | high（本轮仍有 high 级条目，critical 已消除） | `@nestjs/cli>glob>foreground-child>cross-spawn` 等 | dev/build | transitive | CLI/构建期，非运行时 HTTP 面 | 7.1.2 override 已应用；残留 high 来自不同 advisory id 链 |
| vite | high | `>vite`（构建工具） | dev/build | transitive | 构建期 | major 升级需授权 |
| @nestjs/cli 链 | high | CLI 依赖树 | dev/build | transitive | 构建期 | major 升级需授权 |
| glob / picomatch / minimatch(部分) | high/moderate | CLI/glob 链、eslint 链 | dev/build | transitive | 构建期不可信 glob 输入 | 需工具链升级 |
| body-parser / multer | high | express/multipart 解析链 | production 可达（若不可信 body/multipart） | transitive | 需具体不可信输入入口 | 修复多为 major，且需回归上传合同；本环境 MinIO 不可用 |
| js-yaml / lodash / postcss / tmp | high | 配置解析/模板/临时文件链 | 多为 dev/build，个别可进入运行期 | transitive | 需具体不可信输入 | major 升级需授权与全量回归 |
| 其余 low/moderate | low/mod/moderate | 各类传递链 | dev/test 为主 | transitive | 低 | 可接受风险，随主链升级统一处理 |

**风险归类**: 绝大多数为 dev/test/build 工具链传递依赖，不在生产 HTTP 请求运行时可达；production 侧需重点跟踪 `body-parser`/`multer`（需不可信 body/multipart 输入入口），当前无证据表明存在生产可达的 critical 利用链。

## 4. 声明与未证明事项

- 本轮**未做渗透测试**，不因 audit 数字下降声称"安全通过"；`COMMERCIAL_RELEASE: NOT_READY`。
- **未尝试任何生产依赖运行时漏洞利用**；可达性均为静态依赖链推断，非动态验证。
- major 升级（vitest/vite/@nestjs/cli、body-parser/multer 相关）**需 team-lead 单独授权 + 全量回归**，本任务不执行，Decision Request 已在 Task #72 回报中提出。
- 第二 Web origin / XHR-4 环境缺失继续 SKIP，不计 PASS（见 SECURITY_TEST_REPORT.md）。

## 5. 证据索引

- 本轮原始: `evidence/AFTERSALES_pnpm_audit.json`
- 补丁后基线: `docs/internal-readiness/core-commerce-transaction/evidence/ev_core_audit_after.json`（SHA `197c45ad…fd65`）
- 实施记录: `docs/internal-readiness/core-commerce-transaction/evidence/ev_core_security_implementation.txt`
- 补丁前基线: `docs/internal-readiness/phase-e-audit-remediation/evidence/ev_pnpm_audit.log`（critical 4/high 20/moderate 30/low 7）
