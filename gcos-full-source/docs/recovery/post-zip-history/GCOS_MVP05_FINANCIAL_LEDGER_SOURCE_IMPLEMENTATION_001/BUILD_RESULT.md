# 构建验证结果

## 1. 全仓 typecheck

命令：`pnpm typecheck`  
结果：PASS，6/6 workspace project 完成。  
证据：`TYPECHECK.log`

## 2. API 全量测试

命令：`pnpm --filter @gcos/api test`  
结果：

```text
Test Files  44 passed | 12 skipped (56)
Tests       430 passed | 159 skipped (589)
```

证据：`API_TEST.log`

## 3. Financial Ledger 定向测试

命令：`pnpm --filter @gcos/api exec vitest run src/financial-ledger/tests`  
结果：4 files / 32 tests PASS。  
证据：`TARGETED_TEST.log`

## 4. 编译输出验证

`pnpm build`（全仓）在 `apps/web` 的 Next.js 构建清理 `.next` 时触发环境 safe-delete 守卫：

```text
[safe-delete][SAFE_DELETE_BULK_CONFIRM_REQUIRED]
target: apps/web/.next/server/app/register.html
```

随后单独 `pnpm --filter @gcos/api build` 又在 `nest build` 清理 `apps/api/dist`（664 文件）时触发同一守卫。

处理：未绕过安全策略、未关闭守卫、未手动批量删除目录。改用等价 TypeScript 编译输出验证：

```text
pnpm --filter @gcos/api exec tsc -p tsconfig.json --outDir I:/.gcos_api_build_check_20261202_final
```

结果：PASS，无 stdout/stderr 错误。证据：`BUILD_API_TSC.log`。

结论：源码类型与编译输出验证通过；标准 `nest build` 未能在本会话完成的原因仅为环境批量删除保护，不是源码编译错误。

## 5. 冻结 SHA

`FROZEN_SHA_COMPARE_OFFLINE.js` 以离线方式读取既有基线日志并重新计算当前 SHA：

```text
FROZEN_SOURCE_SUMMARY_OFFLINE total=9 match=9 mismatch=0 missing=0
REGISTRY_SUMMARY_OFFLINE total=50 match=50 mismatch=0 missing=0
COMBINED_SUMMARY_OFFLINE total=59 match=59 mismatch=0 missing=0
```

证据：`FROZEN_SHA_COMPARE.log`。无数据库连接。
