# GCOS 测试失败与跳过登记表

口径：只登记**真实执行**结果；文件存在不等于测试通过，`it.skip` 不等于能力缺失。

---

## 一、本轮执行结果

| 套件 | 命令 | 结果 |
| --- | --- | --- |
| API 全量 | `apps/api: npx vitest run` | **140 files passed / 15 skipped**；**1044 passed / 179 skipped / 0 failed**（86.00s） |
| Web 全量 | `apps/web: npx vitest run` | **47 files passed**；**269 passed / 0 failed**（3.41s） |
| 本轮新增（离线） | `npx vitest run src/unified/` | 35 passed（`unified-persistence.test.ts` 20 + `unified-domain.test.ts` 15） |
| 本轮新增（PG16） | `UNIFIED_PG_RUNTIME=1 … unified-postgres.integration.test.ts` | **8 passed** |

**失败数：0**（本轮无红灯）。相对 Phase 24 基线：API 通过数 1009 → **1044**（+35），跳过 171 → **179**（+8，本轮新增 PG16 套件默认门控关闭）。

---

## 二、179 项 Skip 的门控分布（真实成因）

| 门控变量 | 涉及测试文件数 | 代表文件 |
| --- | --- | --- |
| `RUN_DB_TESTS=1` | 14 | `auth.service.test.ts`、`merchant.service.test.ts`、`order.service.test.ts`、`cart.postgres.integration.test.ts`、`platform.service.test.ts` |
| `RUN_S3_TESTS=1` | 4 | `file.service.test.ts`、`clamav-timeout.test.ts`、`order.service.test.ts`、`platform.service.test.ts` |
| `RUN_SCAN_TESTS=1` | 4 | 同上 |
| `GCOS_MFA_RUNTIME=1` | 1 | `mfa-real-flow.runtime.integration.test.ts` |
| `GCOS_RT_INTEGRATION=1` | 1 | `buyer-checkout.runtime.integration.test.ts` |
| 业务上不适用（非门控） | — | `cart.postgres.integration.test.ts` 内 2 项 `CART-T8/T9 NOT APPLICABLE`（冻结 0014 无对应触发器） |

结论：**绝大多数 Skip 是"环境门控未开"，不是"能力不存在"**，属当前授权范围内应恢复项。
本轮**未恢复**这些 Skip（原因见第四节），因此不得把"179 skipped"当作证明。

---

## 三、门禁失败/阻断登记

| 编号 | 项 | 状态 | 详情 |
| --- | --- | --- | --- |
| `ENV-01` | Web 默认 `.next` 构建 | **BLOCKED_ENV** | `[safe-delete][SAFE_DELETE_BULK_CONFIRM_REQUIRED] {"count":50,…,"targets":["apps\\web\\.next\\server\\app\\index.html"]}`，环境对工作区内批量删除设门禁；改用 `NEXT_DIST_DIR=.next_verify` 后**构建 PASS** |
| `ENV-02` | ESLint 直接调用 | 已绕过 | `npx eslint` 不可用；改用 `pnpm --filter @gcos/api lint` → PASS |
| `ENV-03` | 隔离 Redis 未被 API 使用 | 观察项 | 日志出现 `ECONNREFUSED 127.0.0.1:6379`（API 内 ioredis 默认端口），为既有行为，本轮未改动队列配置；不影响本轮三域验证 |
| `TST-01` | PG16 集成套件默认 skip | 门控 | 需 `UNIFIED_PG_RUNTIME=1` + `UNIFIED_PG_ADMIN_USER/PASSWORD` + `APP_DB_PASSWORD`；本轮已开启并 8/8 通过 |
| `TST-02` | 179 项环境门控 Skip | **未恢复** | 需 `RUN_DB_TESTS`/`RUN_S3_TESTS`/`RUN_SCAN_TESTS`/`GCOS_MFA_RUNTIME`/`GCOS_RT_INTEGRATION` 与真实 MinIO/ClamAV/Redis 环境 |
| `TST-03` | ClamAV 真实扫描 | BLOCKED | 无真实扫描服务；`clamav-timeout` 相关断言无法运行 |
| `TST-04` | W3 D2 浏览器矩阵 | NOT_RUN | 未启动浏览器会话（见 `GCOS_W3_D2_BROWSER_MATRIX.md`） |
| `TST-05` | 五大前端浏览器复验 | NOT_RUN | 仅类型检查 + 构建 + API 调用验证 |

---

## 四、为什么没有恢复 179 项 Skip（诚实说明）

恢复它们需要同时满足：

1. `RUN_DB_TESTS=1` 的目标库必须在 `ALLOWED_TEST_DB_NAMES` 白名单内（`gcos_test` / `gcos_mvp05_s2_test` / `gcos_mvp05_rt_test` / `gcos_phase7_mfa_pg16_rt_001`）；当前隔离运行库 `gcos_phase8_e2e_pg16_rt_001` **不在白名单**，直接开闸会 fail-closed。
2. `RUN_S3_TESTS` / `RUN_SCAN_TESTS` 需要真实 MinIO 与 ClamAV；本环境未提供。
3. 部分套件会 `TRUNCATE` 共享表（viotest 已禁用文件并行），在运行态库上开闸会破坏本轮 E2E 证据。

因此本轮选择：**新增独立的门控套件**（`UNIFIED_PG_RUNTIME`）来取得真实 PG16 证据，而不是
把既有 179 项 Skip 伪装成"已恢复"。

---

## 五、下一轮恢复计划（可执行）

1. 将 `gcos_phase8_e2e_pg16_rt_001` 作为显式条目加入 `ALLOWED_TEST_DB_NAMES`（需审批，属测试配置变更）。
2. 在专用测试库（非运行库）上以 `RUN_DB_TESTS=1` 复跑 14 个文件，逐项登记通过/失败。
3. 启动隔离 MinIO 与 ClamAV 后开 `RUN_S3_TESTS`/`RUN_SCAN_TESTS`。
4. `GCOS_MFA_RUNTIME` 与 `GCOS_RT_INTEGRATION` 在隔离库单独开闸，逐项记录。
5. 产出 `RESTORED_SKIP` 与 `STILL_BLOCKED` 两张清单，不得合并统计。
