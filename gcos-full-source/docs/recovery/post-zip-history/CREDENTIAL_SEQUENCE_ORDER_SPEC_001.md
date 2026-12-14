# 凭证生成执行顺序规格（Rev5）

**归属**：`GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-FENCING-SEQUENCE-VERIFICATION-001`
**性质**：**设计与顺序规格**，不是源码，**不可执行**。所有 SQL / 伪代码为形状说明。
**取代对象**：
- `CREDENTIAL_OPERATION_STATE_MACHINE_001.md`（Rev4，8 状态 / 五段式顺序）中**与顺序有关**的部分；
- `CLOSURE_B3_CRASH_RECOVERY_MATRIX_REV3.csv` 中 CR-08 / CR-09 的判据段（见 §7）。

**修订动机**（一句话）：Rev4 正确地证明了"这份 `.tmp` 是谁的"，但**用锁外观测值计算锁内要写的版本号**，并用一个**自证属性**（`op` 相同）冒充**可验证属性**。本文件把顺序重排，使"判断归属所依据的事实"与"写入版本号"落在同一个受保护的区间内。

---

## 1. 顺序总览（13 步）

```
P-0  目录 ACL 预检（A-1..A-7）           ← 无副作用，最早失败
P-1  环境与常量断言                      ← 无副作用
P-2  外来 journal 检测                   ← 决定"新操作"还是"需 --resume-op"
────────────────────────────────────────────────────────────
L1   本机排他互斥（Global\，失败降级 Local\ 并记 degraded_local_only）
 1   生成 op（secrets.token_hex(16)）
 2   journal 第一段：op / role_oid / verb / phase=CREATED / tmp
 3   建立 L2 会话（固定 GCOS_LOCK_DB）；断言 current_database()
 4   取 L2 锁（try + 截止时间）；pg_locks 三断言
────── 以下全部在 L2 保护下 ─────────────────────────────────
 5   **锁内**读 (G, op_db) → J := G, base_op := op_db
 6   journal 第二段：gen=J / base_op / phase=BASELINE_PINNED（fsync）
 7   生成口令 → 写 .tmp（含 op）→ flush+fsync → journal phase=SECRET_GENERATED
 8   .tmp ACL 断言（第一次，**发布前**）
 9   BEGIN → ALTER ROLE → COMMENT(v=2) → 事务内回读 COMMENT → journal(COMMITTING)+fsync → COMMIT
10   锁存活证明（pid + pg_locks 行数=1）→ 归属复核 (G,op_db)==(J+1,op)
11   AUTH 预检（新连接，精确四元组，只认 28P01）→ close()
12   os.replace → 目标 ACL 断言（第二次）→ 回读比对 → journal(PUBLISHED)+fsync
────── L2 释放边界 ─────────────────────────────────────────
13   删除 journal → pg_advisory_unlock(key) 单次 → 关闭 L2 会话 → 释放 L1
```

**与 Rev4 的三处实质差异**：

| # | Rev4 | Rev5 | 为什么 |
|---|---|---|---|
| 1 | 步骤 5 在取锁**之前**（S0） | 步骤 5 在取锁**之后** | 任务书项 1；防"代次复用"（S-07） |
| 2 | 步骤 7 在取锁之前 | 步骤 7 在取锁**之后** | 同一时刻最多一份明文；缩短明文窗口至临界区内 |
| 3 | 步骤 8（ACL）在发布**之后** | **两次**：发布前验 `.tmp`，发布后再验目标 | 发布不可回滚；ACL 必须在不可逆动作前先证明 |

---

## 2. 前置阶段（P-0..P-2）

### P-0｜目录 ACL 预检

| 项 | 规定 |
|---|---|
| 执行时机 | **在生成 op 之前**，在任何文件写入之前 |
| 对象 | `.gcos_secrets` **目录**（不是文件） |
| 判据 | `CLOSURE_B4` 的 A-1..A-7 全部成立：无 `(I)`；主体集 ⊆ {`Administrator`, `NT AUTHORITY\SYSTEM`}；不含 `Everyone`/`Users`/`Authenticated Users`/`BUILTIN\Administrators`/`NETWORK`；两主体均 `(F)` 且带 `(OI)(CI)`；Owner=`Administrator` |
| 断言方式 | 解析 `icacls` 输出时**按 SID 匹配**（`S-1-5-18` / `S-1-5-32-544` / `S-1-5-32-545`），**不按本地化名称**（`R-36`） |
| 失败 | `exit 5`；**不创建任何文件、不连数据库、不取锁** |
| 为什么必须在最前 | `.tmp` 创建时继承父目录 ACE（`B7-3`：Python 无法在创建时指定 DACL）。**父目录 ACL 是唯一控制点**——若它有错，秘密从第一个字节起就是暴露的。发布后再断言 ACL 只能"发现"，不能"阻止" |

### P-1｜环境与常量断言

| # | 断言 | 失败 |
|---|---|---|
| 1 | `"PGPASSWORD" not in os.environ` 且 `"PGPASSFILE" not in os.environ` | `exit 78`，只输出变量名 |
| 2 | `GCOS_LOCK_KEY` 与 `GCOS_LOCK_DB` 为**编译期常量**且非空（非从 env/CLI/配置读取） | `exit 78` |
| 3 | `admin.pgpass`（ROLE-M）存在、非空、单行、五字段、前四段无 `*` | `exit 2` |
| 4 | `psycopg2` 可导入且 `psycopg2.__version__` 可记录（**不记录 libpq 版本串以外的任何连接信息**） | `exit 2` |
| 5 | 目标库名 == `GCOS_LOCK_DB`（在步骤 3 连接后二次断言，见下） | `exit 78` |

### P-2｜外来 journal 检测（**Rev4 缺失**）

| 情形 | 动作 |
|---|---|
| 无 journal | 走"新操作"（步骤 1 起） |
| 有 journal 且**未**给 `--resume-op` | **`S6`，`exit 6`**。输出：`存在未完成操作 op=<journal 的 op>，phase=<…>。请人工确认后使用 --resume-op 恢复，或按 S6 勘察流程处理`。**不得自动推进，不得删除任何文件** |
| 有 journal 且给了 `--resume-op=<X>` | 执行**五项全等校验**（§6.2）。全等 → 进入"续做"分支，`op` 沿用 `X`；任一不等 → `S6`，`exit 6` |
| 有 journal 但不可解析（无 `END` / CRC 不符） | `S6`，`exit 3`，保留现场（CR-18 / CR-19） |

> **这是一条新原则（P4）**：**每次运行都生成新 op，因此启动时磁盘上的任何 journal 都是"外来的"。** 恢复不是"继续"，而是"经人工指定后继续"。

---

## 3. 锁内基线固定（步骤 5–6，Rev4 的核心缺陷所在）

### 3.1 规定

| 项 | 规定 |
|---|---|
| 读取时机 | **必须**在 L2 已证明持有之后（步骤 4 的三断言全过） |
| 读取内容 | `SELECT oid FROM pg_roles WHERE rolname = :role`（得 `role_oid`）；`SELECT obj_description(oid,'pg_authid')`（得 token） |
| 解析 | 只认行首 `gcos-credgen:v=2:gen=`；必须同时含 `gen` 与 `op`；**只接受唯一 token**；v1 视为不可读 |
| 赋值 | `J := G`，`base_op := op_db`（**这是本轮唯一的基线来源**） |
| 落盘 | journal 第二段写入 `gen=J` / `base_op` / `phase=BASELINE_PINNED`，`flush` + `fsync` |
| 与步骤 1–2 的关系 | 步骤 2 的 journal **不含** `gen` / `base_op`；只有 `op` / `role_oid` / `verb` / `phase=CREATED` / `tmp` |

### 3.2 为什么必须这样（三条论证）

**① 单调性**：若 `J` 来自锁外，则两个进程可能各自带着同一个 `J` 进入锁内，第二个把 `gen` 写成 `J+1`——**与第一个提交的值相同**。代次不再严格递增，于是：

- `T4`（`G > J+1`，"期间有多次他人推进"）失效；
- `T5`（`G < J`，"代次回退"）失效；
- `B-8.1` 交叉核验表（`G=J` / `G=J+1` / `G>J+1` / `G<J` 四分支）**整表失效**，因为它假定 `gen` 单调。

归属证明仍成立（比的是 `op`），但**"代次"这个判据被自己破坏了**。见反例 S-07。

**② 锁的目的**：L2 的意义是"让读与写落在同一不受干扰的区间"。把读放在锁外，等于承认该区间从读之后才开始——**锁保护了写，没保护读**。

**③ 可观测性**：新增 `S0.5 BASELINE_PINNED` 后，"基线已固定"成为**磁盘上可判定的相**。崩溃恢复时不再需要猜测"这一轮到底有没有读过基线"。

### 3.3 journal 第二阶段之后的完整格式（v3）

```
gcos-credgen-journal v=3
op=9f2c1d7a4b6e80315c9a2d4f7b1e6038
role_oid=16384
verb=rotate
phase=BASELINE_PINNED
tmp=app-db.env.9f2c1d7a4b6e80315c9a2d4f7b1e6038.tmp
gen=10
base_op=3a7e5c1b9d2f4068b1c3e5a7d9f20466
lock_key=<GCOS_LOCK_KEY 的十进制>
lock_db=<GCOS_LOCK_DB>
backend_pid=48212
ts=2026-11-30T14:00:00Z
END crc32=B7E1A034
```

| 新增字段 | 作用 | 参与判定 |
|---|---|---|
| `lock_key` / `lock_db` | 审计：证明本轮锁落在**哪个库**的哪把 Key 上 | 否（诊断） |
| `gen` / `base_op` | **仅在 `phase=BASELINE_PINNED` 之后存在** | 是 |

> `phase=CREATED` 的 journal **不含** `gen` / `base_op`。解析器必须按 `phase` 决定字段是否存在，**不得**把缺失字段当 0。

---

## 4. 锁的取得与证明（步骤 3–4、10）

### 4.1 固定键与固定库

| 常量 | 规定 |
|---|---|
| `GCOS_LOCK_KEY` | `bigint`，**编译期常量**，写入 D-16 批准文本（D-23）。禁止从配置/环境/CLI 读取 |
| `GCOS_LOCK_DB` | 数据库名，**编译期常量**。理由：官方文档逐字"**Advisory locks are local to each database**"——锁的作用域是**库**，不是集群 |

连接后立即断言：

```
DESIGN-SHAPE（不可执行）
  assert query("SELECT current_database()") == GCOS_LOCK_DB   else exit 78
```

**跨主机部署契约**：所有执行端必须使用**相同的 `GCOS_LOCK_DB` 与 `GCOS_LOCK_KEY`**。这是部署说明书里的一行硬性要求，不是可选配置。

### 4.2 取锁（有界）

```
DESIGN-SHAPE（不可执行）
  deadline := now() + LOCK_WAIT_BUDGET        # 建议 30 s，硬上限
  loop:
      ok := query("SELECT pg_try_advisory_lock(%s)", GCOS_LOCK_KEY)
      if ok: break
      if now() > deadline: exit 7              # RECOVERY_REQUIRED
      sleep(500ms)
```

| 规定 | 理由 |
|---|---|
| 用 `pg_try_advisory_lock`，**不用** `pg_advisory_lock` | 后者"waiting if necessary"＝无界等待；操作员会以杀后端来"解决"，从而复活 K-02 |
| 冗余保险：同一会话 `SET lock_timeout` | 文档："Abort any statement that waits longer than the specified amount of time while attempting to acquire a lock on a table, index, row, or **other database object**"；"A value of zero (**the default**) disables the timeout"。文档未就 advisory lock 单独逐字确认 ⇒ 主控制是 try，`lock_timeout` 仅冗余（**L-D 实施后验证**） |
| 超时输出 | 只输出持锁者 `pid` 与 `database`（`pg_locks` 只读查询），**不输出任何秘密**；提示"不得终止该后端" |
| 禁止 | `pg_terminate_backend` / `pg_cancel_backend` 作用于持锁会话；代他人 `pg_advisory_unlock`；以 `pg_advisory_unlock_all()` 作清理 |

### 4.3 三断言（步骤 4 之后立即执行，步骤 10 再执行一次）

```
DESIGN-SHAPE（不可执行）
  -- A1 会话身份
  assert query("SELECT pg_backend_pid()") == recorded_pid
  -- A2 锁确实由本会话持有
  rows := query("""
      SELECT count(*) FROM pg_locks
       WHERE locktype='advisory' AND pid=pg_backend_pid()
         AND database=(SELECT oid FROM pg_database WHERE datname=current_database())
         AND granted
         AND ((classid::bigint<<32)|objid::bigint) = %s
  """, GCOS_LOCK_KEY)
  assert rows == 1                     # 恰好 1 行
  -- A3 取锁计数
  assert lock_acquire_count == 1
```

| 断言 | 挡什么 | 依据 |
|---|---|---|
| **A1** | 连接被重建（会话级锁属会话不属进程，重连后不带锁） | 逐字："Once acquired at session level, an advisory lock is held until explicitly released **or the session ends**" |
| **A2** | pid 不变但锁已释放（错误路径调用过 `pg_advisory_unlock`） | 见下 |
| **A3** | **计数式重入**：逐字"A lock can be acquired multiple times by its owning process; for each completed lock request there must be a corresponding unlock request before the lock is actually released"，且"If a session already holds a given advisory lock, additional requests by it **will always succeed, even if other sessions are awaiting the lock**" ⇒ **取锁返回成功不构成独占证据** | §13.3.5 |

**A2 的必要性**：`pg_backend_pid()` 只能证明"**会话还在**"，不能证明"**锁还在**"。二者在实践中会分离：只要有一条错误路径调用了 `pg_advisory_unlock`（或 `unlock_all`），pid 保持不变而锁已释放，A1 会假通过。**A2 是唯一能证明"锁仍持有"的断言。**

> **诚实边界**：A1+A2+A3 能证明"**本会话**持有该 Key 的锁"，**不能**证明"**没有别的会话**在别的库持有同名 Key"（库级隔离，`R-45`）。后者只能靠 §4.1 的常量契约与 §4.4 的审计发现。

### 4.4 检测性控制（不能预防，但可发现）

轮换完成后可执行一次只读审计：

```
DESIGN-SHAPE（不可执行）
  SELECT database, pid, granted FROM pg_locks
   WHERE locktype='advisory'
     AND ((classid::bigint<<32)|objid::bigint) = <GCOS_LOCK_KEY>
```

预期：**0 行**（正常结束时锁已释放）。若非 0，说明有并发或泄漏 → 触发 S6 勘察。**这个查询会列出所有库的持锁者**，正是发现"跨库同 Key"（S-01）的手段。

---

## 5. 提交与发布（步骤 9–12）

### 5.1 步骤 9：同事务写入与事务内自校验

```
DESIGN-SHAPE（不可执行）
  BEGIN
  ALTER ROLE <ROLE-A> PASSWORD :candidate        -- 候选值来自进程内存
  COMMENT ON ROLE <ROLE-A> IS 'gcos-credgen:v=2:gen=<J+1>:op=<op>'
  -- 事务内回读（Rev4 缺失）
  assert query("SELECT obj_description(oid,'pg_authid') FROM pg_roles WHERE oid=<role_oid>")
         == 'gcos-credgen:v=2:gen=<J+1>:op=<op>'
  -- 先落地"我要提交"的意图
  journal_write(phase=COMMITTING); flush(); fsync()
  COMMIT
```

| 规定 | 理由 |
|---|---|
| `COMMENT` 必须与 `ALTER` **同事务** | 否则出现"(gen 新、op 旧)"的可观测态，与人工改注释不可区分（D16-b） |
| **事务内回读 `COMMENT`** | 这是唯一能在"发送 COMMIT 之前"确认 token 写对了的手段。Rev4 没有这一步：若 `COMMENT` 因权限问题静默失败（例如 `CREATEROLE` 但无 `ADMIN OPTION`），Rev4 会在提交后才发现——而那时已经不可回滚 |
| `phase=COMMITTING` 必须在**发送 `COMMIT` 之前** fsync | 否则"已提交但应答丢失"与"根本没执行 DDL"在磁盘上**完全同形**（P3） |

### 5.2 步骤 10：发布前两关

| 关卡 | 动作 | 失败 |
|---|---|---|
| **锁存活** | 重复 §4.3 的 A1+A2+A3 | `S6`，`exit 6` |
| **归属复核** | 再读 `(G, op_db)`，要求 `G = J+1` **且** `op_db = op`（**两段同时**） | 按 S2 判定表分支（T3 → `S7`；余 → `S6`） |

### 5.3 步骤 11：AUTH 预检

| 项 | 规定 |
|---|---|
| 连接 | **新建连接**，不得复用 L2 会话 |
| 四元组 | `host` / `port` / `dbname` / `user` **逐字指定**，与应用的连接参数**完全一致**；`sslmode` 亦须一致 |
| 口令投递 | 按 **D-21** 裁决结果（见主报告 §12.2；建议方案①） |
| 成功判据 | 连接成功 + `SELECT current_user` == ROLE-A + `SELECT transaction_read_only` 记录 |
| 失败判据 | **只有 SQLSTATE `28P01`** 判"口令不匹配" → `S6`，`exit 6`，**不发布、不删除、不重试** |
| 其他错误 | 一律 `S6`（含 `28000` `pg_hba` / `53300` 连接数 / 超时 / TLS / DNS）。**归因必须写明"判据不可得"而非"口令错误"** |
| 输出边界 | 只允许 `exc.pgcode`。**禁止** `str(exc)` / `exc.pgerror` / `traceback` / `conn.info` / `repr(conn)` |
| 关闭 | `close()` 必须在步骤 12 **之前**完成，以缩短明文驻留 |
| 前置条件 | `pg_hba` 允许 credgen 主机登录 ROLE-A/`GCOS_LOCK_DB`（`R-43`）；ROLE-A 有至少 1 个空闲连接配额（`R-44`） |

### 5.4 步骤 12：发布（不可逆）

| 顺序 | 动作 | 说明 |
|---|---|---|
| 1 | `os.replace(tmp, target)` | 同卷、同目录；`.tmp` 的 SD 随之携带到目标（`MoveFileExW` 跨卷不搬 SD 的反证） |
| 2 | 目标 ACL 断言（第二次） | 与步骤 8 的第一次**都**必须做：第一次证明"将要发布的文件是安全的"，第二次证明"发布后仍然是安全的" |
| 3 | 回读比对 | 读回目标文件内容，与进程内明文比对。**注意**：这只证明"文件当前内容 = 我们写的内容"，**不证明断电后一致**（`B-9.4`）。比对结果**不得记录任何指纹**（禁止哈希，`B-9.3`） |
| 4 | `journal_write(phase=PUBLISHED)`; `flush()`; `fsync()` | 即 P5 |

**为什么 ACL 必须做两次**：`os.replace` 之后**不可回滚**——没有"取消发布"这个动作。若只在发布后断言，失败时秘密已经以错误 ACL 落位，剩下的选择只有"接受"或"删除"（而删除会销毁唯一明文副本，落入 K-04）。**在不可逆动作之前先证明，是唯一有效的次序。**

---

## 6. 恢复（`--resume-op`）

### 6.1 为什么恢复必须显式指定 op

崩溃后，磁盘上留下 `journal(op=op_A, phase=…)`。下一个启动的进程读到它，**只能得到"journal 说它是 op_A"**——而这句话是 journal 自己写的。**"我是 op_A"是一个自证属性，不是可验证属性。** 崩溃后原进程已不存在，没有任何东西能证明继承者与 op_A 的关系。

因此两种设计只能选一个：

| 设计 | 后果 |
|---|---|
| 自动续做（Rev4 的 `S3 自动恢复=是` ＋ `CR-09 founder_required=否`） | 任何"重跑"都会自动完成前任的发布 ⇒ **等于默认批准 D-19**；且任务书项 6 明文禁止"另一个操作发布前一个操作的 `.tmp`" |
| **显式指定（本规格）** | 人的动作（读 journal、抄一个 32 位十六进制串、判断"这是我要恢复的那次"）恰好就是机器不能自证的那件事。**用人的签字替代不可验证的自证** |

### 6.2 五项全等校验

`credgen resume --op=<X>` 只有在下列**五项全部成立**时才允许进入发布分支：

| # | 条件 | 来源 |
|---|---|---|
| 1 | `X` == journal 的 `op` | journal |
| 2 | `X` == journal 的 `tmp` 字段中解析出的 op | journal |
| 3 | `X` == 磁盘上实际存在的 `.tmp` 文件名中的 op | 文件系统 |
| 4 | `X` == DB 的 `op_db` | 数据库（锁内读取） |
| 5 | `G` == `J + 1` | 数据库 + journal |

任一不等 → `S6`，`exit 6`。**`resume` 本身是一次高权操作，必须留痕**（`R-47`）：记录 `op`、操作者、时间、五项校验的布尔结果（**不记录任何秘密**）。

### 6.3 `resume` 允许与禁止的动作

| 允许 | 禁止 |
|---|---|
| 从 `phase=COMMITTING` 或 `DB_COMMITTED` 续做：锁存活 → 归属复核 → 预检 → 发布 → P5 → 清理 | 重新执行 DDL；重新生成口令；删除 `.tmp`；发布与 `X` 不符的任何文件；在五项校验未全过时做任何写动作 |

---

## 7. 状态机修订（8 → 9 状态）

| 状态 | 数据库可观察 | journal 相位 | `.tmp` | 自动 | 需人工 |
|---|---|---|---|---|---|
| S0 `CREATED` | **未读**（禁止声明基线） | `CREATED`（**无** `gen`/`base_op`） | 必须不存在 | 是 | 否 |
| **S0.5 `BASELINE_PINNED`（新增）** | `(J, base_op)`，**且已证明在锁内读到** | `BASELINE_PINNED` | 必须不存在 | 是 | 否 |
| S1 `SECRET_GENERATED` | `(J, base_op)`（锁内复核） | `SECRET_GENERATED` | 存在，归属本 op | 是 | 否 |
| S2 `COMMITTING` | 未知（in-doubt） | `COMMITTING`（发 COMMIT 前已 fsync） | 存在，**唯一副本** | 条件性 | 视 T1–T7 |
| S3 `DB_COMMITTED` | `(J+1, op)` | `COMMITTED` | 存在 | **否（Rev4 为"是"）** | **是**（`--resume-op`） |
| S4 `FILE_PUBLISHED` | `(J+1, op)` | `PUBLISHED` | 已不存在 | 是（仅清理） | 否 |
| S5 `COMPLETED` | `(J+1, op)` | 无 | 无 | — | 否 |
| S6 `RECOVERY_REQUIRED` | 不可解释 | 任意 | 任意 | 否 | 是 |
| S7 `ABORTED` | `(J, base_op)` | `ABORTED` | 由本 op 删除 | 是 | 否 |

**三处相对 Rev4 的改动**：

| 改动 | Rev4 | Rev5 | 理由 |
|---|---|---|---|
| 新增 `S0.5` | 无 | 有 | 让"基线已固定"成为可判定的相（项 1） |
| S0 的"数据库可观察证据" | `(J, base_op)` | **未读** | S0 时尚未连库，**不得声明**任何 DB 观察（项 1） |
| **S3 的自动恢复** | **是** | **否** | 自证属性不可验证；改为 `--resume-op`（项 6 / D-19 / C-6-1） |

---

## 8. 禁止顺序（逐条给后果）

| # | 禁止 | 后果 |
|---|---|---|
| **O-1** | 先读 `gen` 再取锁，并用该值算 `J+1` | **代次复用** → 单调性丧失 → T4/T5 与 B-8.1 整表失效（S-07） |
| **O-2** | 先发布再预检 | `R-37` 回归：伪造注释可诱导发布错误凭证，且已上线 |
| **O-3** | `COMMITTING` 未 fsync 就发 `COMMIT` | in-doubt 与"未执行 DDL"同形 → 后继者删掉唯一明文 |
| **O-4** | 用事务级 `pg_advisory_xact_lock` | 不覆盖 `COMMIT` 之后的发布窗口 |
| **O-5** | `replace` 前不验 `.tmp` 的 ACL | 发布不可逆；ACL 错时只剩"接受"或"销毁唯一副本" |
| **O-6** | 未验锁存活就 `replace` | 新会话不带锁，发布失去独占 |
| **O-7** | 预检连接未 `close()` 就 `replace` | 明文驻留延长到发布之后 |
| **O-8** | 释放 L2 早于写 P5 | 窗口打开：另一个 credgen 可在你写 P5 前推进基线 |
| **O-9** | 事务内不回读 `COMMENT` | `COMMENT` 权限不足时静默失败，提交后不可回滚 |
| **O-10** | 用 `.tmp` 固定名（不含 op） | 归属只能靠 journal 单点；journal 一丢即成无主明文 |
| **O-11** | 在 `S6` 中"清理"锁（`unlock` / `unlock_all`（他人） / `terminate_backend`） | 抢锁 → 两会话同时"独占" → 复活 K-02 |
| **O-12** | 自动续做前任 journal | 默认批准 D-19；违反"另一操作不得发布前一操作的 `.tmp`" |

---

## 9. 本规格未解决的问题（如实保留）

| # | 未解决 | 性质 |
|---|---|---|
| 1 | 预检的候选口令投递方式 | **待 D-21 裁决**。裁决前本规格的步骤 11 无实现路径 |
| 2 | `pg_hba` 是否允许 credgen 主机登录 ROLE-A | **部署前置条件**（`R-43`），本轮禁止连库，无法核实 |
| 3 | ROLE-A 连接配额是否可用 | 同上（`R-44`） |
| 4 | 会话锁在 TCP 半开时的服务端释放时机 | `U-22`，**UNKNOWN 保留**。有界等待消除了"无限挂起"，但**不能**消除"无法确定他人是否已停止" |
| 5 | `lock_timeout` 是否覆盖 advisory lock 等待 | **L-D**（文档未逐字确认），实施后验证 |
| 6 | 库级隔离的绕过（跨库同 Key） | **不能结构性消除**（`R-45`），只能靠常量契约 + 审计发现 |
| 7 | NTFS 目录项断电极性 | `D-3` = **UNKNOWN**（沿用 `CLOSURE_B2`），本规格未改变它 |

---

*本文件为 Rev5 顺序规格。所有 SQL / 伪代码为形状说明，**不可执行**；未包含任何秘密值。*
