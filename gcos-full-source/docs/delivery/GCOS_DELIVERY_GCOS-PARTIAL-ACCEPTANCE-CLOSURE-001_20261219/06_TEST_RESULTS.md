# 交付 6 — 验收测试实际命令、退出码与结果

## 6.1 API 全量测试（验收运行证据主体）
```bash
cd <AUTHORITY_WORKSPACE>
pnpm --filter @gcos/api test
```
- 退出码：**0**
```text
Test Files  206 passed | 21 skipped (227)
      Tests  1886 passed | 218 skipped (2104)
   Duration  165.39s
```
- 原始日志：`_work_api_fulltest.log`
- 说明：21 skipped 文件 / 218 skipped 用例均为隔离环境依赖用例（PG16 集成、真实 Provider、runtime 集成等），**不计 PASS**；SKIP/NOT_RUN/BLOCKED 保持原语义。

## 6.2 Web 端测试
```bash
cd <AUTHORITY_WORKSPACE>
pnpm --filter @gcos/web test
```
- 退出码：**0**
```text
 Test Files  21 passed (21)
      Tests  323 passed (323)
   Duration  2.36s
```
- 原始日志：`_work_web_fulltest.log`

## 6.3 测试复用与逐项映射
- 64 项的 `现有测试` 字段逐条与全量日志的文件级 PASS/SKIP 状态匹配，结果见 `01_PARTIAL64_ACCEPTANCE_MATRIX.csv` 的 `验收证据` 列。
- 对 `现有测试=NONE` 的项（SUB/SUSAGE/ADM/SEC/OPS/AN 部分），复用 `unified-domain.test.ts`、`fee-simulation.controller.ts` 等领域的真实测试与源码接线核验，不新写重复测试。
- 对 OPS-003：源码核验发现 Controller + InMemory/PG 双 Repository 已完整接线（`unified.module.ts:74-83`），矩阵原 `API/PG 未接线` 描述过时，据此按 EVIDENCE_REQUIRED 补证后转 DONE。