# credgen 最小源码实现与离线测试报告

任务编号：`GCOS-MVP05-S2-CREDGEN-SOURCE-IMPLEMENTATION-001`

任务性质：SOURCE IMPLEMENTATION + OFFLINE TESTS ONLY

## 1. 唯一结论

`SOURCE IMPLEMENTATION PASS`

21 个可由源码关闭的 Rev5 事项全部在离线环境中实现并通过测试；2 个 UNKNOWN 需要真实环境验证，保持 `NOT TESTED`，不得据此宣称 PostgreSQL 环境验证通过。本任务不授予任何数据库连接、凭证生成、认证尝试、数据库写入或凭证同步权限。

## 2. 冻结基线与前置状态

| 对象 | SHA-256 | 结果 |
|---|---|---|
| D-21～D-24 主决策包 | `5B4F281008B720457B1AC828F0EFFD8BB8CD8E65DF06605340AC44C3C66D9630` | PASS，未修改 |
| 正式 DL-01 | `33227F8354891CF6CE31FC03390EB9E123C08A1FD5C184AD702D8D0716A273A7` | PASS，未修改 |
| D-21 保护脚本 | `4F28AA225407010344CAC6DAA2593D5750EEF73CAAA08C4BA60FC2A1179A7369` | PASS，未修改 |
| 实施就绪收敛报告 | `BF6B298FA08B1EA518DC176BB7E0A64C38BA9C07232297D103284EAE9C08410B` | PASS，作为输入 |

按任务要求，采纳对话中已批准的 D-21 A / D-22 / D-23 / D-24 决策；不把冻结主文件签署栏为空误判为未批准，也不改写主文件。

## 3. 新增文件

| 文件 | 作用 |
|---|---|
| `scripts/credgen/state.py` | Journal、五项一致性、tmp 归属、phase、secret-safe 异常 |
| `scripts/credgen/credgen.py` | 固定常量、L1/L2、锁协议、锁内基线、独立预检、SEC-14、人工 resume、T-08 子进程 |
| `scripts/credgen/t08_auth_gate.py` | 独立进程认证入口，最小安全输出 |
| `tests/credgen/fake_adapter.py` | 离线 Fake Adapter，含故障注入 |
| `tests/credgen/test_fencing.py` | Rev5 源码关闭项、故障注入、恢复测试 |
| `tests/credgen/test_lock_semantics.py` | 固定常量、直连约束、pg_locks 完整断言、单次加解锁 |
| `tests/credgen/OFFLINE_TEST_RUN.log` | 最终 30/30 PASS 日志 |
| `tests/credgen/OFFLINE_TEST_RUN_INITIAL_FAIL.log` | 初始失败证据 |
| `tests/credgen/OFFLINE_TEST_RUN_ONE_FAIL.log` | 中间失败证据 |
| `tests/credgen/NEGATIVE_TEST_EVIDENCE.md` | 负向测试与失败证据说明 |
| `docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDGEN_SOURCE_DIFF.md` | 全部新增源码/测试 unified diff |

## 4. 固化行为

- `GCOS_LOCK_DB='gcos_mvp05_s2_test'`、`GCOS_LOCK_KEY=5135035219162842436` 为代码常量；CLI/env/config 覆盖被拒绝。
- L2 使用同一条直连会话；`uses_pool=True` 被拒绝；不允许 DSN / poolclass / connection_factory 覆盖。
- 先取 L2，再读 `(generation, op)`；S0.5 落盘 `expected_generation=J+1`。
- `pg_locks` 断言包含 `locktype='advisory'`、`objsubid=1`、当前库 OID、`pid=pg_backend_pid()`、`granted`、`mode='ExclusiveLock'`、`classid`/`objid` 分半比较。
- `pg_try_advisory_lock` + 截止时间；取锁恰 1 次，释放期以 `unlock=true` 且计数归零证明。
- D-22 仅 `resume --op=<32hex>`；五项全等任一项失败即 S6/exit 6，不发布、不删除、不接管。
- SEC-14：异常仅输出 `exc.pgcode`；禁止 `str(exc)`、`repr(exc)`、`repr(conn)`、traceback、DSN、口令输出。
- 认证计数固定为 2：发布前预检 + 发布后独立进程 T-08；`credgen.py` 不导入 T-08 模块。
- 只删除归属可证且属于当前 op 的 `.tmp`。

## 5. 逐项关闭结果

完整逐项证据见 `GCOS_MVP05_S2_CREDGEN_BLOCKER_CLOSURE.csv`。摘要：

| 类别 | 编号 | 结果 |
|---|---|---|
| 基线/顺序 | 1c、1d | PASS |
| 独立认证预检 | 3a、3b、3e、3f | PASS |
| 跨主机互斥 | 4a、4b、4c、4f、4g | PASS |
| 断连与有界等待 | 5b、5c | PASS |
| 并发与人工恢复 | 6a、6b、6c、6d、6e | PASS |
| 凭证泄露边界 | 7f、7h、7j | PASS |
| 环境 UNKNOWN | 4d/U-23、7g | NOT TESTED |

- 6 项规格层关闭事项（3f、4a、4b、4c、6e、7j）已全部落实为代码路径并通过测试。
- 6a 以 K-01～K-12 的 12 个离线等价用例覆盖，12/12 符合预期；这不是原始 Rev4 案例文件的运行验证。

## 6. 离线测试

最终执行：`python -m unittest discover -s tests/credgen -p "test_*.py" -v`

结果：`Ran 30 tests ... OK`，30/30 PASS。关键负向覆盖：

- 取锁失败/异常、pg_locks 九类错误、解锁失败/残留锁、重复取解锁。
- CLI/env/config 覆盖拒绝、错误四元组、连接池参数拒绝。
- 预检 28P01、T-08 28P01、异常仅 pgcode。
- 五项一致性五类不一致、无 `--op`、他人 `.tmp`、自动恢复路径零命中。
- K-01～K-12。

失败证据保留于 `OFFLINE_TEST_RUN_INITIAL_FAIL.log` 与 `OFFLINE_TEST_RUN_ONE_FAIL.log`。未删除测试，未删除断言；两处测试期望修正均在 `NEGATIVE_TEST_EVIDENCE.md` 中说明。

## 7. 依赖与环境边界

- 本机 `psycopg2_present=False`。未安装 psycopg2，未连接 PostgreSQL 或 Docker。
- 真实 psycopg2 adapter 路径未执行；测试使用可注入 Fake Adapter。
- 未生成、读取或输出真实密码、SCRAM verifier、DSN。
- 未执行 SQL、ALTER ROLE、GRANT、REVOKE、SET；未执行 Migration / CART-T1 / T1–T12。
- 未修改环境变量、数据库配置、pg_hba；未修改冻结决策文件、DL-01、保护脚本或 Rev5 原件。
- 未进行凭证同步、文件正式发布或自动恢复；测试中的目标目录均为临时目录。

## 8. 后续环境任务

见 `GCOS_MVP05_S2_CREDGEN_NEXT_ENVIRONMENT_TASKS.md`。必须完成 R-43、R-44、4d/U-23、7g、真实 psycopg2 adapter 与 T-08 环境验证后，才可重新评估实施授权。本报告不构成该授权。

## 9. 停止声明

源码实现与离线测试完成后立即停止，等待下一项授权。
