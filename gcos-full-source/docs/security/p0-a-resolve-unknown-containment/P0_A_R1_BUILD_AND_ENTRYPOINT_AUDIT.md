# P0-A-R1 构建与启动入口审计

- 任务编号：`GCOS-POST-E-P0-A-R1-DIST-ARTIFACT-SAFETY-ALIGNMENT-001`

## 1. 审计结论

```text
BUILD_ENTRYPOINT_STATUS: PASS
OFFICIAL_BUILD: PASS
ENTRYPOINT_USES_CURRENT_DIST: YES
HISTORICAL_DIST_REFERENCED_BY_START_SCRIPTS: NO
RUNTIME_API_PROCESS_FOUND: NO
```

官方启动入口仍为 `node dist/main.js`。该入口现在加载官方 `nest build` 生成的 `apps/api/dist`，其中包含 P0-A 新增 fail-closed 证据适配器与 order-binding 适配器，且不包含旧 `GCOS_CASH_CLEARING` UNKNOWN 恢复分支。

## 2. 构建配置核验

### 2.1 `apps/api/package.json`

关键脚本：

```json
{
  "dev": "nest start --watch",
  "start": "node dist/main.js",
  "build": "nest build",
  "typecheck": "tsc --noEmit -p tsconfig.json",
  "lint": "eslint \"src/**/*.ts\"",
  "test": "vitest run"
}
```

SHA-256：`62ea5570064a2c70fefffa09b83fdffc40db65ad67b63b96850a29296a075b1e`

### 2.2 `apps/api/tsconfig.json`

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "outDir": "dist",
    "rootDir": "src",
    "emitDecoratorMetadata": true,
    "experimentalDecorators": true,
    "module": "commonjs",
    "target": "ES2022"
  },
  "include": ["src/**/*.ts"]
}
```

SHA-256：`3aa10f1155db663a50e0350b3eaa197726054aa2ef96aad34d1aad758f567a85`

### 2.3 `apps/api/nest-cli.json`

```json
{
  "sourceRoot": "src",
  "compilerOptions": {
    "deleteOutDir": true
  }
}
```

SHA-256：`bcb15e3049ff5d131762d2bfe3a6f917c3c64c83ac772467a4073975cd423b5b`

工作区未发现 `apps/api/tsconfig.build.json`，因此 `nest build` 使用 `tsconfig.json` 配置并包含 `src/**/*.ts` 下的测试辅助文件。

## 3. 官方构建

执行：

```bash
pnpm -C "E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127" --filter @gcos/api build
```

结果：

```text
> @gcos/api@0.1.0 build E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\apps\api
> nest build
Exit Code: 0
```

构建后 `apps/api/dist` 文件数：`1004`。

## 4. 启动入口检查

### 4.1 API

```text
apps/api/package.json: "start": "node dist/main.js"
```

### 4.2 其他应用

```text
apps/worker/package.json: "start": "node dist/main.js"
apps/web/package.json:    "start": "next start -p ${WEB_PORT:-3000}"
```

`apps/worker` 的启动入口属于 worker 包，不是本任务的 API 启动入口。

### 4.3 历史 dist 引用

在 `apps/*/package.json` 中检索：

```text
dist_pre_p0a_r1_20261205
dist_pre_final_20261204
```

结果：无匹配。

因此：

- 新归档的 `dist_pre_p0a_r1_20261205` 不作为启动入口；
- 历史 `dist_pre_final_20261204` 不作为启动入口；
- 不存在启动脚本绕过当前安全 `apps/api/dist` 的情况。

### 4.4 运行进程

检查 `Win32_Process` 中所有 `node.exe` 命令行，未发现：

```text
apps/api/dist/main.js
```

发现的 Node 进程属于 WorkBuddy、Adobe Creative Cloud、MCP、Doubao / 剪映等，与本任务无关。对齐操作未中断正在运行的 GCOS API 服务。

## 5. 模块加载图

使用 `P0_A_R1_ENTRYPOINT_MODULE_GRAPH_CHECK.js` 从 `apps/api/dist/main.js` 静态递归解析本地 `require(...)` 图。

脚本 SHA-256：

```text
c9aa4fa7a4dc78b227cf215fed711461f66b9666ef3e8e5d6ac662f108394e19
```

### 5.1 对齐前

```json
{
  "entry": "apps/api/dist/main.js",
  "entry_exists": true,
  "dist_module_count": 155,
  "loads_refund_service": true,
  "loads_fail_closed_adapter": false,
  "loads_order_binding_adapter": false
}
```

结论：对齐前 `node dist/main.js` 会加载旧 `refund.service.js`，且不会加载 P0-A 新增安全适配器。

### 5.2 官方构建后

```json
{
  "status": "PASS",
  "entry": "dist/main.js",
  "entry_exists": true,
  "dist_module_count": 157,
  "loads_refund_service": true,
  "loads_fail_closed_adapter": true,
  "loads_order_binding_adapter": true,
  "reachable_old_gcc_recovery_branch_files": []
}
```

结论：官方构建后，启动入口加载安全 `refund.service.js` 及两个 P0-A 适配器；从入口可达模块中未发现旧 `GCOS_CASH_CLEARING` UNKNOWN 恢复分支。

## 6. 旧产物与历史产物

| 目录 | 说明 | `refund.service.js` SHA-256 | 启动入口引用 |
|---|---|---|---|
| `apps/api/dist` | 当前安全构建产物 | `4e85bbdfdf3c51103507ff74eed19e1527779b70ef81247798de1a65ca85ce11` | 是 |
| `apps/api/dist_pre_p0a_r1_20261205` | 本任务非破坏性归档的旧 dist | `e4d3d7f36af175ac25beb41776541b3c69f0e22847d3cda5e027806d8ff4d134` | 否 |
| `apps/api/dist_pre_final_20261204` | 历史构建产物，保留 | `e4d3d7f36af175ac25beb41776541b3c69f0e22847d3cda5e027806d8ff4d134` | 否 |

未删除任何历史产物。

## 7. 边界声明

- 本检查是构建配置、启动脚本和静态模块加载图审计。
- 未启动 Nest 应用，未连接 DB / Redis / Provider，未进行真实资金操作。
- 不把静态检查表述为真实 API 运行态 PASS。
