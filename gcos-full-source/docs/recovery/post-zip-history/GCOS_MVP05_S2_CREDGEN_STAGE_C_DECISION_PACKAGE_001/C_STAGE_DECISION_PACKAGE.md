# Credgen Stage C 决策包 — E13 运行时四元组与应用角色

- 任务编号：`GCOS-MVP05-S2-CREDGEN-STAGE-C-DECISION-PACKAGE-001`
- 任务性质：`AUTHORIZED READ-ONLY ANALYSIS / DECISION PACKAGE PREPARATION`
- 工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
- HEAD：`UNAVAILABLE — 工作区及上级目录均无 .git`
- 版本标识：`gcos-monorepo@0.1.0-m1a1`
- 结论标签：`VERIFIED` / `INFERRED` / `UNKNOWN` / `NOT TESTED`

> [VERIFIED] 本轮只做只读分析、文件生成与文件级验证；未连接 PostgreSQL，未执行 SQL、Migration、DDL/DML、T-08、advisory lock、rotate、publish、resume、credential sync、Docker、Compose、服务重启，未读取或打印真实凭证，未修改 D-21～D-24、DL-01 或应用源码。
>
> [VERIFIED] 本文件不是 C 阶段授权；它只提供创始人审阅所需的证据、验收条件、风险与任务书草案。

## 1. 结论摘要

```text
[VERIFIED] B_STAGE_STATUS: B PARTIAL
[VERIFIED] B_ACCEPTANCE: PASS=17 / FAIL=0 / UNKNOWN=1 / NOT TESTED=0
[VERIFIED] E13_STATUS: UNKNOWN
[VERIFIED] C_STAGE_AUTHORIZATION: NOT GRANTED BY THIS TASK
[VERIFIED] C_STAGE_EXECUTION: NOT TESTED
[VERIFIED] FORMAL_CREDENTIAL_PUBLISH: NOT EXECUTED
[VERIFIED] T08_EXECUTION: NOT EXECUTED
```

[VERIFIED] E13 的描述来自 B 阶段 `CREDGEN_PREREQUISITE_MATRIX.md` B-E7：`D-21 运行时四元组与应用角色一致性` 为 `UNKNOWN`，原因是 B 阶段按设计只使用 `gcos_test_admin`，未执行 `gcos_app` 认证，应用侧精确 `sslmode` 也未验证。

[INFERRED] C 阶段若获授权，应关闭的是“应用路径上 `gcos_app` 真实认证 + 五项连接配置一致”这一证据缺口，而不是替代 T-08，也不是开始凭证发布。

## 2. 证据基线与不变量

### 2.1 证据文件

[VERIFIED] 以下 SHA-256 均为本轮从源文件独立计算，按 32/32 分段书写；分段拼接即为完整 SHA-256。未发现冻结文件被本轮修改。

| ID | 文件（相对工作区） | SHA-256 前 32 位 | SHA-256 后 32 位 | 状态 |
|---|---|---|---|---|
| E-01 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDENTIAL_FOUNDER_DECISION_PACKAGE_001/GCOS_MVP05_S2_CREDENTIAL_FOUNDER_DECISION_PACKAGE_001.md` | `5B4F281008B720457B1AC828F0EFFD8B` | `B8CD8E65DF06605340AC44C3C66D9630` | VERIFIED |
| E-02 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDENTIAL_FOUNDER_DECISION_PACKAGE_001/GCOS_MVP05_S2_CREDENTIAL_DECISION_SHA256.csv` | `33227F8354891CF6CE31FC03390EB9E1` | `23C08A1FD5C184AD702D8D0716A273A7` | VERIFIED |
| E-03 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_D21_FOUNDER_SIGNED_CONTENT_20261130.txt` | `65E639AC23D4A29587A92ADE72E5ABF1` | `48560F961765EB1E1E1E145520EAFE38` | VERIFIED |
| E-04 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_PG_PREPARATION_CONSOLIDATION_001/FOUNDER_DECISION_EVIDENCE_REGISTER.md` | `973FA3DEB02335B6C724B6C73B485C17` | `E19CE2CC59B0DBEB70458AF829F74FFF` | VERIFIED |
| E-05 | `docs/recovery/post-zip-history/CREDENTIAL_SEQUENCE_ORDER_SPEC_001.md` | `9535DC6D79A234B9CC9B372945C5F9E0` | `586378E165F001F8A2657A561923ADC4` | VERIFIED |
| E-06 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDGEN_PG_READONLY_VERIFICATION_B/FINAL_REPORT.md` | `78E2AB65268E972BF125A099D83965D7` | `356EA13E383C13573953CAA610FE27DD` | VERIFIED |
| E-07 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDGEN_PG_READONLY_VERIFICATION_B/CREDGEN_PREREQUISITE_MATRIX.md` | `5A72C11E314DFEF9BDE3FCF2A492C382` | `444253A1A9A0E5D119F2955D6BA5DC27` | VERIFIED |
| E-08 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDGEN_PG_READONLY_VERIFICATION_B/QUERY_AUDIT.md` | `957EE8873A6012690DBB71E26D68A42E` | `45EBA5D0ADE55687F3ABD94973FD377A` | VERIFIED |
| E-09 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDGEN_PG_READONLY_VERIFICATION_B/CONNECTION_SECURITY_REPORT.md` | `1DDBA6C3E425347C1B780C3BA7618865` | `740A2D873521066F6A5846743B10F811` | VERIFIED |
| E-10 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDGEN_PG_READONLY_VERIFICATION_B/CONFIG_NON_SECRET_FIELDS.txt` | `10146E068EDCE35FC853E1C1B30544B8` | `73625CD7C2526D8AADE74B9C9EE4FECE` | VERIFIED |
| E-11 | `scripts/credgen/production_adapter.py` | `B96FD01F8A62EFB1B3E56BD8B31EF648` | `77609881ED5E243D31D1FEEE194ED938` | VERIFIED |
| E-12 | `scripts/credgen/credgen.py` | `688E71A5928847DE3ADA5BDEEBCD55B2` | `D7EFFC2896ED6E01A19E74F29C028D6B` | VERIFIED |
| E-13 | `scripts/credgen/t08_auth_gate.py` | `135275BBD51DD90BD8AA995A547F4778` | `DCD937CF9257BFB33909BD5B30AC894B` | VERIFIED |
| E-14 | `apps/api/src/db/test-db.config.ts` | `49128B3DB2674C3A2AFCF7E5E26F9460` | `3C82C0AB562E3E74D934A29AAAC50FCD` | VERIFIED |
| E-15 | `apps/api/src/db/test-db.config.test.ts` | `903E4C9EFBC4EF4A38D99B5BADA0C4B2` | `E47F5F8B1D662BEE26A0DEFF70498D01` | VERIFIED |

[VERIFIED] E-01、E-02、E-11、E-12、E-13 的分段值与 B 阶段 `FROZEN_BASELINE_CURRENT_V3.csv` / `CREDGEN_FROZEN_CURRENT_V3.csv` 登记值一致。

### 2.2 B 阶段事实

[VERIFIED] B 阶段真实只读连接目标为 `127.0.0.1:55432` → 服务器 `172.17.0.2:5432`，库 `gcos_mvp05_s2_test`，角色 `gcos_test_admin`，PostgreSQL 16.6，`transaction_read_only=true`，`in_recovery=false`，`sslmode=prefer`，实际 `ssl=off`。

[VERIFIED] B 阶段未查询 `pg_authid` / verifier；未输出口令、DSN、连接串、`repr(conn)`、异常文本或 traceback；两次连接均 rollback + close。

[VERIFIED] B 阶段确认 `gcos_app` 角色存在且 `canlogin=true`、`super=false`、`bypassrls=false`、`connlimit=-1`、`validuntil=NULL`，对目标库具备 CONNECT/TEMPORARY、对 public schema 具备 USAGE；但这是管理角色观察到的属性，不是应用角色认证。

[VERIFIED] B 阶段 R-43 首条匹配当前客户端地址的 pg_hba 规则为 `scram-sha-256`，R-44 当前连接数 0 且 `rolconnlimit=-1`；这降低了认证失败风险，但不能证明密码当前正确。

## 3. 冻结决策与适用边界

| 决策 | 当前证据 | 适用边界 | 状态 |
|---|---|---|---|
| D-21 | 独立签署内容：选择 A，`psycopg2.connect(password=...)`，接受 R-42-A，严格执行 SEC-14，前置条件未满足不得实施 | 只规定候选口令投递与泄露控制；不替代真实认证 | VERIFIED |
| D-22 | 对话批准：只允许人工恢复，禁止自动恢复 | 约束崩溃恢复入口；本 C 阶段草案不得调用 `resume` | VERIFIED |
| D-23 | 对话批准：`GCOS_LOCK_DB=gcos_mvp05_s2_test`，`GCOS_LOCK_KEY=5135035219162842436` | 锁定数据库与 Key；本 C 阶段草案不得获取 advisory lock | VERIFIED |
| D-24 | 对话批准：发布前候选凭证认证 + 发布后独立进程 T-08，共两次认证 | 约束一次 rotate 内的两次认证；本 C 阶段草案不执行 T-08、不发布 | VERIFIED |
| DL-01 | 决策主文件及 SHA 登记 E-01/E-02，签名与勘误状态以主文件 §0.4 及勘误文件为准 | 是冻结决策文档；本轮只读复核，不修改 | VERIFIED |

[VERIFIED] D-23 / D-24 为 `FOUNDER APPROVED VIA CONVERSATION / NO SIGNED FILE`；不得伪造独立签署文件，也不得再次要求创始人重复批准。

[INFERRED] D-21 的“预检连接与应用完全一致”要求包含 host、port、dbname、user、sslmode 五项；B 阶段只验证了其中 dbname/user 的静态约束与管理连接运行态，因此 E13 仍 UNKNOWN。

## 4. E13 完整验收条件

[INFERRED] E13 只有在下列条件同时成立时才可关闭；任一条件不成立均不得标记为 PASS。

| ID | 验收条件 | 关闭所需证据 | 状态 |
|---|---|---|---|
| C-01 | C 阶段已获创始人显式授权，授权范围明确包含一次 `gcos_app` 独立认证 | 授权任务书或创始人书面批准 | UNKNOWN |
| C-02 | 冻结基线、Credgen 源码与 B 阶段清单未漂移 | 本轮 SHA 基线 + 实施前复核 | VERIFIED（本轮）/ UNKNOWN（实施时） |
| C-03 | 应用实际连接配置中的 host、port、dbname、user、sslmode 五项已只读采集 | 非秘密字段采集记录；不得采集口令值 | UNKNOWN |
| C-04 | 五项与 C 阶段认证计划逐字一致 | 逐项布尔比较结果 | UNKNOWN |
| C-05 | 使用 `gcos_app` 完成一次真实认证，且未切换账号/库/主机作为 fallback | 连接结果 allowlist JSON | NOT TESTED |
| C-06 | 运行态断言 `current_user = gcos_app` 且 `current_database = gcos_mvp05_s2_test` | 只读 SELECT 结果 | NOT TESTED |
| C-07 | 连接为直连、非池化 | `is_direct=true` 与 `uses_pool=false` 断言 | NOT TESTED |
| C-08 | 认证过程不输出 password、DSN、verifier、连接对象表示、异常文本、traceback | SEC-14 静态审查 + 输出秘密扫描 | NOT TESTED |
| C-09 | 认证失败或异常时不重试、不 fallback、不改写配置 | 停止记录与 pgcode-only 输出 | NOT TESTED |
| C-10 | 全程无写操作、DDL、advisory lock、rotate、publish、resume、T-08 | 命令审计与连接只读属性 | NOT TESTED |
| C-11 | 会话已关闭，无长期会话残留 | close 断言 | NOT TESTED |
| C-12 | 证据包可复核且不含真实凭证 | 文件级 SHA 清单 + 秘密扫描 | NOT TESTED |

## 5. 十个必答问题

| # | 问题 | 回答 | 状态 |
|---|---|---|---|
| 1 | E13 的完整验收条件是什么？ | 见 §4 C-01～C-12；核心是五项配置一致、一次真实 `gcos_app` 认证、allowlist 输出、无写/无 T-08/无发布。 | INFERRED |
| 2 | 如何证明应用实际使用的连接四元组与 D-21 要求一致？ | 从应用实际部署配置只读提取 host/port/dbname/user/sslmode，与 C 阶段计划逐字比对；运行态再用 `current_user`、`current_database()` 证明两项；host/port 由配置来源与连接元数据共同证明；sslmode 只能由客户端配置证明，服务器 `ssl=off` 不能替代。 | INFERRED |
| 3 | 如何在不输出密码、不读取 verifier 的情况下完成认证验证？ | 用现有 D21-A 凭证路径在内存中交给 `psycopg2.connect(password=...)`；禁止读取 `pg_authid`/verifier；输出仅限 `auth_ok`、`pgcode`、`current_user`、`transaction_read_only` 及配置比较布尔值；禁止输出 DSN、口令长度、连接对象表示、异常文本、traceback。 | INFERRED |
| 4 | psycopg2 的 sslmode 应如何从应用实际配置中确认？ | 读取应用实际连接 URL 的 `sslmode` 查询参数或等效 `PGSSLMODE` 配置；若未显式出现，不得假定，须按已安装 libpq 的生效默认值和部署元数据进行判定，并在 C 中显式使用同一值。B 的 `prefer` 与源码测试中出现的 `disable` 不能互相替代。 | VERIFIED（冲突存在）/ UNKNOWN（实际部署值） |
| 5 | 认证成功但连接参数不一致如何判定？ | 判为 `CONFIG_MISMATCH`：认证本身成功，但 E13 不关闭；C 阶段 STOP，不得重试用另一组参数，不得把成功认证写成四元组一致证据。 | INFERRED |
| 6 | 认证失败是否允许重试？ | 同一授权/同一 op 内不允许重试；重试次数为 0。配置错误在认证前发现则 0 次尝试即 STOP；认证失败则消耗唯一一次尝试，输出 pgcode 后 STOP。再次尝试须重新取得创始人授权并新建 op。 | INFERRED |
| 7 | C 阶段是否会触及 D-24 的两次独立认证安排？ | C 是发布前预检类型的一次独立验证，不是发布后 T-08，也不属于某次 rotate 内的两次计数；但它会额外暴露一次凭证使用，必须作为独立授权事项明示。 | VERIFIED（边界）/ INFERRED（计数解释） |
| 8 | C 阶段完成后是否仍需独立授权 T-08？ | 是。T-08 仍是 D-24 `AC-28③` 的发布后独立进程认证，需要独立授权与真实发布上下文；C 不替代、不预批准 T-08。 | VERIFIED |
| 9 | 哪些证据可关闭 E13，哪些不能替代真实应用认证？ | 可关闭：C-01～C-12 全部成立。不能替代：B 的 `gcos_test_admin` 连接、角色属性查询、pg_hba 解析、RLS/FORCE 状态、历史 `28P01`、静态源码、Fake Pool 测试、离线账本。 | VERIFIED（不能替代项）/ INFERRED（关闭条件） |
| 10 | C 阶段是否存在超出 D-21～D-24、DL-01 的权限需求？ | 按草案不应新增数据库权限、不修改角色、不执行 GRANT/ALTER、不获取 advisory lock、不改服务或容器；唯一新增需求是一次独立授权的 `gcos_app` 认证与其凭证暴露风险。若需要超出，立即 STOP 并重新申请授权。 | INFERRED |

## 6. 五项配置核验方法

| 字段 | 来源 | 核验方法 | 不可接受证据 | 状态 |
|---|---|---|---|---|
| host | 应用实际部署配置/连接 URL 的 hostname | 只读提取并与 C 计划逐字比较；记录连接元数据 | 仅凭 B 的客户端地址 | INFERRED |
| port | 应用实际部署配置/连接 URL 的 port | 只读提取并与 C 计划逐字比较 | 仅凭容器映射推断 | INFERRED |
| dbname | 应用配置 + `GCOS_LOCK_DB` 常量 | 必须为 `gcos_mvp05_s2_test`；连接后断言 `current_database()` | 仅凭源码常量 | VERIFIED（常量）/ INFERRED（部署值） |
| user | 应用配置的固定 `APP_DB_USER` + 认证参数 | 必须为 `gcos_app`；连接后断言 `current_user` | 管理角色连接结果 | VERIFIED（固定值）/ UNKNOWN（运行时） |
| sslmode | URL 查询参数或 `PGSSLMODE` 等客户端配置 | 只读提取；C 端显式使用同值；记录为客户端配置项 | 服务器 `ssl=off` 或 `pg_stat_ssl.ssl=false` | VERIFIED（B 值）/ UNKNOWN（应用值） |

[VERIFIED] 当前已观察到冲突：B 的连接使用 `sslmode=prefer`，而 `test-db.config.test.ts` 的测试用例以 `sslmode=disable` 验证“合法 query parameter 不影响库名匹配”。冲突本身不说明应用实际值，必须用部署配置关闭。

## 7. 停止条件

| 场景 | 动作 | 输出 | 状态 |
|---|---|---|---|
| 无 C 阶段授权 | 在任何配置读取前 STOP | `C_NOT_AUTHORIZED` | VERIFIED |
| 冻结基线/SHA 漂移 | STOP，不修复基线 | `BASELINE_MISMATCH` | INFERRED |
| 配置来源缺失或多项互相冲突 | 认证前 STOP | `CONFIG_SOURCE_CONFLICT` | INFERRED |
| 五项任一不一致 | STOP；认证后才发现则 E13 判 `CONFIG_MISMATCH` | 各项布尔比较结果 | INFERRED |
| 认证失败 | 使用唯一一次尝试；不重试、不 fallback | 仅 `pgcode` 与停止码 `AUTH_FAIL_STOP` | INFERRED |
| 连接异常/超时 | rollback（若可用）并 close；不重试 | 仅规范化 `pgcode` 与停止码 `CONNECTION_ABNORMAL_STOP` | INFERRED |
| 出现写、DDL、advisory lock、publish、rotate、resume、T-08 迹象 | 立即 STOP | `FORBIDDEN_OPERATION_STOP` | VERIFIED |
| 任何秘密值或异常文本被输出 | 立即停止并作为安全事件处理 | `SEC14_OUTPUT_STOP` | VERIFIED |

[INFERRED] 重试预算：认证前配置检查失败为 0 次认证尝试；真实认证最多 1 次；认证后任何失败均不再重试。新授权与新 op 是再次尝试的前提。

## 8. 风险评估

| 风险 | 描述 | 控制 | 结论 | 状态 |
|---|---|---|---|---|
| R-C01 | 凭证进程内存与 OS 残留暴露 | D-21 Option A 已接受 R-42-A；禁止输出秘密；会话立即 close | 风险增加一次暴露事件，须单独授权 | VERIFIED（已接受）/ INFERRED（增量） |
| R-C02 | 认证次数增加 | C 单次 `gcos_app` 认证；不执行 T-08 | 不自动计入某次 rotate 的 D-24 两次 | INFERRED |
| R-C03 | 配置漂移导致“假通过” | 五项逐字比较；认证成功但不一致判 CONFIG_MISMATCH | 高风险，必须门禁 | INFERRED |
| R-C04 | sslmode 误判 | 从应用实际客户端配置读取；不得以服务器 ssl 状态替代 | 当前实际值 UNKNOWN | VERIFIED（冲突）/ UNKNOWN（值） |
| R-C05 | 异常输出泄露 | 仅输出 pgcode；禁止 `str(exc)`、traceback、`repr(conn)`、`conn.info.password` | 必须做输出秘密扫描 | VERIFIED（要求）/ NOT TESTED（实施） |
| R-C06 | 误触写操作或权限变化 | 只读事务、禁止 DDL/DML/GRANT/ALTER、禁止 lock | 草案级可防；实施需命令审计 | INFERRED |
| R-C07 | 误执行 T-08 或发布 | 明确命令边界；不读凭证发布路径；不调用 `run_t08` | 禁止 | VERIFIED |
| R-C08 | Docker/服务重启造成环境改变 | 草案禁止 Docker/Compose/服务重启 | 禁止 | VERIFIED |

## 9. 创始人决策事项

[INFERRED] 请创始人逐项裁决：

1. 是否授权 C 阶段执行一次独立 `gcos_app` 认证，以关闭 E13。
2. 是否确认该次认证为 D-24 两次认证之外的独立验证事件，还是明确纳入某个新 op 的认证预算；不得默认合并。
3. 是否接受该次认证带来的 R-42-A 新增暴露事件。
4. 是否指定应用实际配置来源为唯一真值（例如部署连接 URL / 环境配置），并要求 C 阶段显式使用其 `sslmode`。
5. 是否确认认证失败后重试次数为 0，再次尝试必须重新授权。
6. 是否确认 C 阶段不执行 T-08、不发布凭证、不获取 advisory lock、不写数据库。

## 10. 文件级验证

[VERIFIED] 本决策包包含五份文件：`C_STAGE_DECISION_PACKAGE.md`、`E13_ACCEPTANCE_MATRIX.csv`、`C_STAGE_RISK_REGISTER.md`、`C_STAGE_EXECUTION_DRAFT.md`、`SHA256SUMS.txt`。

[VERIFIED] `SHA256SUMS.txt` 登记前四份文件的 SHA-256，清单自身不登记；文件级复核采用按行去除 CR 的方式，避免 Windows CRLF 造成 GNU `sha256sum` 误报。

[VERIFIED] 文件级扫描初版把 `pg_authid` 目录名误判为秘密值模式；文档无误、断言有误。修正为只匹配具体口令变量赋值与 verifier 字段后，4/4 文件秘密值 0 命中、完整 64 位十六进制 0 命中。

[VERIFIED] 本轮未连接 PostgreSQL、未执行 SQL、未读取真实凭证、未执行 T-08；最终状态与任务要求一致。

## 11. 最终报告

```text
[VERIFIED] B 阶段仍为 PARTIAL。
[VERIFIED] E13 仍为 UNKNOWN。
[VERIFIED] C 阶段尚未获得授权。
[VERIFIED] 正式凭证发布尚未执行。
[VERIFIED] 本轮产出仅为决策包，不构成 C 阶段实施许可。
```
