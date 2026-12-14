# FINAL SOURCE GATE — NestJS Build 结果

## 1. 中止原因

- `apps/api/nest-cli.json` 配置：
  ```json
  { "compilerOptions": { "deleteOutDir": true } }
  ```
- `nest build` 默认会删除 `apps/api/dist` 再输出。环境 safe-delete 守卫对批量删除 `dist`（此前 664 文件）触发 `SAFE_DELETE_BULK_CONFIRM_REQUIRED`，因此标准构建中止。
- 本轮未绕过守卫、未关闭保护、未手动批量删除 `dist` 或 `.next`。

## 2. 采用的真实 NestJS 构建方式

新增两个隔离 tsconfig，仅覆盖 `outDir`，不改 `nest-cli.json`：

- `apps/api/tsconfig.final-gate.json` → `I:/.gcos_api_nest_build_final_gate_20261203`
- `apps/api/tsconfig.final-gate-2.json` → `I:/.gcos_api_nest_build_final_gate_2_20261203`

最终命令：

```bash
pnpm -C "E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127" \
  --filter @gcos/api exec nest build -p tsconfig.final-gate-2.json --tsc
```

结果：

```text
EXIT CODE: 0
NESTJS BUILD: PASS
OUTPUT: I:/.gcos_api_nest_build_final_gate_2_20261203
FILES: 632
MAIN: I:/.gcos_api_nest_build_final_gate_2_20261203/main.js
```

证据：`NEST_BUILD.log`。

## 3. 与 tsc 编译的区别

前一轮 `tsc --outDir` 只验证 TypeScript 编译；本轮执行的是 `@nestjs/cli` 的 `nest build --tsc --path`，使用真实 NestJS 构建器。因 `deleteOutDir:true` 仍存在于项目默认配置，所以通过 `-p` 指向隔离 tsconfig，使构建器写入全新目录，而不是删除/覆盖 `apps/api/dist`。

## 4. 其他验证

- 全仓 typecheck：`TYPECHECK_FINAL_GATE.log`，PASS（6/6 projects）。
- API 全量测试：`API_TEST_FINAL_GATE.log`，45 files passed / 12 skipped；442 tests passed / 159 skipped。
- 冻结 SHA：`FROZEN_SHA_COMPARE_FINAL_GATE.log`，59/59 MATCH。
