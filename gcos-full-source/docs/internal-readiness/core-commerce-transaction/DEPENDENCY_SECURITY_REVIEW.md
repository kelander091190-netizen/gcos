# DEPENDENCY SECURITY REVIEW — 依赖安全复核

工作包：`GCOS-CORE-COMMERCE-TRANSACTION-SYSTEM-COMPLETION`（阶段 E · E3）｜ 复核日期：2026-12-15/16 ｜ 宿主机：Windows，Node 22，pnpm workspace（`apps/api`、`apps/web`、`packages/shared`、`packages/contracts`、`apps/worker` 等）
证据：`evidence/ev_core_audit_after.json`（修复后原始 `pnpm audit --json`，317,616 B）、`evidence/ev_core_security_implementation.txt`（修复前后汇总与哈希）。

---

## 1. 修复动作（本轮真实改动）

| 项 | 内容 | 证据 |
|---|---|---|
| root `package.json` `pnpm.overrides` | `cross-spawn@7.0.6 → 7.1.2`；`minimatch@11.0.9 → 11.0.13` | `ev_core_security_implementation.txt`；`package.json` SHA-256 `ad129517…e736d` |
| `pnpm-lock.yaml` | 全量 `pnpm install` 重生成；`3.1.5` / `9.0.9` 等其它实例未动 | `pnpm-lock.yaml` SHA-256 `0c771d5f…9b8ef1`；install RC=0 |
| 范围 | 仅 override + lockfile；未升级任何 major；未改业务源码 | `ev_core_security_implementation.txt` |

---

## 2. 修复前 / 后对比（`pnpm audit --json`，根目录，705 依赖）

| 口径 | critical | high | moderate | low | info | advisories |
|---|---|---|---|---|---|---|
| 修复前（2026-12-15，与既往基线 `phase-e-audit-remediation` 一致） | 4 | 20 | 30 | 7 | 0 | 60 |
| **修复后（`ev_core_audit_after.json`）** | **3** | **18** | **30**（advisories 29） | **6** | 0 | **56**（56 条按 severity：critical 3 / high 18 / moderate 29 / low 6） |

- `cross-spawn` advisories 归零（critical −1、high −2、low −1 的变化即来自该模块两处实例及关联）。
- 汇总口径差异说明：`metadata.vulnerabilities` 的 moderate=30 与 advisories 列表 moderate=29 差 1，为 pnpm 对同一 advisory 多路径聚合方式差异，非新增漏洞。

---

## 3. 修复后残余 advisories 模块分布（由 `ev_core_audit_after.json` 逐条统计）

| 模块 | advisories | 严重度分布 | 典型链 / 说明 |
|---|---|---|---|
| `vite` | 8 | moderate 6 / high 1 / low 1 | 测试/构建工具链（`vitest → vite`），dev 为主 |
| `multer` | 9 | high 7 / moderate 1 / low 1 | 经 `@nestjs/platform-express` 传递；运行时可达的 multipart 面 → **运行时重点** |
| `js-yaml` | 5 | high 3 / moderate 2 | 工具链（`@nestjs/cli` 等） |
| `postcss` | 4 | high 2 / moderate 2 | 构建链（Next/样式） |
| `qs` | 4 | moderate 4 | `body-parser/express` 传递；运行时可达（query 解析） |
| `glob` | 3 | high 1 / moderate 2 | CLI/工具链 |
| `@vitest/mocker` | 2 | moderate 2 | 测试运行时 |
| `body-parser` | 2 | high 1 / low 1 | `express` 传递；**运行时可达** |
| `file-type` | 2 | moderate 2 | 上传/文件识别链 |
| `lodash` | 2 | high 1 / moderate 1 | 传递依赖 |
| `minimatch` | 2 | moderate 2 | override 后仍余 2 条 moderate（其余实例） |
| `picomatch` | 2 | moderate 1 / high 1 | 工具链 |
| `tinypool` | 2 | **critical 2** | `vitest` 运行时池；dev/test only |
| `tmp` | 2 | low 1 / high 1 | 工具链 |
| `vitest` | 2 | **critical 1** / moderate 1 | 测试运行器；dev/test only |
| `webpack` | 2 | low 2 | 构建链 |
| `@nestjs/core` | 1 | moderate 1 | 框架 |
| `ajv` | 1 | moderate 1 | 校验链 |
| `esbuild` | 1 | moderate 1 | 构建/测试链 |
| **合计** | **56** | critical 3 / high 18 / moderate 29 / low 6 | 约 19 个模块 |

---

## 4. 六维分类结论（E3 口径）

| 维度 | 结论 |
|---|---|
| production vs development | 3 条 critical 全部在 `vitest`/`tinypool`（测试运行器链，dev/test）；high 中 `multer`、`body-parser`、`qs`、`file-type`、`@nestjs/core` 属运行时可达面，`vite`/`postcss`/`webpack`/`js-yaml`/`glob`/`tmp`/`picomatch`/`esbuild` 属构建/工具链 |
| direct vs transitive | 56 条全部为传递依赖（path 形如 `apps__api>@nestjs/cli>…`、`…>vitest>…`）；无根 `package.json` 直接依赖命中 critical |
| 是否打入生产镜像 | `nest build` 产物 `dist/main.js` 运行期依赖 `@nestjs/*`/`express`/`pg` 等；`vitest`/`tinypool`/`@nestjs/cli` 不进运行时。`multer`/`body-parser`/`qs` 经 express 进入运行时 |
| 可达调用路径 | critical 需 CLI/测试命令触发，生产 HTTP 面不可直接触发；运行时可达面集中在 `multer`（不可信 multipart）、`body-parser`/`qs`（不可信 body/query） |
| 可利用条件 | 多数需不可信输入进入特定 sink（multipart 上传、YAML 反序列化、glob 模式、spawn 参数）；无「未认证即可 RCE」的已证实路径 |
| 可兼容修复版本 | 已修：`cross-spawn→7.1.2`、`minimatch→11.0.13`。`vitest`/`tinypool`/`vite`/`@nestjs/cli` 等需 **major 升级**（会牵动测试/构建链），本轮**未授权、未执行** |

---

## 5. 残余风险与建议（OPEN）

| 项 | 状态 | 建议 |
|---|---|---|
| `tinypool`/`vitest` critical（3） | **OPEN**（未授权 major） | 单独工作包：升级 vitest 主版本并回归 1286+ 用例；不影响生产运行时 |
| 运行时 `multer` high×7、`body-parser` high×1、`qs` moderate×4、`file-type` moderate×2 | **OPEN** | 评估上传端点的文件类型/大小/数量硬限制与 multipart 解析隔离；在可兼容范围内升级 `@nestjs/platform-express`/`express` 补丁 |
| `vite`/`postcss`/`webpack`/`js-yaml`/`glob` 等 dev 链 | **OPEN（低运营风险）** | 随工具链大版本升级统一收敛 |
| `pnpm audit` 需联网 CI 复核 | 建议 | 将 `pnpm audit --json` 纳入发布前门禁（当前仅本地留证） |
| 供应链完整性（lockfile 校验、registry 镜像） | 未变更 | 本任务未改 registry 配置 |

---

## 6. 结论

- 本轮以最小改动（2 条 `pnpm.overrides` + lockfile）消除了 `cross-spawn` 的 critical/high  advisories：**critical 4→3、high 20→18、low 7→6**，其余持平。
- 残余 critical 均在 dev/test 工具链（`vitest`/`tinypool`），需 major 升级（未授权）；运行时面的 `multer`/`body-parser`/`qs` high/moderate 仍为 OPEN，已如实披露，**不宣称依赖完全干净**。
- 判定：`DEPENDENCY_SECURITY_REVIEW = COMPLETED_WITH_OPEN_ACTIONS`（详见 §5）。
