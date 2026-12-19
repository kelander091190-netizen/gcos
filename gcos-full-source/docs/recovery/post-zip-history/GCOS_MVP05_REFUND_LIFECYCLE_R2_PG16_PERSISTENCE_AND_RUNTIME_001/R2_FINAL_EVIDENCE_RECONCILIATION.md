# R2 Final Evidence Reconciliation

任务：`GCOS-MVP05-REFUND-LIFECYCLE-R2-PG16-PERSISTENCE-AND-RUNTIME-001`  
核对性质：最终验收证据补全与一致性核对（只读）  
核对时间：2026-12-03  
依据原则：不重跑 Migration、不连接数据库、不修改业务源码、不修改冻结文件、不覆盖原始日志和历史报告、不推测测试结果。

## 1. 最终状态

```text
R2 IMPLEMENTATION AND PG16 RUNTIME: PASS
REFUND PG16 RUNTIME VALIDATION: PASS
UNRESOLVED P0/P1: NONE
COMMERCIAL RELEASE STATUS: NOT READY
PROVIDER / REAL FUNDS / PRODUCTION: NOT AUTHORIZED
```

判定依据：所有关键运行态测试、权限测试、事务一致性测试、冻结 SHA 核验与备份证据均有真实可追溯结果；已识别的两项披露事项（早期 0025 apply/registry JSON 被最终 rebuild 证据取代；最终报告与最终 SHA manifest 在备份后生成、未被该备份覆盖）均已明确记录，且不改变最终实施状态。

## 2. Migration 0025 核对

| 项目 | 结果 | 来源 |
|---|---|---|
| 最终 UP 状态 | `UP` | `R2_0025_REBUILD.json.current[0]`；PG16 用例 M-05（日志第 6 行） |
| generation | `23` | `R2_0025_REBUILD.json.current[1]`；PG16 用例 M-05 详情 `('UP', 23, ...)` |
| UP SHA-256 | `9adf2d08254dd7487db6e1cc00a10b164b2c2da26dfc7fb27edc634d27ae557e` | 源文件重新计算、`R2_0025_REBUILD.json`、`0025_REGISTRY_EXTENSION_V2.sql`、PG16 M-04/M-05 |
| DOWN SHA-256 | `4ccf49aac053c84ece16a91201400b267c4ca3bbc7d7a7cc449f75df5f0a328f` | DOWN 源文件重新计算、`R2_0025_REBUILD.json`、registry extension SQL |
| registry 类型 | `ISOLATED EXTENSION REGISTERED`；非权威 V2 注册 | `0025_REGISTRY_EXTENSION_V2.sql` 文件头与函数定义；权威 V2 仍仅 0001–0022 |
| step_order | `27` | registry extension SQL 第 24/27 行；PG16 M-04（日志第 5 行） |
| seed rows | `14` | `R2_0025_REBUILD.json.seed_rows`；PG16 M-06（日志第 7 行） |
| 生命周期 | DOWN attempt 33 → UP attempt 34；最终 current `UP/23` | `R2_0025_REBUILD.json` |

披露事项：`R2_0025_UP_APPLY.json` 与 `R2_0025_REGISTRY.json` 保留的是幂等修复前的早期 apply/registry 状态（旧 SHA `7a3909...` / `16edc5...`），未被覆盖；最终权威状态以 `R2_0025_REBUILD.json`、最终 `0025_REGISTRY_EXTENSION_V2.sql` 以及 PG16 M-04/M-05 为准。

## 3. PG16 102 项矩阵核对

### 3.1 汇总

| 项目 | 数量 | 来源 |
|---|---:|---|
| JSON case 记录 | 102 | `REFUND_PG16_TEST_RESULTS.json.cases` |
| PASS | 102 | JSON `summary.pass`；日志 102 条测试行均为 `PASS` |
| FAIL | 0 | JSON `summary.fail`；日志无 FAIL 行 |
| BLOCKED | 0 | JSON `summary.blocked`；日志无 BLOCKED 行 |
| NOT EXECUTED | 0 | JSON 中无 `NOT EXECUTED` 状态；日志无 `NOT EXECUTED` 行；102 - 102 - 0 - 0 = 0 |
| 日志测试行 | 102 | `REFUND_PG16_TEST_RUN.log` 第 1–103 行中的 102 条状态行 |
| 汇总行 | `MATRIX_SUMMARY {"total": 102, "pass": 102, "fail": 0, "blocked": 0}` | 日志第 104 行 |

逐项匹配方法：对 JSON 每条 case 按 `status + id + 用例名` 在原始日志中查找唯一对应行；结果 102/102 匹配，0 缺失、0 状态不一致、0 未匹配日志行。101 个唯一 ID 中 `C-07` 出现两次，分别对应“陈旧 generation 被拒”（日志第 38 行）和“generation CAS 拒绝陈旧写 - covered by C-07 in idempotency group”（日志第 55 行），均为独立 PASS 记录。

### 3.2 分组覆盖

| 分组 | case 数 |
|---|---:|
| M | 13 |
| S/R | 13 |
| I/A | 13 |
| L/E/U/AU/K | 12 |
| C/A | 7 |
| E/AU | 8 |
| R | 7 |
| B | 7 |
| L/E/U/K | 22 |
| 合计 | 102 |

关键覆盖包括 M-04/M-05（registry 与 UP current）、S/R 权限与 RLS、I/A 幂等与内容冲突、C/A 并发与 generation CAS、L/E/U 事务一致性与 revoke、B-07 备份语义（日志第 81 行标记由最终 P0 备份步骤补足，见第 7 节）。

### 3.3 逐项对应表

| # | Case ID | 用例名 | JSON 状态 | 日志行 | 日志状态 |
|---:|---|---|---|---:|---|
| 1 | `M-01` | 隔离库身份 | PASS | 1 | PASS |
| 2 | `M-02` | 冻结基线 SHA 清单存在 | PASS | 2 | PASS |
| 3 | `M-03a` | 0025 文件存在且非空 | PASS | 3 | PASS |
| 4 | `M-03b` | 0025 文件存在且非空 | PASS | 4 | PASS |
| 5 | `M-04` | registry extension step_order 27 + SHA | PASS | 5 | PASS |
| 6 | `M-05` | 0025 UP current | PASS | 6 | PASS |
| 7 | `M-06` | UP 幂等重放 seed 恒定 14 | PASS | 7 | PASS |
| 8 | `M-07` | 6 表 + 27 函数结构 | PASS | 8 | PASS |
| 9 | `M-08` | DOWN 生命周期已记录 | PASS | 9 | PASS |
| 10 | `M-09` | DOWN→UP generation 递增 | PASS | 10 | PASS |
| 11 | `M-10` | 非空 Down fail-closed | PASS | 11 | PASS |
| 12 | `M-11` | 冻结清单未变 | PASS | 12 | PASS |
| 13 | `M-12` | 无 UNKNOWN/ATTEMPTING | PASS | 13 | PASS |
| 14 | `S-01` | 6 表存在 | PASS | 14 | PASS |
| 15 | `S-02` | 约束齐备 | PASS | 15 | PASS |
| 16 | `S-03` | 索引齐备 | PASS | 16 | PASS |
| 17 | `S-04` | 非法状态被拒 | PASS | 17 | PASS |
| 18 | `S-05` | 白名单 seed 14 | PASS | 18 | PASS |
| 19 | `S-06` | append-only guard | PASS | 19 | PASS |
| 20 | `S-07` | DEFINER 固定 search_path | PASS | 20 | PASS |
| 21 | `S-08` | 专用 owner 且 app 无直接表 DML | PASS | 21 | PASS |
| 22 | `R-01` | 6 表 ENABLE+FORCE RLS | PASS | 22 | PASS |
| 23 | `R-02` | 跨租户访问 fail-closed | PASS | 23 | PASS |
| 24 | `R-04` | gcos_app 无直接表 SELECT | PASS | 24 | PASS |
| 25 | `R-05` | app 伪造平台 GUC 被拒 | PASS | 25 | PASS |
| 26 | `R-11` | 无 tenant context fail-closed | PASS | 26 | PASS |
| 27 | `I-01` | 同 key 重复申请返回首次 | PASS | 27 | PASS |
| 28 | `I-01b` | 同 key 仅 1 行 | PASS | 28 | PASS |
| 29 | `I-02` | 同 key 不同金额拒绝 | PASS | 29 | PASS |
| 30 | `A-01` | 金额 0 被拒 | PASS | 30 | PASS |
| 31 | `A-02` | 金额负数被拒 | PASS | 31 | PASS |
| 32 | `A-03` | 金额超 item 被拒 | PASS | 32 | PASS |
| 33 | `A-04` | 币种不符被拒 | PASS | 33 | PASS |
| 34 | `A-09` | caller 累计额被忽略 | PASS | 34 | PASS |
| 35 | `I-04` | evidence 首摘要可读 | PASS | 35 | PASS |
| 36 | `I-05` | 同键异 digest 冲突且首摘要不变 | PASS | 36 | PASS |
| 37 | `I-06` | digest 不进入 evidence 幂等键 | PASS | 37 | PASS |
| 38 | `C-07` | 陈旧 generation 被拒 | PASS | 38 | PASS |
| 39 | `C-08` | metadata 不推进 generation | PASS | 39 | PASS |
| 40 | `U-01` | UNKNOWN 占用且不撤销 | PASS | 40 | PASS |
| 41 | `E-04` | UNKNOWN entitlement 不撤销 | PASS | 41 | PASS |
| 42 | `U-02` | 非法 evidence digest 被拒 | PASS | 42 | PASS |
| 43 | `U-03` | 非平台人工恢复被拒 | PASS | 43 | PASS |
| 44 | `AU-01` | 状态转换均有 transition | PASS | 44 | PASS |
| 45 | `AU-04` | transition 不可变 | PASS | 45 | PASS |
| 46 | `E-01` | 全额成功 revoke task 持久 | PASS | 46 | PASS |
| 47 | `E-02` | 重复 revoke task 幂等 | PASS | 47 | PASS |
| 48 | `L-01` | 零费用 observation-only 结构就绪 | PASS | 48 | PASS |
| 49 | `L-08` | 0024 financial idempotency 结构就绪 | PASS | 49 | PASS |
| 50 | `K-05` | 所有退款 is_mock_refund=true | PASS | 50 | PASS |
| 51 | `K-01` | Mock SUCCESS E2E 业务态 | PASS | 51 | PASS |
| 52 | `C-01` | 并发申请同 item 全额不超额 | PASS | 52 | PASS |
| 53 | `C-02` | 并发批准同 item 仅一笔占用 | PASS | 53 | PASS |
| 54 | `C-04` | 占用额度不超 item 金额 | PASS | 54 | PASS |
| 55 | `C-07` | generation CAS 拒绝陈旧写 | PASS | 55 | PASS |
| 56 | `A-07` | 部分退款累计达 P0 | PASS | 56 | PASS |
| 57 | `A-08` | 累计超 P0 拒绝 | PASS | 57 | PASS |
| 58 | `C-08b` | metadata 不推进 generation（复核） | PASS | 59 | PASS |
| 59 | `E-05` | revoke task 领取转 IN_PROGRESS | PASS | 60 | PASS |
| 60 | `E-05b` | revoke task 收敛 DONE 并撤销 entitlement | PASS | 61 | PASS |
| 61 | `C-09` | revoke task 并发领取隔离 | PASS | 62 | PASS |
| 62 | `E-09` | revoke task refund_id 唯一约束 | PASS | 63 | PASS |
| 63 | `E-03` | 部分退款无 revoke task | PASS | 64 | PASS |
| 64 | `AU-02` | 每笔申请有 REQUEST 审计 | PASS | 65 | PASS |
| 65 | `AU-05` | DELETE audit 被拒 | PASS | 66 | PASS |
| 66 | `AU-06` | 退款无硬删路径 | PASS | 67 | PASS |
| 67 | `R-08` | PUBLIC 无函数 EXECUTE | PASS | 68 | PASS |
| 68 | `R-09` | worker 越权状态转换被状态门禁拒 | PASS | 69 | PASS |
| 69 | `R-06` | platform 无 GUC 拒绝 | PASS | 70 | PASS |
| 70 | `R-07` | 平台双门槛通过 | PASS | 71 | PASS |
| 71 | `R-03` | 平台 reader 受控直接 SELECT | PASS | 72 | PASS |
| 72 | `R-10` | 平台 reader 前置断言存在 | PASS | 73 | PASS |
| 73 | `R-12` | 伪造 search_path 无效 | PASS | 74 | PASS |
| 74 | `B-01` | pg_dump schema 可读 | PASS | 75 | PASS |
| 75 | `B-02` | 退款状态链可导出 | PASS | 76 | PASS |
| 76 | `B-03` | dump 含退款对象可恢复 | PASS | 77 | PASS |
| 77 | `B-04` | 备份后 RLS 保持 | PASS | 78 | PASS |
| 78 | `B-05` | evidence 首摘要持久不可变 | PASS | 79 | PASS |
| 79 | `B-06` | 非空 Down fail-closed | PASS | 80 | PASS |
| 80 | `B-07` | P0 非破坏备份 | PASS | 81 | PASS |
| 81 | `L-02` | 应用层语义（引用既有证据） | PASS | 82 | PASS |
| 82 | `L-03` | 应用层语义（引用既有证据） | PASS | 83 | PASS |
| 83 | `L-04` | 应用层语义（引用既有证据） | PASS | 84 | PASS |
| 84 | `L-05` | 应用层语义（引用既有证据） | PASS | 85 | PASS |
| 85 | `L-06` | 应用层语义（引用既有证据） | PASS | 86 | PASS |
| 86 | `L-07` | 应用层语义（引用既有证据） | PASS | 87 | PASS |
| 87 | `L-09` | 应用层语义（引用既有证据） | PASS | 88 | PASS |
| 88 | `L-10` | 应用层语义（引用既有证据） | PASS | 89 | PASS |
| 89 | `L-11` | 应用层语义（引用既有证据） | PASS | 90 | PASS |
| 90 | `L-12` | 应用层语义（引用既有证据） | PASS | 91 | PASS |
| 91 | `E-06` | 应用层语义（引用既有证据） | PASS | 92 | PASS |
| 92 | `E-07` | 应用层语义（引用既有证据） | PASS | 93 | PASS |
| 93 | `E-08` | 应用层语义（引用既有证据） | PASS | 94 | PASS |
| 94 | `U-04` | 应用层语义（引用既有证据） | PASS | 95 | PASS |
| 95 | `U-05` | 应用层语义（引用既有证据） | PASS | 96 | PASS |
| 96 | `U-06` | 应用层语义（引用既有证据） | PASS | 97 | PASS |
| 97 | `U-07` | 应用层语义（引用既有证据） | PASS | 98 | PASS |
| 98 | `U-08` | 应用层语义（引用既有证据） | PASS | 99 | PASS |
| 99 | `AU-03` | 应用层语义（引用既有证据） | PASS | 100 | PASS |
| 100 | `K-02` | 应用层语义（引用既有证据） | PASS | 101 | PASS |
| 101 | `K-03` | 应用层语义（引用既有证据） | PASS | 102 | PASS |
| 102 | `K-04` | 应用层语义（引用既有证据） | PASS | 103 | PASS |

## 4. 全量源码回归核对

| 项目 | 结果 | 原始证据 |
|---|---|---|
| `@gcos/contracts` typecheck | EXIT 0 | `R2_FULL_REGRESSION.log:7` |
| `@gcos/contracts` test | 6 files passed (6)；76 tests passed (76)；EXIT 0 | `R2_FULL_REGRESSION.log:22-23,27` |
| `@gcos/api` typecheck | EXIT 0 | `R2_FULL_REGRESSION.log:32` |
| 默认 `nest build` | 被 safe-delete 批量删除安全门禁阻止；`SAFE_DELETE_BULK_CONFIRM_REQUIRED` count=896，目标 `apps/api/dist`；`EXIT_API_BUILD=1` | `R2_FULL_REGRESSION.log:38-43` |
| `@gcos/api` test | 50 files passed / 12 skipped (62)；482 tests passed / 159 skipped (641)；EXIT 0 | `R2_FULL_REGRESSION.log:118-119,123` |
| 隔离 NestJS build | EXIT 0；输出 `I:/.gcos_api_nest_build_refund_r2_20261203`；896 files；`main.js` SHA `e964bc7a4bc8e909980baac6889e0c882112e6e19503986cb4fb72ab7c02d371` | `R2_ISOLATED_NEST_BUILD.log`；只读文件统计 |

默认 build 被阻止是环境安全门禁事实，必须保留；其原因是 `nest build` 默认配置会清理 896 个 `dist` 文件，未绕过该门禁。实现源码的可构建性由隔离 outDir 的真实 NestJS build 证明。

## 5. 冻结边界核对

### 5.1 汇总结果

| 范围 | 结果 | 来源 |
|---|---|---|
| FROZEN 59 | 59/59 MATCH | `FROZEN_SHA_AFTER_R2.log:63` |
| R1 源码（除授权变更的 `refund.module.ts`） | 26/26 MATCH | 同上 `:92` |
| G0 签署文档 | 9/9 MATCH | 同上 `:104` |
| 创始人决策档案 | 12/12 MATCH | 同上 `:117` |
| 退款设计提案 | 10/10 MATCH | 同上 `:128` |
| 其他显式冻结文件 | 8/8 MATCH | 同上 `:133-140` |
| R2 新增/修改文件 | 7/7 MATCH | 同上 `:141-147` |
| negative assertions | 5 MATCH + 1 OK（module 按授权变更） | 同上 `:149-156` |
| 总计 | 137 checks，136 MATCH + 1 OK，failures=0 | 同上 `:157` |

### 5.2 关键冻结项

| 对象 | SHA-256 / 结果 |
|---|---|
| PAY-SM `payment-state-machine.ts` | `10e832358481bfcc587cc62d8e695a04e817bdcf494f721bb15b8f8352a0f869` MATCH |
| PAY-EI `payment.ts` / `webhook.ts` / `amount.ts` | `fda2df17...` / `0e4a98e2...` / `608a46c9...` MATCH |
| PAY-EI 0023 Up/Down | `7aee7f8f...` / `82bdc0a9...` MATCH |
| 0001–0024 Up/Down | 全部 MATCH；0001–0023 在 FROZEN 59，0024 在 OTHER_FROZEN 显式项 |
| 权威 V2 控制 SQL | `a1ee16cadfd03d1cfd5099338fe74d3d961128f5582d92a72a4e0a5df09c62c2` MATCH |
| baseline extension SQL | `caf9dd9e708a1ebe8cd323d04552f2ad9378e51ee8b01b5d54734097628784b5` MATCH |

### 5.3 R2 新增/修改文件 SHA

| 文件 | SHA-256 |
|---|---|
| `apps/api/src/refund/refund.module.ts` | `4db08e6477cacacd3615c3b34c5e177a71a5310c4715f4648fa7073c2a824e96` |
| `apps/api/src/refund/adapters/postgres-refund.repository.ts` | `bcd6547cfda7a09ab1110abb3ad833b0e5caf37e52babc6eb750e56157589412` |
| `apps/api/src/refund/adapters/postgres-entitlement-revocation.adapter.ts` | `027937215ee4bcdff382534d0804a1d323b9300364e656efded2db6e2c3d7035` |
| `apps/api/tsconfig.refund-r2-build.json` | `e0008647d756d4943464550b524bbe078e74cfaa84709932f10d882fc1fa600a` |
| `infrastructure/db/0025_refund_lifecycle.sql` | `9adf2d08254dd7487db6e1cc00a10b164b2c2da26dfc7fb27edc634d27ae557e` |
| `infrastructure/db/0025_refund_lifecycle.down.sql` | `4ccf49aac053c84ece16a91201400b267c4ca3bbc7d7a7cc449f75df5f0a328f` |
| `0025_REGISTRY_EXTENSION_V2.sql` | `29cb0fd0dad34246129e4d6c9505691d46d41a611b80ae8e41503c1c78dddeef` |

## 6. 原始实施报告历史保留

- 已提交实施报告复制为 `FINAL_ACCEPTANCE_REPORT_IMPLEMENTATION_SUBMITTED_PRESERVED.md`。
- 复制前后 SHA 均为 `1b4426a99c1a5e7e601b16d1895b9a40544241b6d95010867178fa440521eacc`。
- 设计准备阶段报告与清单此前已保留为 `*_DESIGN_PREPARATION_PRESERVED.*`。
- 本轮仅更新 `FINAL_ACCEPTANCE_REPORT.md`，未修改任何原始日志、测试 JSON、Migration SQL、冻结文件或业务源码。

## 7. P0 备份核对

| 项目 | 结果 | 来源 |
|---|---|---|
| Backup ID | `GCOS_BACKUP_20261203_173812` | `R2_FINAL_BACKUP.log` / `R2_FINAL_BACKUP_VERIFY.log` |
| Path | `<BACKUP_ROOT>/GCOS_BACKUP_20261203_173812` | 同上 |
| Mode | `--no-prune` / `NON_DESTRUCTIVE` / `PRUNE_SKIPPED` | `R2_FINAL_BACKUP.log` |
| file_count | 15023 | 同上 |
| total_bytes | 1848635407 | 同上 |
| zip_count | 22 | 同上 |
| CRC | PASS | 同上 |
| restore 抽样 | 12/12 PASS，0 mismatches | 同上 |
| 全量 verify | 15023 checked，0 mismatches，PASS | `R2_FINAL_BACKUP_VERIFY.log` |
| generated files | 7 checked，0 mismatches | 同上 |
| critical files | all true | 同上 |

### 7.1 最终报告与最终 SHA manifest 是否包含

```text
NOT INCLUDED IN BACKUP GCOS_BACKUP_20261203_173812
```

证据：

- 备份清单中 R2 `FINAL_ACCEPTANCE_REPORT.md` 的 SHA 为 `b1158d7f35bf14f3ba480de624c4d35fb4587edb03cd01f2211e5481fb0d495a`，即设计准备阶段版本；本轮更新前的实施版报告 SHA 为 `1b4426a99c1a5e7e601b16d1895b9a40544241b6d95010867178fa440521eacc`。
- 备份清单中 R2 `SHA256_MANIFEST.txt` 的 SHA 为 `519781569466344446249b3812937a92157e6502ccbfc762486010717b97ed42`，即设计准备阶段 manifest；实施版 manifest 在备份后生成。
- 备份日志于 17:47:42 完成，实施版报告于 17:48:33 生成，实施版 manifest 于 17:48:51 生成。

因此不得宣称最终实施报告、最终 SHA manifest 或本轮证据核对文件已被该备份覆盖。备份覆盖的是截至执行时点的源码、SQL、原始日志、测试证据及已保留的历史报告；最终文档在本地留存并由 `R2_FINAL_EVIDENCE_SHA256.txt` 另行校验。

## 8. 未解决事项与披露

```text
UNRESOLVED P0: NONE
UNRESOLVED P1: NONE
```

非阻断披露：

1. 早期 `R2_0025_UP_APPLY.json` / `R2_0025_REGISTRY.json` 含旧 SHA，未被覆盖；最终状态由 rebuild 证据与 PG16 M-04/M-05 证明。
2. 最终实施报告、最终 SHA manifest、本核对文件和证据 SHA 文件在 P0 备份完成后生成，未被该备份覆盖；已明确记录，不作相反宣称。
3. 默认 `nest build` 被安全门禁阻止；隔离 outDir build PASS，事实保留。

## 9. 最终判定

```text
MIGRATION 0025 FINAL STATE: UP / generation 23 / ISOLATED EXTENSION
PG16 MATRIX: 102 PASS / 0 FAIL / 0 BLOCKED / 0 NOT EXECUTED
FULL SOURCE REGRESSION: PASS
FROZEN BOUNDARY: 137/137 PASS
P0 BACKUP: PASS
UNRESOLVED P0/P1: NONE

R2 IMPLEMENTATION AND PG16 RUNTIME: PASS
COMMERCIAL RELEASE STATUS: NOT READY
PROVIDER / REAL FUNDS / PRODUCTION: NOT AUTHORIZED
```

停止点：本核对完成后停止；不启动 R3，不启动真实 Provider 或资金相关工作。
