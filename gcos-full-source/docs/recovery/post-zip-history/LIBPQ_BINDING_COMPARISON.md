# libpq 官方绑定 — 三方案对比

| 项 | 值 |
|---|---|
| 任务编号 | `GCOS-MVP05-S2-LIBPQ-BINDING-FEASIBILITY-001` |
| 对比对象 | P-1 `psycopg2-binary` / P-2 `psycopg` v3（含 libpq 绑定）/ P-3 独立 C 小程序 |
| 共同前提 | 只使用官方 `PQencryptPasswordConn`；**不自行实现 SCRAM-SHA-256** |
| 性质 | 严格静态核验 |

> 本文件只做对比，不给结论性授权。选型结论见 `GCOS_S2_LIBPQ_IMPLEMENTATION_RECOMMENDATION.md`。

---

## §1 对比维度与打分规则

### §1.1 六个维度

| 维度 | 权重 | 含义 | 判定依据 |
|---|---|---|---|
| D1 变更面 | 40% | 需新增/修改的东西有多少 | 包数、是否编译、是否系统级安装、是否触碰生产依赖树 |
| D2 可审计性 | 25% | 审计者能否在有限时间内确认"确实只调官方 API" | 调用点数量、是否生成代码、构建产物可否比对 |
| D3 供应链可控 | 15% | 版本锁定与完整性验证能力 | 能否 hash 锁定、能否免编译、内置组件版本是否可知 |
| D4 环境可落地 | 10% | 在**当前宿主**能否立即实施 | 编译器/libpq/安装目录的实测存在性 |
| D5 契约保持能力 | 5% | 能否逐字保持 `ALTER ROLE ... WITH PASSWORD ...` | 绑定是否介入 SQL 文本 |
| D6 运行期依赖 | 5% | 执行时需要多少个第三方组件在场 | 依赖包数量 |

### §1.2 打分刻度

`5` 最优 / `4` 良好 / `3` 可接受 / `2` 勉强 / `1` 差 / `0` 不可行。加权总分满分 5.00。

---

## §2 P-1 `psycopg2-binary` 2.9.13

### §2.1 身份与产物

| 项 | 值 |
|---|---|
| PyPI 版本 | `2.9.13` |
| `requires_python` | `>=3.10` |
| 依赖（`requires_dist`） | **无** |
| 目标 wheel | `psycopg2_binary-2.9.13-cp313-cp313-win_amd64.whl` |
| 字节数 | `2,767,914` |
| SHA-256 | `691da68ae5dd7c3ac77514357d35ece7b1ba8b5f3e6c92735198aa6159c355c8` |
| cp313 wheel 数（全平台） | `11` |
| sdist | `psycopg2-2.9.13.tar.gz`，SHA-256 `d36784fc2dae69523ba4b79c7d1d1b4d6e83e87836874f111262f4db940b16a6` |
| 许可证 | LGPL-3.0-or-later（含 OpenSSL 链接例外）；部分文件另可选 BSD 类许可 |

### §2.2 调用链（已核实的全部节点）

```
Python:  psycopg2.extensions.encrypt_password(password, user, scope=<conn|cursor>, algorithm="scram-sha-256")
   │      （extensions.py:56 公开导出）
   ▼
C 函数 encrypt_password()                    psycopgmodule.c
   ├─ scope 解析：cursor → cursorObject->conn；connection → 自身；其他 → TypeError    :400-412
   ├─ algorithm == "md5" → PQencryptPassword(pwd, user)                            :424-425
   ├─ 否则（含 "scram-sha-256"）：
   │     if (!conn) → ProgrammingError "requires a connection or cursor"           :434-437
   │     PQencryptPasswordConn(conn->pgconn, pwd, user,
   │                           algorithm != None ? algorithm : NULL)                :441-443
   ├─ 失败 → ProgrammingError "password encryption failed: ..."                     :455-459
   └─ PQfreemem(encrypted)                                                          :464
```

### §2.3 关键特性

| 特性 | 结论 | 标签 |
|---|---|---|
| 是否真调用官方 API | 是，`:441` | VERIFIED |
| 显式 `scram-sha-256` | 是，透传至第 4 实参 | VERIFIED |
| 复用现有连接 | 是，`scope` 接受 connection/cursor | VERIFIED |
| 加密路径额外 SQL | 无（显式算法时 libpq 不发语句） | VERIFIED |
| 返回值释放 | 绑定内 `PQfreemem` | VERIFIED |
| 是否需要编译器 | 不需要（官方："stand-alone package, not requiring a compiler or external libraries"） | VERIFIED |
| 是否需要宿主 libpq | 不需要（静态打包） | STATICALLY_SUPPORTED |
| 内置 libpq 版本 | **不可静态得知** | UNKNOWN |

### §2.4 已知缺陷（必须披露）

`psycopgmodule.c:455-459` 失败分支使用 `PQerrorMessage(conn->pgconn)`。在 md5 分支 `conn` 可为 `NULL`，将构成空指针解引用。scram 路径因 `:434-437` 已强制非空而不受影响。**对策**：调用方永不使用 `algorithm="md5"`，并在评审中把"禁用 md5 分支"写为约束。

---

## §3 P-2 `psycopg` 3.3.9（`[binary]`）

### §3.1 身份与产物

| 项 | 值 |
|---|---|
| `psycopg` | `3.3.9`，`requires_python >=3.10` |
| 纯 Python wheel | `psycopg-3.3.9-py3-none-any.whl`，`219,041` B，SHA-256 `d2d7d04a1ce6dab4f5b27316bea3b52585cafa2f2d631e5b09dd69823f5c26f6` |
| 二进制后端 wheel | `psycopg_binary-3.3.9-cp313-cp313-win_amd64.whl`，`2,907,276` B，SHA-256 `417c3fe0ac2079a82a8c72ba214a65c66c22036a5d2d8c24c77c5708a58938b9` |
| 运行期依赖（Windows/3.13） | `psycopg-binary==3.3.9`、`tzdata` |
| `psycopg-c` | 仅 `psycopg_c-3.3.9.tar.gz`（sdist，`702,497` B，SHA-256 `591fcbcb40e089235a7f096b9e887e71ccae78fd337aba198d918e33707c5e01`）→ 需编译器 |
| 许可证 | LGPL-3.0-or-later |

**要点**：`psycopg-c` 无 wheel、必须编译；但 `psycopg[binary]` 走 `psycopg-binary`，**有** cp313-win_amd64 wheel。因此 P-2 **在 Windows/3.13 上可免编译实施**——这一点必须在对比中如实承认，不能笼统说"psycopg3 要编译器"。

### §3.2 调用链

```
Python:  conn.pgconn.encrypt_password(passwd: bytes, user: bytes, algorithm: str|None)
   ▼
psycopg_c/pq/pgconn.pyx:748-764  →  生成件 psycopg_c/pq.c
   ├─ _check_supported("PQencryptPasswordConn", 100000)     pq.c:18634
   │     （libpq < 10 时抛 NotSupportedError）
   ├─ calgo = NULL; if algorithm: calgo = algorithm         pq.c:18641-18651
   ├─ out = PQencryptPasswordConn(self._pgconn_ptr,
   │            passwd, user, calgo)                        pq.c:18698
   ├─ if (!out) raise OperationalError("password encryption failed: ...")   pq.c:18796-18802
   └─ rv = bytes(out); PQfreemem(out); return rv            pq.c:18804-18806
```

### §3.3 关键特性

| 特性 | 结论 | 标签 |
|---|---|---|
| 是否真调用官方 API | 是，`pq.c:18698` | VERIFIED |
| 显式 `scram-sha-256` | 是 | VERIFIED |
| 复用现有连接 | 是（方法在 `PGconn` 上） | VERIFIED |
| 加密路径额外 SQL | 无 | VERIFIED |
| 返回值释放 | 绑定内 `PQfreemem` | VERIFIED |
| 版本门禁 | 有 `_check_supported(..., 100000)` | VERIFIED |
| 是否需要编译器 | 不需要（`[binary]`） | VERIFIED |
| 包数量 | 3 | VERIFIED |

### §3.4 相对 P-1 的额外成本

1. 需从 `Connection` 下探到 `pq.PGconn`（低层 API），API 面更宽（`pq` 模块、`PGconn` 生命周期）。
2. 三包必须严格互锁版本，任一漂移即 ABI 风险，hash 清单维护成本上升。
3. 审查对象含 **Cython 生成件**（`pq.c` 约 2.0 MB），审计者需同时确认 `.pyx` 原意与生成结果一致——比手写 C 难，但比自编程序易。
4. `tzdata` 为 Windows 必需件，属额外第三方包。

---

## §4 P-3 独立 C 小程序链接官方 libpq

### §4.1 实施所需

| 需求 | 当前宿主 | 结论 |
|---|---|---|
| C 编译器（MSVC `cl` 或 mingw `gcc`） | PATH 中均不可用 | 缺失 |
| libpq 头文件（`libpq-fe.h`） | 无 PostgreSQL 安装目录 | 缺失 |
| libpq 导入库 / `libpq.dll` | `System32\libpq.dll` 不存在 | 缺失 |
| 构建脚本与产物基线 | 需自建 | 需新增 |

### §4.2 关键特性

| 特性 | 结论 | 标签 |
|---|---|---|
| 是否真调用官方 API | 设计上必然（自写调用点） | STATICALLY_SUPPORTED |
| 显式 `scram-sha-256` | 由自写字面量决定 | STATICALLY_SUPPORTED |
| 复用现有连接 | 由自写代码决定 | STATICALLY_SUPPORTED |
| 加密路径额外 SQL | 直连即零额外语句 | VERIFIED |
| 返回值释放 | 需自写 `PQfreemem`，易漏 | STATICALLY_SUPPORTED |
| 免编译 | 否 | BLOCKED |
| 改动面 | 需系统级安装 + 自建构建基线 | BLOCKED |

### §4.3 唯一优势

**无第三方打包中间层**：调用点、参数、释放全部在一份可逐行审阅的小文件里；内置 libpq 版本完全由安装的客户端库决定，**不是 UNKNOWN**。

**该优势在当前环境不可兑现**：没有编译器与 libpq 开发件，优势只存在于纸面。

---

## §5 十问 × 三方案矩阵

| # | 问题 | P-1 psycopg2-binary | P-2 psycopg3 `[binary]` | P-3 自编 C |
|---|---|---|---|---|
| Q1 | 真调用 `PQencryptPasswordConn` | VERIFIED `:441` | VERIFIED `pq.c:18698` | STATICALLY_SUPPORTED |
| Q2 | 显式 `scram-sha-256` | VERIFIED | VERIFIED | STATICALLY_SUPPORTED |
| Q3 | 传入现有连接 | VERIFIED（scope） | VERIFIED（PGconn 方法） | STATICALLY_SUPPORTED |
| Q4 | 额外 SQL / 读 `password_encryption` | 无（须显式传算法） | 无（同上） | 无 |
| Q5 | 返回值释放 | VERIFIED `:464` | VERIFIED `pq.c:18805` | 需自写 |
| Q6 | 保持 `ALTER ROLE ... WITH PASSWORD` 契约 | VERIFIED | VERIFIED | VERIFIED |
| Q7 | 新增软件/依赖/构建工具 | 1 wheel，0 依赖，0 编译 | 3 包，0 编译 | 编译器 + libpq 开发件 |
| Q8 | 改变 GCOS 运行环境/生产依赖 | 否（独立 venv） | 否（独立 venv） | **是**（系统级安装） |
| Q9 | 供应链与版本锁定 | 单包 hash 锁定；内置 libpq 版本 UNKNOWN | 三包互锁 hash；内置 libpq 版本 UNKNOWN | 无第三方包；需自建产物基线 |
| Q10 | 改动最少 / 最易审计 | **最优** | 次优 | 最差 |

---

## §6 加权打分

| 维度（权重） | P-1 | P-2 | P-3 |
|---|---|---|---|
| D1 变更面（40%） | 5 | 4 | 1 |
| D2 可审计性（25%） | 5 | 4 | 2 |
| D3 供应链可控（15%） | 4 | 3 | 4 |
| D4 环境可落地（10%） | 5 | 5 | 0 |
| D5 契约保持（5%） | 5 | 5 | 5 |
| D6 运行期依赖（5%） | 5 | 4 | 5 |
| **加权总分（/5.00）** | **4.85** | **4.00** | **2.00** |

计算（P-1）：`5×0.40 + 5×0.25 + 4×0.15 + 5×0.10 + 5×0.05 + 5×0.05 = 2.00+1.25+0.60+0.50+0.25+0.25 = 4.85`
计算（P-2）：`4×0.40 + 4×0.25 + 3×0.15 + 5×0.10 + 5×0.05 + 4×0.05 = 1.60+1.00+0.45+0.50+0.25+0.20 = 4.00`
计算（P-3）：`1×0.40 + 2×0.25 + 4×0.15 + 0×0.10 + 5×0.05 + 5×0.05 = 0.40+0.50+0.60+0.00+0.25+0.25 = 2.00`

**排序：P-1 > P-2 > P-3。**

**打分主观性披露**：权重由本次任务目标（"最小变更、最易审计"）反推设定，不是行业标准。若把"内置 libpq 版本必须已知"的权重大幅提高，P-3 的排名会上升——但 P-3 在 D4 上是 0 分（当前不可落地），无法靠单一维度翻盘。

---

## §7 为何不选 P-2 / P-3（并非"不可用"）

### §7.1 P-2 未入选的理由（均为相对劣势，非缺陷）

1. 包数量 1 → 3，hash 清单与升级面同步扩大。
2. 必须使用 `pq.PGconn` 低层对象，API 面比单函数宽。
3. 审计对象含 Cython 生成件（`pq.c` 约 2.0 MB），确认"生成结果 ≡ `.pyx` 原意"的成本高于读一份手写 C。
4. 相对 P-1 无任何能力增益：两者最终调的是同一个 `PQencryptPasswordConn`，参数语义一致。

### §7.2 P-3 未入选的理由（含硬阻塞）

1. **硬阻塞**：无编译器、无 libpq 开发件、无 `libpq.dll` —— 不先做系统级安装就无法构建。
2. 即使补齐工具链，仍需自建"构建产物可信基线"，这类基线本身没有第三方可比对，审计并不比 P-1 更省力。
3. 唯一真实优势（libpq 版本可控）可通过 P-1 安装后读 `__libpq_version__` 部分弥补。

### §7.3 若创始人另有偏好的可用条件

| 若选择 | 必须先满足 |
|---|---|
| P-2 | 接受 3 包互锁与 `pq` 低层 API；hash 清单扩至 3 项；确认 `tzdata` 引入可接受 |
| P-3 | 先批准安装 C 工具链与 PostgreSQL 客户端开发包（改变宿主基线），并建立构建产物基线 |

---

## §8 与本对比相关的未决项

| 编号 | 项 | 影响 |
|---|---|---|
| U-1 | P-1/P-2 wheel 内置 libpq 版本 | 影响"是否含已知 CVE"的判断；安装后可立即消除 |
| U-6 | psycopg2 连接建立阶段是否发会话初始化 `SET` | 仅影响"额外语句"计数，不影响秘密暴露 |

---

## §9 与 BLK-2 的关系（重要）

三条方案生成的 SQL 文本**完全相同**：

```
ALTER ROLE gcos_app WITH PASSWORD '<SCRAM-SHA-256$4096:...>'
```

因此 §5 复核出的 `pg_stat_statements` 原始文本落盘、`pg_stat_activity` 原始文本可见，**与选哪个绑定无关**。

**含义**：绑定选型不能解决 `S2B-BLK-2`；它只能解决 `S2B-BLK-1`。`S2B-BLK-2` 必须由创始人以"接受残留风险"或"批准事务内 GUC 抑制"的方式单独处置。
