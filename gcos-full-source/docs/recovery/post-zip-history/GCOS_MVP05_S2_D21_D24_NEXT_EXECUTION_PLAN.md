# GCOS-MVP05-S2 D-21～D-24 最短执行计划

任务编号：`GCOS-MVP05-S2-D21-D24-IMPLEMENTATION-READINESS-CLOSURE-001` 的配套执行规划

性质：只读规划。本文不授予任何实施权限。

## 0. 规划原则

1. 先闭合决策记录，再写代码；没有正式签署记录不得进入实现。
2. 规格已明确的事项不重复审查，只把“规格关闭”转成代码验收条件。
3. 代码关闭与环境验证分离；静态通过不得冒充运行验证。
4. 不读取密码、SCRAM verifier 或其他敏感凭证；不连接数据库/Docker，不执行 SQL/Migration/测试。
5. 不修改冻结决策文件、DL-01、保护脚本、Rev5 原件。

## 1. 任务清单

| 任务 | 名称 | 类型 | 前置 | 关闭项 | 主要产物 |
|---|---|---|---|---|---|
| P1 | D-22/D-23/D-24 决策记录闭合 | 文档/授权 | 创始人本人 | D-22_SIGN、D-23_SIGN、D-24_SIGN | 三份正式签署文件或签署记录 |
| P1b | D-21 主档签署栏同步（可选） | 受控发布 | P1 + 明确授权 | D-21_MAIN_SYNC | 受控差异报告、更新后 DL-01 |
| P2 | 新建 credgen 源码骨架与常量 | 源码 | P1 | 4a/4b/4c 的代码侧 | `scripts/credgen/credgen.py`、`state.py` |
| P3 | L2 锁与基线固定 | 源码+测试 | P2 | 1c/1d/4b/4c/4f/4g/5b/5c | 锁断言、S0.5、单元测试 |
| P4 | 独立认证预检与 SEC-14 | 源码+测试 | P2/P3 | 3a/3b/3e/3f/7f/7h、SEC-14 | `auth_precheck`、异常输出测试 |
| P5 | 人工恢复与并发矩阵 | 源码+测试 | P3/P4 | 6a/6b/6c/6d/6e | `cmd_resume`、CR-25/CR-26、K 案例重跑 |
| P6 | T-08 独立认证 | 源码+测试 | P4/P5 | 7j、D-24 联动 | `scripts/credgen/t08_auth_gate.py` |
| P7 | 静态与单元全量验收 | 测试 | P2～P6 | 15 个代码项 | 测试报告、秘密扫描报告 |
| P8 | 环境验证 | 运行环境 | P7 + 隔离环境 | R-43、R-44、4d/U-23、7g | 环境验证报告 |
| P9 | 最终门禁复核 | 只读复核 | P1～P8 | 全量 | 更新后的追溯 CSV、SHA 清单、复核报告 |

## 2. 各任务详细范围

### P1 决策记录闭合

- 输入：本轮采纳的 D-22 人工恢复、D-23 `GCOS_LOCK_DB=gcos_mvp05_s2_test` / `GCOS_LOCK_KEY=5135035219162842436`、D-24 两次认证及暴露接受。
- 动作：由创始人本人签署 D-22、D-23、D-24；不得代填，不得把任务书当作签署文件。
- 验收：三份正式签署记录存在；D-23 Key 由创始人本人写入；SHA 登记。
- 禁止：修改冻结主文件；生成/推荐其他 Key。

### P1b D-21 主档同步（可选）

- 当前事实：D-21 独立签署证据存在，但冻结主文件 §2.10 签署栏空白。
- 仅在创始人另行给出精确差异与受控发布授权后执行；否则跳过。
- 验收：主文件与 DL-01 同步更新，保护脚本门禁复验通过。

### P2 新建 credgen 源码骨架与常量

- 新建文件：`scripts/credgen/credgen.py`、`scripts/credgen/state.py`。
- 关键函数：`main`、`cmd_rotate`、`cmd_resume`、`journal_write`、`journal_read`、`phase_transition`、`five_way_equal`。
- 常量：`GCOS_LOCK_DB='gcos_mvp05_s2_test'`、`GCOS_LOCK_KEY=5135035219162842436`，编译期固定；禁止 env/CLI 覆盖。
- 验收：启动即断言常量存在且未被覆盖；源码扫描无动态 Key 读取。

### P3 L2 锁与基线固定

- 函数：`acquire_l2_lock`、`assert_l2_held`、`release_l2_once`、`read_baseline_in_lock`、`pin_baseline`。
- 实现要点：
  - 新增 `S0.5 BASELINE_PINNED`；`(gen, op)` 只在 L2 内读取并落盘。
  - `pg_try_advisory_lock` + 截止时间；禁止 `pg_advisory_lock` 无界等待。
  - `pg_locks` 断言必须含 `objsubid=1`、当前库 OID、`pid=pg_backend_pid()`、`granted`、`mode='ExclusiveLock'`、classid/objid 分半比较。
  - 释放期以 `pg_advisory_unlock(key) == true` 且计数归零证明；禁止循环解锁。
  - 禁止 `pg_terminate_backend`、`pg_cancel_backend`、代他人解锁、`unlock_all`。
- 验收：S-01～S-06、S-07、CR-25/CR-26 负向测试通过；任一项缺失即 exit 6。

### P4 独立认证预检与 SEC-14

- 函数：`auth_precheck`、`assert_no_secret_output`。
- 实现要点：
  - 强制独立新连接，不得复用 L2 会话。
  - 绑定 host/port/database/role；sslmode 固定。
  - D-21 A：`psycopg2.connect(..., password=...)`；不新增 pgpass 明文文件；内存残留风险不得声称消除。
  - 异常分支只允许输出 `exc.pgcode`；禁止 `str(exc)`、traceback、`conn.info.password`、`repr(conn)` 进入 stdout/stderr/日志/报告。
- 验收：3a/3b/3e/3f/7f/7h 负向用例；秘密扫描零命中。

### P5 人工恢复与并发矩阵

- 函数：`cmd_resume`、`five_way_equal`、`publish_candidate`。
- 实现要点：
  - `S3` 自动恢复改为否；启动发现 journal 即进入 `RECOVERY_REQUIRED`。
  - 唯一入口 `credgen resume --op=<32hex>`；五项全等：journal.op / journal.tmp / 磁盘文件名 / DB op_db / `G=J+1`。
  - 无 `--op` 立即 S6/exit 6；禁止自动续做他人 op。
  - `N-3` 按 C-6-5 改写；`op==op_db` 或归属不可证的 `.tmp` 禁止删除/发布。
  - 新增 `N-16`；D-19/D-20 不得默认批准。
- 验收：K-01～K-12 重跑；K-03/K-04 反转后通过；CR-08/CR-09 改双段判定，CR-25/CR-26 新增。

### P6 T-08 独立认证

- 新建文件：`scripts/credgen/t08_auth_gate.py`。
- 函数：`main`、`verify_published_credential`。
- 实现要点：独立进程读取已发布 SRC-5 文件；不得由 credgen 内部调用；保留 `AC-28③`。
- 输出边界：仅 `auth_ok`、`pgcode`、`current_user`、`transaction_read_only`。
- 验收：认证计数=2（发布前预检 + 发布后 T-08）；内部调用路径静态扫描为零。

### P7 静态与单元全量验收

- 新建测试：`tests/credgen/test_fencing.py`、`tests/credgen/test_lock_semantics.py`。
- 覆盖：15 个代码项、SEC-14、D-22 五项一致性、D-23 锁谓词、D-24 T-08 边界、7f/7h 负向用例。
- 验收：全部通过；失败分支不得发布、不得删除、不得自动接管；不输出任何秘密。

### P8 环境验证

- 前置：隔离环境安装 psycopg2 并记录版本；创始人已授权只读环境检查。
- R-43：只读检查 `pg_hba.conf`，确认 credgen 主机到 ROLE-A / `gcos_mvp05_s2_test` 的 SCRAM 路径。
- R-44：只读查询 ROLE-A `CONNECTION LIMIT` 与当前连接数，确认至少 1 空闲。
- 4d/U-23：确认 L2 直连、无 pgbouncer/事务级池；`application_name='gcos-credgen'`。
- 7g：psycopg2 可用后复核 `repr(conn)`；SEC-04 静态规则继续有效。
- T-08：独立进程认证路径验证。
- 禁止：执行写 SQL、ALTER ROLE、GRANT、REVOKE、SET；读取或输出密码/SCRAM verifier。

### P9 最终门禁复核

- 更新 `GCOS_MVP05_S2_D21_D24_BLOCKER_TRACEABILITY.csv` 状态与证据。
- 重新生成 SHA 清单；核对唯一结论与全部交付物哈希。
- 由独立复核确认“规格关闭”与“实施关闭”未被混写。
- 只有 P1～P8 全部完成后，才可申请实施授权。

## 3. 最短顺序依赖图

```text
P1 ─┬─> P2 ─> P3 ─> P4 ─> P5 ─> P6 ─> P7 ─> P8 ─> P9
    └─> P1b（可选，需另行授权）
```

不可并行缩短的部分：P2→P3→P4→P5→P6→P7→P8→P9。P8 中 R-43/R-44 可与 4d/7g 并行，但必须在 P7 之后做最终确认。

## 4. 停止边界

本计划不执行上述任何任务。完成规划后立即停止，不连接数据库/Docker，不写源码，不改冻结文件，不启动凭证同步。
