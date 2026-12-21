# 09 工程回归

所有测试在权威工作区 `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127` 执行（有 node_modules）；隔离 PG16 容器 `gcos-r1-3-1-pg16`（55436）、`gcos-r1-pg16`（55434）、Redis `gcos-phaseE-remediation-redis`（16381）已启动。

## 专项测试（本轮新增，真实 Module/PG16/Redis）

| 证据 | 内容 | 结果 |
|---|---|---|
| `evidence/02` | 真实生产 Module Worker 装配 | 8/8 PASS |
| `evidence/03` | 逐 Worker DB 角色/权限/跨租户 | 11/11 PASS |
| `evidence/04` | 真实 PG16 definer 幂等/失败释放 | 5/5 PASS |
| `evidence/05` | 真实 BullMQ bootstrap（live Redis） | 4/4 PASS |

## 保留能力回归（重跑，不重复开发）

| 证据 | 内容 | 结果 |
|---|---|---|
| `evidence/06` | HTTP 授权 13 项 | 13/13 PASS |
| `evidence/07` | Quota 15 + 全局 RLS 25 | 35/35 PASS（16 SKIP 属同文件其他门控用例） |
| `evidence/08` | Media Worker E2E | 16/16 PASS |
| `evidence/01` | 既有 media module + worker least privilege 基线 | 17/17 PASS |

## 完整最终回归

| 证据 | 内容 | 结果 |
|---|---|---|
| `evidence/11` | API 全量 | 2347 PASS / 0 FAIL / 273 SKIP（270 文件通过） |
| `evidence/12` | Worker 全量 | 26/26 PASS |
| `evidence/13` | Shared | 81/81 PASS |
| `evidence/14` | Contracts | 76/76 PASS |
| `evidence/15` | Web | 344/344 PASS |
| `evidence/09` | API typecheck | EXIT 0 |
| `evidence/10` | Worker typecheck | EXIT 0 |
| `evidence/16` | API lint | EXIT 0 |
| `evidence/17` | Worker lint | EXIT 0 |
| `evidence/18` | API build | EXIT 0（PASS） |
| `evidence/19` | Worker build | EXIT 0（PASS） |
| `evidence/20` | Web build（独立） | EXIT 1：本地 safe-delete guard 清理 `.next` 触发 bulk delete 阈值；按任务书纪律保留真实失败，不关闭护栏（PASS_WITH_GAPS） |

## 统计

- 本轮新增专项 PASS：28（8+11+5+4）。
- 全仓最终：API 2347 + Worker 26 + Shared 81 + Contracts 76 + Web 344 = 2874 PASS / 0 FAIL，SKIP 273（API，均未计入 PASS）。
- 相对 R1.3.3.4（2846 PASS）增加 28，正好等于本轮新增专项用例数，无重复计数。

## 环境问题记录

- Worker 全量首次因命令行 `REDIS_HOST=127.0.0.1` 污染既有 `worker.test.ts` 的 `localhost` 默认值断言（1 项失败）。去掉命令行全局 env 后（本轮测试内部自设 env）26/26 PASS。原始失败与修正后日志均保留。
- Docker daemon 在任务开始时未运行，所有隔离容器处于 Exited（daemon 重启的正常现象）；启动相关容器后测试正常。
- Web build 若受本地 safe-delete guard 阻断，保留真实失败记录，不关闭护栏、不伪造 PASS（见 `evidence/20` 与 10_KNOWN_GAPS）。
