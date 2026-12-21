# Phase38 R1.3.3.7 — ChatGPT 审计整改验证报告

- 验证对象：远端分支 `chatgpt/r1-3-3-6-audit-remediation-20261221` HEAD `a670f7a6b74e47ab3363720ded9cc931cd2c3e38`
- 基线：交付分支 `delivery/internal-closure-full-source-20261219` HEAD `5d775341f37bb534d266ba185a48dee4202656ef`
- 验证日期：2026-12-21
- 验证性质：独立只读验证；审计分支的 12 个提交由 ChatGPT 侧作者提交，本次仅验证、未改动远端、未建 PR、未合并 main

## 审计分支变更内容（相对基线，5 文件）

| # | 文件 | 变更 | 对应修复 |
|---|---|---|---|
| 1 | `apps/api/src/files/file-scan.worker.ts` | M | 生产环境 Mock scanner fail-closed；`onModuleInit()` 补检 `appPool` |
| 2 | `apps/api/src/files/file-scan.worker.readiness.test.ts` | A | 新增 5 个就绪/生产策略测试 |
| 3 | `apps/api/src/unified/phase38-r1-3-6-tenant-assertion-rollback.static.test.ts` | A | 新增 2 个迁移回滚静态测试 |
| 4 | `infrastructure/db/0079_..._constant_time_fix.down.sql` | M | 从"恢复有漏洞的 XOR verifier"改为"抛异常 55000 拒绝回滚" |
| 5 | `docs/.../remediation-r1.3.3.6/14_CHATGPT_AUDIT_REMEDIATION.md` | A | 审计整改说明文档 |

## 审计报告列出的 4 项待验证 → 全部完成

| 审计报告要求 | 本次结果 | 证据 |
|---|---|---|
| API typecheck 带 exit code | **EXIT 0** | `evidence/02_typecheck.log`, `evidence/06_exit_codes.txt` |
| API lint 带 exit code | **EXIT 0** | `evidence/03_lint.log`, `evidence/06_exit_codes.txt` |
| 新增测试实际执行 | **7/7 PASS** | `evidence/01_new_tests.log` |
| 隔离 PG16 验证 0079 Up 有效、Down 拒绝且不改函数 | **PASS** | `evidence/05_pg16_migration_verify.log` |
| 整改后全量 API 回归 | **2370 PASS / 0 FAIL / 273 SKIP** | `evidence/04_api_full_test.log` |

## 3 类修复逐项验证

### 1. 0079 Down 迁移安全（SECURITY）

- 新 Down 在隔离 PG16 上执行时抛出 `SQLSTATE 55000`，消息 `0079_DOWN_REFUSED_SECURITY_REGRESSION`。
- 事务回滚后 `gcos_tenant_assert_valid()` 函数体字节级不变——确认拒绝回滚不会误伤安全 verifier。
- 静态测试断言 Down 不含 `CREATE OR REPLACE FUNCTION ...`、`v_diff := v_diff # (...)`。
- 结论：**修复有效**。旧的"回滚到 XOR 实现"漏洞已关闭。

### 2. FileScanWorker 租户池就绪（RELIABILITY）

- `onModuleInit()` 现在要求 platform pool + `appPool` + S3 三者齐全才启动定时器，避免"健康检查显示运行但永远无法完成工作"。
- 新增测试证明：缺 `appPool` 时 `runOnce()` 不触碰任何 pool/S3、返回全 0 摘要；`onModuleInit()` 不启动定时器。
- 结论：**修复有效**。

### 3. 生产环境 Mock scanner fail-closed（SECURITY）

- `createFileScanner()`：生产环境缺 `FILE_SCANNER_MODE` → 抛 `FILE_SCANNER_MODE_REQUIRED`；显式 `mock` → 抛 `MOCK_FILE_SCANNER_FORBIDDEN_IN_PRODUCTION`；非法值 → 抛 `FILE_SCANNER_MODE_INVALID`；仅 `clamav` 放行。
- 非生产环境保留 Mock 显式选择，向后兼容。
- 结论：**修复有效**。

## 签名伪造探针（隔离 PG16）

```
up_addition_accumulator: true
down_sqlstate: 55000
down_message: 0079_DOWN_REFUSED_SECURITY_REGRESSION
down_left_function_unchanged: true
forged_wrong_key_accepted: 0/200
genuine_key_accepted: 20/20
VERDICT: PASS
```

## 最终结论

**VERDICT: 可合入（READY TO MERGE）** —— 审计分支的 3 类修复内容正确、完整，报告的 4 项 NOT_RUN 已全部由本次验证补齐，无新增失败。

合入建议（需用户明确授权后执行，本次未执行）：
1. 审计分支 `a670f7a6` 直接基于交付 HEAD `5d775341`，12 个提交为 fast-forward 关系，可安全合入 `delivery/internal-closure-full-source-20261219`。
2. 合入后重跑一次全量 API 回归并更新 manifest。
3. 仍不改动 `main`、不建 PR、不部署、不执行生产迁移。

## 合入执行记录（用户授权后）

- 用户明确授权"合入并推送"后，于 2026-12-21 执行 fast-forward：交付分支 `delivery/internal-closure-full-source-20261219` 从 `5d775341` → `a670f7a6`（12 提交，FF 关系经 `merge-base --is-ancestor` 确认）。
- 合入后 4 个源码/测试/迁移文件与已验证工作区逐字节一致。
- 合入后再次全量 API 回归：**2370 PASS / 0 FAIL / 273 SKIP**（`evidence/07_postmerge_full_test.log`）。
- Manifest 收口：
  - 新增 `08_SOURCE_CHANGE_MANIFEST.csv`（13 条：4 审计代码/迁移/测试 + 1 审计文档 + 1 验证报告 + 7 证据），对 HEAD blob 13/13 一致；sidecar 见同目录 `08_SOURCE_CHANGE_MANIFEST.csv.sha256`。
  - R1.3.3.6 的 `12_SOURCE_CHANGE_MANIFEST.csv` 中 2 个被审计修改的文件（file-scan.worker.ts、0079 down.sql）哈希已更新到新 blob；sidecar 见同目录 `12_SOURCE_CHANGE_MANIFEST.csv.sha256`。

## 边界声明

- 合入目标为交付分支 `delivery/internal-closure-full-source-20261219`；**未改动 main、未建 PR、未部署、未执行生产迁移**。
- 审计提交作者为 ChatGPT 侧，本次仅做验证与 fast-forward 合入。
- `PRODUCTION_READINESS` / `DEPLOYMENT_READINESS` 仍为 NOT_READY。
