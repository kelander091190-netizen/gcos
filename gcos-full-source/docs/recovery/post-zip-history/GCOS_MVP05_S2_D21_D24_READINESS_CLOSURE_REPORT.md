# GCOS-MVP05-S2 D-21～D-24 实施前门禁收敛报告

任务编号：`GCOS-MVP05-S2-D21-D24-IMPLEMENTATION-READINESS-CLOSURE-001`

任务性质：IMPLEMENTATION READINESS CLOSURE（只读审查与任务规划）

## 1. 唯一结论

`BLOCKED — IMPLEMENTATION NOT READY`

本轮未发现任何可进入凭证同步实施的证据组合。原因不是决策条款不足，而是：

1. 工作区内不存在 `credgen` 实施源码；15 个 Rev5 阻断项必须通过源码实现与测试才能关闭。
2. 2 个 UNKNOWN 中，4d/U-23 的连接池语义与 7g 的 `repr(conn)` 实际输出均未完成环境验证。
3. R-43（pg_hba 路径）与 R-44（连接额度）未做运行环境验证。
4. D-22、D-23、D-24 未发现正式签署文件；冻结主文件对应签署栏仍为空，`GCOS_LOCK_KEY` 仍为空白。
5. 本任务书给出的 D-22/D-23/D-24 决策值被采纳为本轮分析输入，但任务书本身不构成凭证同步实施授权，也不替代正式签署记录。

本结论不是对创始人决策的否定；它只说明“规格已收敛”不等于“实施就绪”。

## 2. 冻结基线与证据基线核验

| 对象 | 字节 | SHA-256 | 结果 |
|---|---:|---|---|
| D-21～D-24 主决策包 | 58,524 | `5B4F281008B720457B1AC828F0EFFD8BB8CD8E65DF06605340AC44C3C66D9630` | PASS |
| 正式 DL-01 | 9,096 | `33227F8354891CF6CE31FC03390EB9E123C08A1FD5C184AD702D8D0716A273A7` | PASS |
| D-21 保护脚本 | 32,245 | `4F28AA225407010344CAC6DAA2593D5750EEF73CAAA08C4BA60FC2A1179A7369` | PASS |
| D-21 签署内容证据 | 679 | `65E639AC23D4A29587A92ADE72E5ABF148560F961765EB1E1E1E145520EAFE38` | PASS |
| D-21 签署登记报告 | 5,323 | `5F51C24205992221C8DC0121FC77D29925BDF6C414A42BE2B9688BC445C914B6` | PASS |
| 最终决策审查报告 | 12,962 | `311B5ED50625E45EA7A294AAC20A01175EA5D234FCD6DBA758B43DAEE6A2E021` | PASS |
| 最终决策矩阵 | 8,183 | `6B730C79F8EB5002DA042D5E7473F3C8A30B42D4F5B83429B48465006C88EE66` | PASS |
| Rev5 主报告 | 48,292 | `BB9FFD00A8D96268F05BC44E06A148E3D0FCA6EC05EC8943AE010632EB6F9E5B` | PASS |
| Rev5 49 子项矩阵 | 9,753 | `F02ABED0B915CBF2581ADA6A4BFA5B38D5FD9C5C33AF84FF1B79B176E44951C7` | PASS |
| Rev5 顺序规格 | 22,462 | `9535DC6D79A234B9CC9B372945C5F9E0586378E165F001F8A2657A561923ADC4` | PASS |
| Rev5 新反例清单 | 4,539 | `0F42B784D79D9214C16392B21585EACE74A9B23B3262863C96176CD32B35F6B0` | PASS |
| Rev5 裁决与风险表 | 4,423 | `5E5515EE236CCD608F4DA034CBAE8DBEB1B1E237A0C046D36C6926D20C559882` | PASS |
| Rev5 SHA 清单 | 4,802 | `72D605FF58558D0C0848BF1EAB98AE8CC853BD877954B356C4F9E8A672CC59B5` | PASS |
| D-21～D-24 缺陷追溯矩阵 | 8,026 | `25ADD1A679AE09FC73ED1BC42266CEA4A9D2A8AB3284167BDD5B25D879A47ED5` | PASS |
| D-21～D-24 裁决表 | 9,132 | `9F917F3118D6DE34759D404A5DFF2311343652EA4405D1B5F11C4167BAA497B1` | PASS |
| D-23 锁谓词勘误 | 20,062 | `B1E9AB992B2A47C62B1048BA7B85D07B76D2B956F6EE533B37E199C450657AE6` | PASS |

门禁复核：`preflight` PASS；`check` STRUCTURE PASS 17/17；其中 `D-21 签署栏空白`、`GCOS_LOCK_KEY 仍为空白` 均 PASS。门禁前后冻结文件哈希不变。未使用 `transition-baseline`。

## 3. 采纳的创始人决策与记录缺口

本轮按任务书采纳以下决策，不重新解释、修改或扩大：

| 决策 | 采纳值 | 现有记录状态 |
|---|---|---|
| D-21 | 选择 A：`psycopg2.connect(password=...)`；接受 R-42-A；严格执行 SEC-14 | 独立签署证据存在；冻结主文件 §2.10 未代填 |
| D-22 | 只允许人工恢复，禁止自动恢复 | 未找到正式签署文件；主文件 §3.10 为 `PENDING FOUNDER DECISION` |
| D-23 | `GCOS_LOCK_DB=gcos_mvp05_s2_test`，`GCOS_LOCK_KEY=5135035219162842436` | 未找到正式签署文件；主文件 §4.4/§4.9 Key 栏仍空白 |
| D-24 | 接受发布前认证与发布后独立进程 T-08 两次认证及暴露风险 | 未找到正式签署文件；主文件 §5.10 为 `PENDING FOUNDER DECISION` |

因此，“任务书给定值”可以用于规划门禁，但不能替代签署记录，也不能作为实施授权。

## 4. 阻断项分类总览

Rev5 49 子项中 22 项标记为直接阻断实施；UNKNOWN 共 2 项，其中 4d/U-23 同时属于 22 阻断项。按唯一事项计为 23 项。

### 4.1 可由现有证据关闭的是“规格/决策缺口”，不是实施关闭

以下 6 项的原始 FAIL 是“规格未定义或决策未给出”，现有决策包 + D-21 签署证据 + D-23 勘误已给出可执行规格，可在**规格层**关闭；但代码仍未实现，故仍计入实施阻塞：

| 编号 | 规格层关闭依据 | 仍缺 |
|---|---|---|
| 3f | D-21 选择 A，明确口令经 `psycopg2.connect(password=...)` 转交 libpq | 代码实现与安全测试 |
| 4a | D-23 固定库名与 Key 值，且要求编译期常量 | 常量写入代码与断言 |
| 4b | PG16 文档与 D-23 §4.1/§4.3 明确 advisory lock 为库级 | 代码中不得再按“同集群即互斥”实现 |
| 4c | D-23 §4.2 第 1/4/5 项固定 `dbname` 并断言 `current_database()` | 代码断言与环境验证 |
| 6e | D-22 只允许人工恢复；D-19 不得默认批准 | `resume --op` 实现与负向测试 |
| 7j | D-24 接受两次认证，R-21 真实次数为 2；`AC-28③` 保留 | 代码路径与认证计数测试 |

### 4.2 必须通过源码实现或测试才能关闭（15 项）

`1c`、`1d`、`3a`、`3b`、`3e`、`4f`、`4g`、`5b`、`5c`、`6a`、`6b`、`6c`、`6d`、`7f`、`7h`。

其中 6a～6d 还要求重写并发案例与崩溃矩阵：`K-03` 按 C-6-5 改写 `N-3`；`K-04` 由自动续做改为 `resume --op` 人工入口；`CR-08/CR-09` 改双段判定并新增 `CR-25/CR-26`。

### 4.3 需要环境验证（2 项 UNKNOWN + 2 项前置）

| 项 | 环境验证内容 | 当前事实 |
|---|---|---|
| 4d / U-23 | 连接池/代理路由下会话锁语义；必须验证 L2 直连且无事务级池 | 语义仍 UNKNOWN；D-23 §4.2-8 已写“禁止连接池”，但未验证 |
| 7g（任务书称 U-7） | `repr(conn)` 实际输出是否泄露连接参数 | 工作区未找到字面编号 `U-7`；对应正式项为 `7g`/`UNK-7g`；本机无 psycopg2，未复核 |
| R-43 | `pg_hba.conf` 允许 credgen 主机以 SCRAM 登录 ROLE-A 并连接 `gcos_mvp05_s2_test` | 未连接数据库验证 |
| R-44 | ROLE-A 至少 1 个空闲 `CONNECTION LIMIT` | 未连接数据库验证 |

### 4.4 仍然阻止凭证同步的事项

以下任一未完成，均不得申请实施授权：

- 上述 23 个唯一事项未按各自路径关闭；
- D-22、D-23、D-24 正式签署记录缺失，冻结主文件签署栏与 `GCOS_LOCK_KEY` 仍空白；
- R-43/R-44 未完成环境验证；
- `credgen` 与 T-08 独立认证进程源码不存在；
- SEC-14 仅完成文本约束，尚未有代码路径与异常分支测试证据；
- 没有 psycopg2 可用环境，7g 无法关闭。

## 5. 逐项追溯（23 个唯一事项）

完整 CSV 见 `GCOS_MVP05_S2_D21_D24_BLOCKER_TRACEABILITY.csv`。摘要如下：

| 编号 | 当前状态 | 关闭路径 | 实施阻塞 |
|---|---|---|---|
| 1c | OPEN_CODE | 锁内读取 `(gen, op)` 并新增 `S0.5 BASELINE_PINNED`；测试 S-07 | 是 |
| 1d | OPEN_CODE | 禁止锁外值决定 generation；测试锁内外值交叉场景 | 是 |
| 3a | OPEN_CODE | 预检使用独立新连接；测试不得复用 L2 会话 | 是 |
| 3b | OPEN_CODE | 绑定 host/port/database/role 四元组；测试四元组漂移 | 是 |
| 3e | OPEN_CODE | 预检改为强制；测试缺预检即失败 | 是 |
| 3f | SPEC_CLOSED | D-21 A 已定；代码实现 + 泄露面测试 | 是 |
| 4a | SPEC_CLOSED | D-23 固定库名与 Key；代码常量化 | 是 |
| 4b | SPEC_CLOSED | 库级隔离已入规格；代码不得按同集群互斥实现 | 是 |
| 4c | SPEC_CLOSED | 固定 dbname + `current_database()` 断言 | 是 |
| 4d / U-23 | OPEN_ENV | 禁止连接池硬约束 + 直连环境验证 | 是 |
| 4f | OPEN_CODE | 原会话 `pg_locks` 六项断言；缺一即 S6 | 是 |
| 4g | OPEN_CODE | 释放期 `unlock=true` + 计数归零证明，禁止循环解锁 | 是 |
| 5b | OPEN_CODE | `pg_try_advisory_lock` + 截止时间，禁止无界等待 | 是 |
| 5c | OPEN_CODE | 新增 N-14/N-15，禁止抢锁与代解锁 | 是 |
| 6a | OPEN_CODE | K-01～K-12 重跑；K-03/K-04 反转，K-10 附条件 | 是 |
| 6b | OPEN_CODE | 按 C-6-5 改写 N-3 并测试 .tmp 归属 | 是 |
| 6c | OPEN_CODE | S3 自动恢复改否；`resume --op` 五项全等 | 是 |
| 6d | OPEN_CODE | 禁止发布他人 `.tmp`；新增 N-16 | 是 |
| 6e | SPEC_CLOSED | D-22 人工恢复决策已定；负向测试默认恢复不存在 | 是 |
| 7f | OPEN_CODE | 禁止输出 `conn.info.password`；静态 + 运行时测试 | 是 |
| 7g | OPEN_ENV | 安装 psycopg2 后复核 `repr(conn)`；SEC-04 仍硬阻断 | 是 |
| 7h | OPEN_CODE | SEC-14/C-7-1：异常仅允许 `pgcode`；traceback 负向测试 | 是 |
| 7j | SPEC_CLOSED | D-24 两次认证已定；代码计数与 T-08 边界测试 | 是 |

## 6. 源码实现范围（尚未存在的文件）

工作区未发现 `credgen` 或 T-08 实施源码。最小实现范围建议如下，均为**新建文件**，不触碰冻结文件：

| 目标文件 | 关键函数/入口 | 覆盖项 | 验收标准 |
|---|---|---|---|
| `scripts/credgen/credgen.py` | `main`, `cmd_rotate`, `cmd_resume`, `acquire_l2_lock`, `assert_l2_held`, `release_l2_once`, `read_baseline_in_lock`, `pin_baseline`, `auth_precheck`, `publish_candidate` | 1c/1d/3a/3b/3e/4a/4b/4c/4f/4g/5b/5c/6b/6c/6d/7f/7h | 静态扫描 + 单元/契约测试全过；异常仅输出 `pgcode`；无 argv/env/日志秘密 |
| `scripts/credgen/state.py` | `journal_write`, `journal_read`, `phase_transition`, `five_way_equal` | 1c/1d/6c/6d | `op/journal/.tmp/op_db/G` 五项全等才进入发布分支；否则 S6/exit 6 |
| `scripts/credgen/t08_auth_gate.py` | `main`, `verify_published_credential` | D-24/T-08/7j | 独立进程执行；不得由 credgen 内部调用；仅输出约定字段 |
| `tests/credgen/test_fencing.py` | S-01～S-14、CR-25/CR-26、K-01～K-12、7f/7h 负向用例 | 全部代码项 | 失败分支不发布、不删除、不自动接管；秘密输出为零 |
| `tests/credgen/test_lock_semantics.py` | 直连断言、`pg_locks` 六项断言、解锁计数 | 4d/4f/4g/5b/5c | 缺任一断言即失败；无循环解锁 |

不得修改：冻结主文件、DL-01、保护脚本、Rev5 原件、D-21～D-24 决策正文。

## 7. 环境验证任务

1. **决策记录闭合**：创始人本人签署 D-22/D-23/D-24，明确写入 Key `5135035219162842436`；如需同步冻结主档，另取受控发布授权。
2. **Python 依赖**：在隔离环境安装 psycopg2 并记录版本；仅用于验证，不在本任务内执行。
3. **R-43**：只读检查 `pg_hba.conf` 与角色/库映射，确认 SCRAM 路径可达；不得执行认证尝试以外的写操作。
4. **R-44**：只读查询 ROLE-A `CONNECTION LIMIT` 与当前连接数，确认至少 1 空闲。
5. **4d/U-23**：确认 L2 连接为直连、无 pgbouncer/事务级池；`application_name='gcos-credgen'` 可审计。
6. **7g**：在 psycopg2 可用后复核 `repr(conn)` 输出，SEC-04 静态规则继续生效。
7. **T-08**：验证独立进程读取已发布 SRC-5 文件完成第二次认证，且输出边界仅为 `auth_ok`/`pgcode`/`current_user`/`transaction_read_only`。

## 8. 最短执行顺序

1. 创始人签署 D-22、D-23、D-24，并闭合 D-21 主档同步问题（如选择同步）。
2. 新建上表源码骨架与常量：固定 `GCOS_LOCK_DB`、`GCOS_LOCK_KEY`、D-21 A、D-22 人工恢复、D-24 两次认证。
3. 实现 L2 锁与基线固定：1c/1d/4a/4b/4c/4f/4g/5b/5c。
4. 实现预检与 SEC-14：3a/3b/3e/3f/7f/7h。
5. 实现人工恢复与并发矩阵：6a/6b/6c/6d/6e；重写 CR-08/CR-09，新增 CR-25/CR-26。
6. 实现 T-08 独立认证与计数：7j；验证 AC-28③ 未被删除。
7. 运行静态/单元测试，关闭 15 个代码项并生成证据包。
8. 运行环境准备与验证：R-43、R-44、4d/U-23、7g、T-08。
9. 更新本 CSV 状态、重新 SHA 清单、独立复核，然后才可申请实施授权。

## 9. 剩余工作数量与授权门槛

- 唯一事项：23 项（22 阻断 + 第二个 UNKNOWN；4d 不重复计）。
- 规格层已可关闭：6 项；仍需在代码中落实后才算实施关闭。
- 源码实现/测试：15 项。
- 环境验证：2 项 UNKNOWN + R-43/R-44 共 4 项验证任务。
- 文档/签署缺口：D-22、D-23、D-24 共 3 项正式签署记录缺失；D-21 主档签署栏未同步（1 项）。

达到“可以申请实施授权”还差：上述 23 项全部按路径关闭；3 项正式签署记录齐备；R-43/R-44 环境证据齐备；psycopg2 与 T-08 独立进程验证通过；所有证据重新哈希并由独立复核确认。**本任务不授予任何实施权限。**

## 10. 停止声明

本轮仅做只读审查和任务规划。未连接 PostgreSQL/Docker；未执行 SQL、ALTER ROLE、GRANT、REVOKE、SET；未运行 Migration/CART-T1/T1–T12；未生成密码或 SCRAM verifier；未安装依赖；未修改源码、配置或环境变量；未修改冻结决策文件、DL-01、保护脚本或 Rev5 原件；未执行凭证同步或自动恢复。

完成本报告后立即停止，不自动进入实施。
