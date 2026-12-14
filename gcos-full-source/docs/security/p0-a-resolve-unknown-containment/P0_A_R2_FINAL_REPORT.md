# P0-A-R2 最终报告

- 任务编号：`GCOS-POST-E-P0-A-R2-RUNTIME-SECURITY-VERIFICATION-001`
- 关联任务：P0-A 源码安全隔离、P0-A 独立安全验收、P0-A-R1 编译产物安全对齐

## 1. 最终结论

```text
FINAL_STATUS: BLOCKED
RUNTIME_ENTRYPOINT_VERIFICATION: BLOCKED
NESTJS_DI_RUNTIME_VERIFICATION: BLOCKED
COMPILED_NEGATIVE_TESTS: PASS
PG16_RUNTIME_VERIFICATION: NOT_EXECUTED
REAL_PROVIDER_AUTHORITY_VERIFICATION: NOT_EXECUTED
P0_A_R2_UNQUALIFIED_PASS: NO
L01_REOPEN: NO
P0_04_CLOSURE: NO
P0_01_P0_02_P0_03_CLOSURE: NO
F_G_H_AUTHORIZED: NO
COMMERCIAL RELEASE STATUS: NOT READY
```

本任务**未通过**完整运行态验收。尽管静态入口、编译产物和隔离编译 harness 负向检查通过，实际 `node dist/main.js` 启动因 NestJS DI 解析失败而未进入应用可用状态，无法取得任务要求的“NestJS 默认依赖注入行为实际运行态证据”。

## 2. 已完成事实

1. 当前 `apps/api/dist` 共 `1004` 个文件，已生成全量 SHA-256 清单 `P0_A_R2_DIST_FILE_SHA256.txt`。
2. R1 关键产物哈希与当前 dist 实际文件一致。
3. 发现 R1 哈希清单中 `refund-unknown-evidence.js` 有一处文档转录多余字符；当前 dist 实际哈希与 R1 构建时输出一致，未修改 R1 清单。
4. 正式启动脚本仍为 `node dist/main.js`；未发现历史 `dist_pre_final_20261204` / `dist_pre_p0a_r1_20261205` 被任何启动脚本引用。
5. 启动前未发现 GCOS API 进程或占用端口。
6. 使用隔离端口 `43901`、`development` DB profile、dummy 凭据、网络客户端 stub 真实执行了 `node dist/main.js`。
7. 完整应用启动失败：`PaymentInternalController` 第一依赖被解析为 `Function`，NestJS 无法解析。
8. 失败后端口未占用、无残留 API 进程；未连接 DB/Redis/Provider，未执行 Migration/SQL，未触碰资金。
9. 补充执行当前官方 dist 的编译 harness 负向检查，5/5 PASS：Binding 缺失、权威证据缺失、任意 64-hex digest、调用方 SUCCEEDED、重复恢复均拒绝，且无 posting / revocation / `GCOS_CASH_CLEARING` 写入。

## 3. 阻断项

```text
BLOCKER_ID: P0_A_R2_BLOCKER_01
TITLE: PaymentInternalController DI token mismatch blocks full API bootstrap
STATUS: OPEN
AUTHORIZED_TO_FIX: NO
```

根因：

- 源码：`apps/api/src/payment-intake/payment-internal.controller.ts`
- 编译产物：`apps/api/dist/payment-intake/payment-internal.controller.js`
- `PaymentIntakeService` 使用 `import type`，编译后 DI metadata 为 `Function`。
- NestJS 期望 `PaymentIntakeModule` 上下文提供 `Function` token，但该模块注册的是 `PaymentIntakeService` provider。

实际错误：

```text
Nest can't resolve dependencies of the PaymentInternalController (?, PAYMENT_RECOVERY_WORKER)
```

该问题不是 P0-A 引入，不是隔离 stub 造成，不在本任务修复授权内。建议另开源码修复授权，并在修复后重新执行完整备份、官方构建与 R2 运行态验收。

## 4. 证据索引

| 证据 | SHA-256 |
|---|---|
| `evidence/P0_A_R2_DIST_FILE_SHA256.txt` | `c123f7ea5e71306c90599b6bddfa48e2af356eab758ef9168a3b803dac9cf418` |
| `evidence/P0_A_R2_ISOLATED_BOOTSTRAP_PROBE.js` | `000f5aa7c1ba179b5e4d012e0de6f278f910f58e0c2e5a7755718c4309ee17ab` |
| `evidence/P0_A_R2_COMPILED_NEGATIVE_CHECK.js` | `1b85ade039ac707342052d04b8f986a6491b146897547d513859e5daef5fb2e7` |
| `evidence/P0_A_R2_COMPILED_NEGATIVE_RESULT.json` | `cfd603f4f9d4fa81072c36f7ea434a5153a6cc1d5a04faa84bfe6af8878f3fc5` |
| `evidence/P0_A_R2_BOOTSTRAP_FAILURE.txt` | `712a2c1d2de1081e052b24a0874cd444b36061ef5f76f64394cc9a9749e4e432` |

## 5. 交付物

1. `P0_A_R2_RUNTIME_ENTRYPOINT_VERIFICATION.md`
2. `P0_A_R2_NESTJS_DI_INJECTION_VERIFICATION.md`
3. `P0_A_R2_RUNTIME_SECURITY_NEGATIVE_TESTS.md`
4. `P0_A_R2_ISOLATION_AND_DEPENDENCY_BOUNDARY.md`
5. `P0_A_R2_FINAL_REPORT.md`

## 6. 严格边界声明

本任务未修改源码或测试，未重新构建或覆盖 dist，未执行 Migration/SQL，未修改数据库结构/RLS/角色/GRANT/DEFINER，未连接真实 Provider，未触碰真实资金，未修改生产配置或部署，未删除历史 dist 或备份，未启动 P0-B/C/D，未授权 F/G/H。

普通文档与证据按 POLICY-004 增量同步 CURRENT；未创建新的正式完整备份。

## 7. 最终语义

本任务的 `BLOCKED` 表示：当前官方构建产物无法在隔离环境完整启动，R2 所需 NestJS 运行态 DI 证据无法取得。编译 harness 负向检查 PASS 仅证明当前编译后的退款领域逻辑在 fail-closed 默认证据适配器下拒绝未验证 UNKNOWN 恢复，不证明完整 API 运行态、PG16 跨进程并发、事务故障注入或 Provider 权威证据链完成。
