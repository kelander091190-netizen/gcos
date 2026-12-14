# GCOS MVP-05 S2 — Credgen PostgreSQL 下一阶段就绪评估

- 任务编号：`GCOS-MVP05-S2-CREDGEN-POSTGRES-READINESS-ASSESSMENT-001`
- 任务性质：**AUTHORIZED READ-ONLY ENVIRONMENT READINESS ASSESSMENT**
- 评估对象：基于 PIR005 `INDEPENDENT AUDIT PASS` 后，进入 Credgen 真实 PostgreSQL 验证所需的环境前置条件
- 评估目录：`docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDGEN_PG_READINESS_20261201_012038/`
- 收尾备份状态：见同目录 `BACKUP_CLOSURE_NOTE.md`

---

## §1 唯一结论

```text
POSTGRES READINESS: BLOCKED
TASK STATUS: PASS
```

本评估任务本身已按只读边界完成，故 `TASK STATUS: PASS`。但下一阶段真实 PostgreSQL 验证**不具备进入条件**，故 `POSTGRES READINESS: BLOCKED`。

阻断理由如下：

1. **psycopg2 缺失，且本轮禁止安装**：当前工作区 Python `3.13.14` 与备用 Python `3.12.10` 均返回 `psycopg2_spec=MISSING`。D-21 Option A 的真实 adapter 路径无法进入。
2. **R-43 / R-44 未完成当前运行环境验证**：D-21 创始人签署明确写明“R-43、R-44 及决策包规定的其他前置条件必须在实施前逐项验证。任何前置条件未满足，均不得实施。”现有证据仅为历史 `pg_hba` 与角色属性记录，本轮未连接数据库，不能升级为当前 PASS。
3. **当前数据库身份与权限状态 UNKNOWN**：历史证据显示目标库与容器、角色属性、管理身份曾存在，但历史 `gcos_app` 认证曾返回 `28P01`，高置信根因为库内验证器与配置口令不同步；本轮未验证当前状态，不得推断已修复。
4. **D-21 签署明确不构成 D-24 批准**：D-21 §2.8 依赖条件包含“D-24 同时被批准为两次认证”。本轮未找到可核验的 D-24 正式独立签署记录，因此该前置条件未关闭。
5. **4d/U-23、7g、真实 T-08 仍为环境 UNKNOWN**：源码与离线测试覆盖不能替代直连拓扑、`repr(conn)` 实际输出与独立进程真实认证验证。

`PIR005 INDEPENDENT AUDIT PASS` 仅关闭 A-P4-01 / A-P4-02 的硬崩溃恢复代码缺陷；它没有、也不会自动关闭上述环境前置条件。

---

## §2 本轮边界与实际执行

### 2.1 明确允许并执行

- 读取源码、文档、历史报告、签署证据与配置元数据的非敏感字段；
- 独立计算 SHA-256；
- 仅以 `importlib.util.find_spec()` 检查 Python 是否可识别 `psycopg2`；
- 新增本任务的边界声明、静态证据、环境探针、矩阵、报告与 SHA 清单；
- 按永久备份制度执行收尾备份。

### 2.2 明确禁止且未执行

```text
DATABASE CONNECTION PERFORMED: NO
SQL / MIGRATION EXECUTED: NO
SOURCE CODE MODIFIED: NO
CREDENTIALS MODIFIED: NO
```

具体包括：未执行 `connect()`；未执行 `SELECT`/`SHOW`/`ALTER`/`GRANT`/`REVOKE`/`SET`；未执行 Migration、G12、CART-T1 或 T1–T12；未读取真实口令、SCRAM verifier、DSN 或环境变量秘密；未安装/升级/卸载依赖；未启动或停止 PostgreSQL/Docker；未修改 Credgen 源码；未修改 D-21～D-24、DL-01、保护脚本或其他冻结决策；未执行真实凭证发布或生产操作。

---

## §3 证据基线与 SHA-256

以下 SHA 由本轮独立重算。完整新增文件清单见 `READINESS_SHA256_FINAL.csv`。

| 证据 | SHA-256 | 本轮用途 |
|---|---|---|
| `scripts/credgen/production_adapter.py` | `b96fd01f8a62efb1b3e56bd8b31ef64877609881ed5e243d31d1feee194ed938` | D-21 Option A 静态实现；固定库名；`psycopg2.connect(password=...)` |
| `scripts/credgen/credgen.py` | `688e71a5928847de3ada5bdeebcd55b2d7effc2896ed6e01a19e74f29c028d6b` | `connect_direct()`、四元组/直连/库身份断言 |
| `scripts/credgen/t08_auth_gate.py` | `135275bbd51dd90bd8aa995a547f4778dcd937cf9257bfb33909bd5b30ac894b` | T-08 独立入口静态连接路径 |
| `GCOS_MVP05_S2_D21_FOUNDER_SIGNED_CONTENT_20261130.txt` | `65e639ac23d4a29587a92ade72e5abf148560f961765eb1e1e1e145520eafe38` | D-21 正式签署；R-43/R-44 前置条件；D-24 不视为批准 |
| `GCOS_MVP05_S2_D21_FOUNDER_SIGNATURE_REGISTRATION_REPORT.md` | 见最终 SHA 清单 | 七项签署要素核验与登记 |
| `GCOS_MVP05_S2_D21_D24_READINESS_CLOSURE_REPORT.md` | `bf6b298fa08b1ea518dc176bb7e0a64c38ba9c07232297d103284eae9c08410b` | R-43/R-44 历史未验证结论 |
| `GCOS_MVP05_S2_CREDGEN_NEXT_ENVIRONMENT_TASKS.md` | `c8b8c2eccfb9c971f7ee92c8f0a5fa4c5472091f9d7a8e5bbf97bc3bd11967b8` | E1～E7 环境任务定义 |
| `GCOS_MVP05_S2_GCOS_APP_AUTH_ROOT_CAUSE_READONLY_REPORT.md` | `9116fb65bd9ad3992ce7f18a5e67741c1a3436bbaf4b45e528a398cc1396bb00` | `gcos_app` 历史 `28P01`、角色属性、pg_hba 证据 |
| `PIR005_INDEPENDENT_AUDIT_REPORT.md` | `40c8bfe805e41f17b73a38de51fef8b71646f6680930ce9c9528bbfabfc51a6a` | PIR005 PASS；硬崩溃恢复缺陷关闭 |
| `GCOS_MVP05_S2_CREDGEN_SOURCE_IMPLEMENTATION_REPORT.md` | `8e815fecf939a04f931d8be504dbf0ae38da512bf23c018508af1d328f40278b` | 源码实现边界与后续环境任务 |
| `TASK_BOUNDARY.txt` | `523e491f1405d98a9526a74837c30f4af2659a471c981201766ed1ce4cbe1548` | 本轮只读边界 |
| `ENVIRONMENT_PROBE.txt` | `d0604f2839e971c37747be1ab619c5c43d61c49a6e458c21adc0e5ecade54ac3` | Python/psycopg2 只读探针 |
| `STATIC_SOURCE_EVIDENCE.txt` | 见最终 SHA 清单 | 源码/文档逐字摘录与静态结论 |

---

## §4 D-21 实施前置条件评估

### 4.1 已静态关闭的部分

- **决策签署**：D-21 独立签署证据完整，七项要素齐备，Option A、R-42-A、SEC-14、R-43/R-44 前置条件、D-24 独立性均已写入。
- **源码实现**：`production_adapter.py`、`credgen.py`、`t08_auth_gate.py` 均使用固定 `GCOS_LOCK_DB="gcos_mvp05_s2_test"`，连接调用使用 `password=...`，并拒绝 pool、断言当前库与 OID。
- **恢复代码缺陷**：PIR005 已确认 A-P4-01 / A-P4-02 关闭；18 项负向探针全部 PASS。
- **SEC-14 代码层**：异常仅允许安全 pgcode；T-08 使用 `SafeArgumentParser`；SEC-14 静态规则与离线负向测试存在。

以上均为**静态/离线证据**，不得表述为真实数据库连接或真实认证验证。

### 4.2 未关闭的 D-21 条件

| D-21 §2.8 条件 | 状态 | 判定 |
|---|---|---|
| 1. pg_hba 允许 credgen 主机以 SCRAM 登录 ROLE-A 并连到 GCOS_LOCK_DB（R-43） | UNKNOWN | 历史规则不能证明当前 credgen 主机源地址和当前角色/库映射；本轮未连接数据库 |
| 2. ROLE-A 至少 1 个空闲连接配额（R-44） | UNKNOWN | 历史 `rolconnlimit=-1` 不能直接证明当前额度与当前会话数 |
| 3. 预检与应用四元组完全一致 | UNKNOWN | 源码强制库名与参数校验，但未对照当前部署配置与 sslmode |
| 4. D-24 同时批准为两次认证 | BLOCKED | D-21 签署明确“不构成 D-24 批准”；未找到 D-24 正式独立签署记录 |

因此，即使源码与离线测试已就绪，D-21 自身的实施前置条件仍未闭合。

---

## §5 R-43 / R-44 专项评估

### 5.1 R-43（高）

历史只读诊断证据显示：

- 目标实例曾有 7 条 `pg_hba` 规则，6 条 `trust`，唯一 `scram-sha-256` 规则覆盖 `all` 数据库 / `all` 用户 / `all` 地址；
- 历史 `gcos_app` 认证曾返回 `28P01`，由规则逻辑可推出当时实际命中了 SCRAM 规则；
- 由于 Docker NAT 使宿主连接源地址呈现为网桥网关，`127.0.0.1/32 trust` 规则未命中。

这些证据能说明“历史上存在 SCRAM 路径”，但**不能说明当前 credgen 主机、当前源地址、当前 ROLE-A 与当前 `gcos_mvp05_s2_test` 的组合可达**。R-43 当前状态为：

```text
R-43: UNKNOWN
```

关闭条件：在单独授权下，只读检查当前 `pg_hba_file_rules`、当前连接来源表示、当前角色/库匹配路径；不得修改 `pg_hba`，不得把历史规则表冒充当前验证。

### 5.2 R-44（中）

历史只读诊断证据显示：

- `gcos_app.rolconnlimit=-1`；
- `rolvaliduntil IS NULL`；
- `rolcanlogin=true`；
- 当时不受连接数限制。

但当前 ROLE-A 身份、当前 `CONNECTION LIMIT` 与当前活动连接数均未读取。R-44 当前状态为：

```text
R-44: UNKNOWN
```

关闭条件：在单独授权下，只读查询当前 ROLE-A 的 `rolconnlimit` 与当前连接数，证明至少 1 个空闲配额；不得 `ALTER ROLE`，不得用历史 `-1` 直接代替当前证明。

---

## §6 测试数据库身份与权限评估

### 6.1 历史身份证据（非当前验证）

历史证据指向：

- 容器：`gcos-mvp05-s2-pg16-test`
- 镜像：`postgres:16.6`
- 目标库：`gcos_mvp05_s2_test`
- 管理身份：`gcos_test_admin`
- 应用角色：`gcos_app`
- 发布端口：`127.0.0.1:55432`
- 历史角色属性：`rolcanlogin=true`、`rolsuper=false`、`rolbypassrls=false`、`rolconnlimit=-1`、`rolvaliduntil IS NULL`
- 历史认证结果：`gcos_app` 曾 `28P01`，高置信根因为库内验证器与配置口令不同步

### 6.2 当前判定

```text
DATABASE IDENTITY: UNKNOWN
ROLE PRIVILEGES / AUTHENTICATION: UNKNOWN
```

原因：本轮未连接数据库、未执行 Docker 只读检查、未查询当前角色目录，且任务书禁止真实认证。历史 `28P01` 不能被解释为当前密码正确；历史管理角色权限也不能被解释为当前 credgen 执行角色权限。

---

## §7 前置条件矩阵摘要

完整逐项矩阵见 `PREREQUISITE_MATRIX.csv`。汇总如下：

| 类别 | READY | BLOCKED | UNKNOWN |
|---|---:|---:|---:|
| D-21 决策/源码/离线恢复 | 4 | 0 | 0 |
| 依赖与真实 adapter | 0 | 2 | 0 |
| R-43 / R-44 / 数据库身份 / 四元组 | 0 | 0 | 5 |
| 直连拓扑、repr(conn)、T-08 | 0 | 0 | 3 |
| 相关决策记录（D-24 / D-23） | 0 | 1 | 1 |
| **合计** | **4** | **3** | **9** |

判定规则：

- `READY` 仅表示对应项在本轮边界内已有充分静态/离线证据；
- `UNKNOWN` 不降级为 PASS；
- `BLOCKED` 表示已确认缺失或明确前置未满足；
- 任一核心 `BLOCKED` 存在，整体即为 `BLOCKED`。

---

## §8 缺失证据与后续授权需求

进入下一阶段前，至少需要补齐：

1. **隔离环境依赖授权**：安装并记录 psycopg2 版本；不得在本任务中自动安装。
2. **R-43 只读验证授权**：当前 `pg_hba` 路径、credgen 主机源地址、ROLE-A/库映射；禁止修改 `pg_hba`。
3. **R-44 只读验证授权**：当前 `CONNECTION LIMIT` 与当前连接数；禁止 `ALTER ROLE`。
4. **数据库身份只读核验授权**：当前容器/库/版本/连接身份；不得执行 SQL 写入或真实凭证操作。
5. **4d/U-23 拓扑验证授权**：证明直连、无 pgbouncer/事务级池。
6. **7g 专项授权**：真实 `repr(conn)` 输出安全判定。
7. **真实 T-08 环境授权**：独立进程真实认证与认证计数；禁止伪造或由 credgen 内部调用替代。
8. **D-24 独立签署/书面确认**：确认两次认证的接受状态；D-21 签署不能替代。
9. **D-23 决策记录闭合证据**：如创始人已另行签署或授权登记，需提供可核验文件后再评估；本轮不修改冻结主档。

---

## §9 停止声明与最终汇报

本评估已完成全部授权范围内的只读检查。未连接 PostgreSQL，未执行 SQL/Migration，未安装依赖，未修改源码或凭证，未修改冻结决策文件。静态证据未被表述为真实数据库连接验证。

```text
TASK STATUS: PASS
POSTGRES READINESS: BLOCKED
DATABASE CONNECTION PERFORMED: NO
SQL / MIGRATION EXECUTED: NO
SOURCE CODE MODIFIED: NO
CREDENTIALS MODIFIED: NO
BACKUP STATUS: SEE BACKUP_CLOSURE_NOTE.md
```
