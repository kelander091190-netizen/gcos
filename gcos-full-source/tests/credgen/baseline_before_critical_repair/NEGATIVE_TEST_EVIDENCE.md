# credgen 离线负向测试与失败证据

任务编号：`GCOS-MVP05-S2-CREDGEN-SOURCE-IMPLEMENTATION-001`

性质：离线静态检查与单元测试证据。不连接 PostgreSQL / Docker，不使用真实口令或 verifier。

## 1. 失败证据保留

| 文件 | 结果 | 处置 |
|---|---|---|
| `OFFLINE_TEST_RUN_INITIAL_FAIL.log` | 30 测试中 7 failures / 10 errors | 保留原始失败证据 |
| `OFFLINE_TEST_RUN_ONE_FAIL.log` | 30 测试中 1 failure | 保留原始失败证据 |
| `OFFLINE_TEST_RUN.log` | 30/30 OK | 最终通过日志 |

失败是通过修复源码缺陷解决的，未删除测试、未删除断言、未放宽安全判据。

已修复的源码缺陷：

1. `state.py` 的 op 正则带 `^...$` 锚点，导致 `parse_op_from_name` 在长文件名上误失败；改为无锚点模式，`validate_op` 仍用 `fullmatch`。
2. `credgen.py` 的 `LockSession.acquire/release` 未将底层 adapter 异常归一为安全 pgcode；已补齐。
3. `credgen.py` 的 `resume` 未创建 target 目录；已补齐，避免合法五项全等后因目录缺失误报 P0001。
4. `credgen.py` 的 argparse 错误会打印 usage；已改为 `SafeArgumentParser.error` 只输出安全 pgcode。
5. `test_fencing.py` 的 tmp 归属初版断言方向写反；已改为“只删当前 op 的 .tmp，拒绝他人 .tmp”，这是纠正错误期望，不是放宽断言。

## 2. 负向/故障注入清单

| 场景 | 注入/输入 | 期望 | 结果 |
|---|---|---|---|
| 取锁失败 | `acquire_false=True` | FencingError(55P03)，不进入基线读取 | PASS |
| 取锁异常 | `try_advisory_lock` 抛 55P03 | 归一为 FencingError(55P03) | PASS |
| pg_locks 缺行 | `pg_locks=missing` | S6，不重连 | PASS |
| pg_locks 两行 | `pg_locks=two_rows` | S6 | PASS |
| pg_locks mode 错 | `SharedLock` | S6 | PASS |
| pg_locks objsubid 错 | `2` | S6 | PASS |
| pg_locks database 错 | 非当前库 OID | S6 | PASS |
| pg_locks pid 错 | 非当前 backend | S6 | PASS |
| pg_locks classid/objid 错 | Key 分半比较失败 | S6 | PASS |
| pg_locks granted 错 | `False` | S6 | PASS |
| 解锁返回 false | `unlock_false=True` | S6，不循环解锁 | PASS |
| 解锁异常 | `advisory_unlock=55P03` | FencingError(55P03) | PASS |
| 解锁后仍有锁 | `leftover_lock=True` | S6 | PASS |
| 重复取锁 | 第二次 `acquire` | S6 | PASS |
| 重复释放 | 第二次 `release` | S6 | PASS |
| 固定常量 CLI 覆盖 | `--lock-key` / `--lock-db` / `--database` / `--dsn` / `--config` | Fail-Closed P0001 | PASS |
| 四元组错误 | 空 host / 非法 port / 错库 / 空 role | Fail-Closed P0001 | PASS |
| 预检认证失败 | `auth_probe=28P01` | stderr 仅 `28P01`，不发布 | PASS |
| T-08 认证失败 | 合成 ref `SYNTHETIC_T08_FAIL` | stderr 仅 `28P01` | PASS |
| 预检连接复用 | 源码扫描 + 独立连接断言 | 不使用 L2 会话 | PASS |
| `conn.info.password` | 静态扫描 + 输出捕获 | 不读取、不输出 | PASS |
| `repr(conn)` / traceback | 静态扫描 | 源码零命中 | PASS |
| 恢复五项错误 | op/tmp/op_db/generation/role_oid 各自错误 | 5/5 均 S6 且不发布 | PASS |
| 无 `--op` resume | 参数缺失 | 仅输出 P0001 | PASS |
| 自动恢复 | 源码扫描 | 无 auto_retry / auto_resume 路径 | PASS |
| 他人 .tmp | `safe_delete_tmp` 归属校验 | 拒绝删除 | PASS |
| K-01～K-12 | 12 个离线等价用例 | 12/12 符合预期 | PASS |

## 3. 秘密输出检查

- 所有离线测试仅使用 `SYNTHETIC_CREDENTIAL` / `SYNTHETIC_T08_FAIL` 等非真实值。
- 未生成、读取或输出真实密码、SCRAM verifier、DSN 或连接对象敏感表示。
- 最终测试输出中未出现合成凭证值。
- 源码静态扫描禁止：`str(exc)`、`repr(exc)`、`repr(conn)`、`traceback`、`os.environ`、`print(`；全部零命中。

## 4. 环境未验证声明

本证据包只证明离线源码与模拟适配器行为。以下仍为 `NOT TESTED`，不得据此宣称 PostgreSQL 环境验证通过：

- 4d / U-23：连接池/代理路由下的会话锁语义。
- 7g：真实 psycopg2 的 `repr(conn)` 实际输出。
- R-43 / R-44：pg_hba 路径与连接额度。
- 真实 psycopg2 adapter：本机 `psycopg2_present=False`，未安装、未连接。
