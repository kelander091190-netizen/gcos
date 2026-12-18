# 交付 6 — 关键业务流程测试结果

## API 全量回归
```bash
pnpm --filter @gcos/api test
```
- 退出码：**0**
- Test Files：[22m [1m[32m209 passed[39m[22m[2m | [22m[33m21 skipped[39m[90m (230)[39m
- Tests：[22m [1m[32m1898 passed[39m[22m[2m | [22m[33m218 skipped[39m[90m (2116)[39m
- 原始日志：`_work_api_fulltest.log`

## Web 测试
```bash
pnpm --filter @gcos/web test
```
- 退出码：**0**
- Test Files：[22m [1m[32m21 passed[39m[22m[90m (21)[39m
- Tests：[22m [1m[32m323 passed[39m[22m[90m (323)[39m
- 原始日志：`_work_web_fulltest.log`

## FIN-005 定向验收
```bash
pnpm --filter @gcos/api exec vitest run src/financial-ledger/governance/
```
- 退出码：**0**；Test Files 4 passed；Tests 13 passed（领域 7 + service 3 + controller 2）
- typecheck EXIT 0；lint EXIT 0；nest build EXIT 0（日志 `_work_api_build.log`）

## typecheck / lint / build
- `pnpm --filter @gcos/api typecheck` EXIT 0
- `pnpm --filter @gcos/api lint` EXIT 0
- `pnpm --filter @gcos/api build` EXIT 0

## 环境与安全
- 测试环境：隔离工作区（node/pnpm），隔离 PG16 + Redis 容器运行中；桌面预览 API=200/WEB=200。
- SKIP（21 files / 218 tests）均为隔离环境依赖用例，不计 PASS，保持原语义。
- 本轮无真实 Provider/资金/生产操作。