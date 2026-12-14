# CLOSURE_B1｜并发锁与代次隔离（REV3）

**归属**：`GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-DESIGN-CLOSURE-001`
**关闭对象**：第 4 轮 `F-R1-1`（无互斥）、`F-R1-2`（无代次）、`F-R1-3`（"不确定"未定义）、`F-R1-4`（锁级别未明）、`F-R1-5`（幂等表述）、`R-26`（`.tmp` 复用冲突）
**结论**：**PASS（设计成立）**，前提是 **D-16 获批准**。若 D-16 不批，本项降级为 **FAIL**，且必须关闭自动重放（见 §9.2）。

---

## 1. 为什么需要三层，而不是一层

第 4 轮三个反例的根因各不同，任何单一机制都盖不住：

| 反例 | 根因 | 单靠本机锁 | 单靠 advisory 锁 | 单靠代次 |
|---|---|---|---|---|
| A 两进程并发 → 文件/DB 不一致 | `os.replace` 到同一路径无互斥 | 挡住同机 | 挡住跨机 | **挡不住**（两代都合法递增） |
| B 陈旧 journal 重放 → 覆盖新一代 | `.tmp` 无代次归属 | **挡不住**（B 是单进程恢复） | **挡不住**（恢复任务自己也拿锁） | **唯一能挡** |
| C 跨主机 | 本机锁无效 | **无效** | 挡住 | 部分 |

**结论**：三层不是"冗余"，是**分别负责三个不同的失效面**。缺任一层都有一个反例逃逸。

---

## 2. 三层控制总览

| 层 | 机制 | 覆盖范围 | 崩溃后如何释放 | **明确不覆盖** |
|---|---|---|---|---|
| **L1** | 命名内核互斥体（`CreateMutexW`，`Global\GCOS_credgen_v1`） | 同一主机、全部会话 | 进程终止 → 内核关闭句柄 → 自动释放（无残留状态） | 跨主机；`Global\` 创建被拒时的降级路径（U-21） |
| **L2** | `pg_advisory_xact_lock(k1, k2)` | 同一集群、跨主机、跨进程 | 事务结束（COMMIT/ROLLBACK）或连接断开 → **服务端自动释放** | **COMMIT 已提交、应答丢失时锁已释放** → 不能用锁推断提交状态 |
| **L3** | DB 侧代次（`COMMENT ON ROLE`，与 `ALTER ROLE` 同事务） | 跨主机、跨进程、**跨崩溃**（持久化于 WAL + catalog） | 不释放（持久状态） | 人工绕过（不走 credgen 的 DDL）、`pg_restore` 回滚代次 |

**获取顺序固定为 L1 → L2 → L3**，且**必须先 L1 后 L2**：若先拿 DB 锁再抢本机锁，两个进程可能各自持有 DB 锁并与对方的本地资源交错，形成不必要的等待；反过来先本地后 DB，本机冲突在毫秒级失败、不占用服务端连接。

---

## 3. L1：本机进程间排他

### 3.1 为什么选内核互斥体

| 候选 | 崩溃后的状态 | 判定 |
|---|---|---|
| **命名内核互斥体**（`CreateMutexW` + `WaitForSingleObject(h, 0)`） | 句柄随进程销毁，内核自动释放 | **采用** |
| `O_CREAT \| O_EXCL` 锁文件 | 崩溃后**永久残留** → 需超时/pid 探测/人工清理，而 pid 会被复用 | 否决（引入新的猜测逻辑） |
| `msvcrt.locking` 文件锁 | 句柄关闭即释放，行为正确；但需先有锁文件，且锁文件本身要放在 `.gcos_secrets`（多一个受 ACL 保护的对象） | 备选（L1 失败时的降级） |
| 单实例探测（枚举进程名） | 可被同名进程误判；存在 TOCTOU | 否决 |

**选内核互斥体的核心理由**：它把"崩溃后清理"这件事**交给内核**，而不是交给我们的代码。凭证工具最不该拥有的东西就是"崩溃后需要人工清理的状态"。

### 3.2 命名空间：`Global\` 与 `Local\` 的取舍

- `Local\` 是**会话作用域**（同一登录会话）。同一台机器上另一个 RDP 会话或计划任务会话里的 credgen **不会被挡住**。
- `Global\` 是全机作用域，能覆盖多会话。

但 `Global\` 的创建在某些安全策略下可能被拒绝（历史上交互用户创建 `Global\` section 对象受限；互斥体通常允许，但**本轮无法验证**）。

**设计**：

```
try  CreateMutexW(NULL, FALSE, "Global\\GCOS_credgen_v1")
     if ERROR_ACCESS_DENIED → 记 degraded_local_only = true
                             → 回退 "Local\\GCOS_credgen_v1"
if WaitForSingleObject(h, 0) != WAIT_OBJECT_0  →  另一实例持锁  →  exit 2 (ALREADY_RUNNING)
```

**降级时的补偿**：`degraded_local_only = true` 时，L2 的 advisory 锁成为唯一跨会话保证 → **功能不受影响**（只是本机早失败的能力变弱）。此路径登记为 **U-21**。

### 3.3 "文件替换期间第二个任务启动"

L1 在整个 `credgen` 生命周期内持有，**不按相位释放**。理由：替换窗口（`os.replace` 前后几毫秒）正是最不该被打断的时刻；而"早失败"的代价只是运维重跑一次。

**禁止**：进入替换窗口时释放 L1 以"提高并发"。那是把反例 A 重新引入。

---

## 4. L2：PostgreSQL 事务级 advisory lock

### 4.1 为什么必须事务级

文档逐字（PG 16 §9.27.10 / Table 9.102）：

> `pg_advisory_xact_lock` ( *key* `bigint` ) → `void`
> `pg_advisory_xact_lock` ( *key1* `integer`, *key2* `integer` ) → `void`
> **Obtains an exclusive transaction-level advisory lock, waiting if necessary.**

> Locks can be taken at session level (so that they are held until released or the session ends) or at transaction level (so that they are **held until the current transaction ends; there is no provision for manual release**).

| 选择 | 崩溃后 | 判定 |
|---|---|---|
| `pg_advisory_xact_lock` | 事务结束或连接断开 → **自动释放** | **采用** |
| `pg_advisory_lock`（会话级） | 连接异常断开时由 `pg_advisory_unlock_all` 隐式释放（文档："This function is implicitly invoked at session end, even if the client disconnects ungracefully."），但**若 TCP 半开、服务端尚未感知断连**，锁会挂到 `tcp_keepalives` / 超时为止 | 否决（运维会以为"数据库卡住了"） |

### 4.2 Key 的选择

用**双 int4 形式**的可读常量，不用 `hash()`（`hash()` 跨进程不稳定，Python 的 `hash(str)` 每个进程加盐）：

```
DESIGN-CONSTANT
  k1 = 0x47434F53   -- 'GCOS' ASCII，常量，写死在代码里
  k2 = 0x00000001   -- 协议版本 1
```

**禁止**由角色名、库名、主机名派生 key。理由：一旦 key 随参数变化，两个 credgen 操作不同角色就**不会互相阻塞**——而事实上它们会写同一份 `admin.pgpass`、同一个 `ROLE-M` 连接，必须串行。**全局单 key 是正确选择**，因为整个凭证链共享同一把"钥匙"。

### 4.3 锁与提交状态的关系（必须写清，否则会被误用）

| 情形 | 锁状态 | 能否据此判断"已提交" |
|---|---|---|
| 事务进行中 | 持有 | — |
| ROLLBACK 完成 | 已释放 | **否**（与提交后不可区分） |
| COMMIT 完成、应答到达 | 已释放 | 否 |
| **COMMIT 已提交、应答丢失** | **已释放** | **否** |
| 连接被服务端 RST | 已释放 | 否 |

**因此**：L2 只解决"同时写"，**不解决"写没写成"**。后者只能由 L3 回答。这一句是 B-1 全篇最重要的一句。

---

## 5. L3：数据库侧代次

### 5.1 载体选型（任务书要求审查"是否有更合适且不修改数据库结构的方案"）

**先给结论：不存在"不修改数据库结构"的持久化代次方案。** 任何 DB 侧持久状态都必须落到某种 catalog 或表里。因此问题正确表述为：**哪一种写入的足迹最小、副作用最少、可逆。**

| 候选 | 写入对象 | 足迹 | 需要 DDL | 副作用 | 判定 |
|---|---|---|---|---|---|
| **G-a `COMMENT ON ROLE`** | `pg_shdescription`（共享 catalog，一行文本） | 一个文本字段 | **否**（无需 CREATE/ALTER 结构） | 覆盖该角色既有注释；全集群可见 | **推荐** |
| G-b `ALTER ROLE ... SET credgen.gen = 'N'` | `pg_db_role_setting` | 一条角色级 GUC | 否 | **对 ROLE-A 产生行为变化**：登录后 `SHOW ALL` 会出现该参数；`pg_dumpall` 会导出；改变"应用侧看到的会话状态" | 否决（副作用进入被测对象） |
| G-c 新建 `credgen_state` 表 | 用户表 + 权限 + RLS + 清理策略 | 一整套对象 | **是** | 违反"不改数据库结构"；且新表自身要纳入 0015 的权限治理 | 否决（除非创始人另批 DDL） |
| G-d 只存本地 journal | 无 | 零 | 否 | **对反例 B 完全无效**（跨进程不可比） | 否决 |
| G-e 读 `pg_authid.rolpassword` 的 salt 作隐式代次 | 无 | 零 | 否 | **违反 I-E5**（读验证器字节）；且 salt 无法排序 | 否决（红线） |

**为什么 G-a 足迹最小**：它不新增对象、不改角色属性、不改会话行为、不进 `pg_dump` 的单库导出（角色注释属共享对象，只在 `pg_dumpall --roles-only` 出现），且**完全可逆**（`COMMENT ON ROLE … IS NULL`）。

### 5.2 逐条回答任务书对 COMMENT 的 7 个问题

#### ① 现有 COMMENT 是否需要保留？

**需要，且必须显式处理。** 文档逐字：

> "**Only one comment string is stored for each object.** Issuing a new `COMMENT` command for the same object **replaces** the existing comment."

若直接写 `COMMENT ON ROLE gcos_app IS 'gcos-credgen:gen=7'`，会**静默销毁**任何既有说明（例如"业务应用账号，负责人：X"）。

**设计：结构化前缀 + 保留自由区**

```
DESIGN-SHAPE（不可执行）
  c := obj_description(<ROLE-A oid>, 'pg_authid')      -- 可为 NULL
  token_new := 'gcos-credgen:gen=' || (g + 1)
  free := 去掉 c 中以 'gcos-credgen:gen=' 开头的第一个 token 后剩余的文本
  COMMENT ON ROLE <ROLE-A> IS token_new || CASE WHEN free = '' THEN '' ELSE E'\n' || free END
```

- 解析必须**只认行首精确前缀** `gcos-credgen:gen=`；出现在行中/尾部的**一律不认**（防误伤）。
- token 位置固定在第一行，便于机器读取且人读也不突兀。
- **若注释已被人工改成不含 token 的文本** → 视为"代次不可读" → **不推定 gen=0**，直接转 UNKNOWN 停机（见 §5.4）。
- **若同一行出现两个 token**（人工粘贴造成）→ 视为损坏 → 停机。

#### ② 是否存在其他管理操作覆盖 COMMENT？

**存在四类，必须登记：**

| 操作 | 后果 | 缓解 |
|---|---|---|
| 人工执行 `COMMENT ON ROLE`（运维写说明） | 若未保留 token → 代次丢失 | 停机（fail-closed）；在运维手册中写明"该角色注释首行由 credgen 维护" |
| `pg_dumpall --roles-only` → 恢复 | 代次被**回滚**到导出时的值 | 见 §5.5 的"代次回退"分支：`db_gen < journal_gen` → 停机 |
| 权限梳理脚本批量 `COMMENT ON ROLE ... IS NULL` 清注释 | 代次被清空 | 同第一行；且 0015 的验收脚本**不写注释**（已核对：仅断言 `rolsuper`/成员关系） |
| 角色被 `DROP` 再 `CREATE`（重建 ROLE-A） | oid 变化、注释消失、代次归零 | 停机；且 `pg_roles.oid` 变化本身即可作为"不是同一个角色"的硬判据 |

#### ③ COMMENT 更新与 ALTER ROLE 是否在同一事务？

**是，且这正是一致性的来源。** 两者都是同一事务内的 catalog 更新，COMMIT 时原子可见。由此得到 §5.3 的判定表。

**同时必须保证顺序**：先 `ALTER ROLE`，后 `COMMENT`，再断言，最后 `COMMIT`。任一语句失败 → 整体 `ROLLBACK` → **口令与代次一起不生效**。若把 COMMENT 放在事务外，就退化成"两步无原子性"，本机制全部失效。

#### ④ 代次校验能否阻止旧任务覆盖新凭证？

**能，且是唯一能的手段。** 机制是"**读-比-写 + 串行**"：

- 读：事务开始、拿到 advisory 锁之后读 DB 代次；
- 比：与 journal 记录的代次比较，不等 → `ROLLBACK` 退出（不写任何东西）；
- 写：相等才执行 `ALTER` + `COMMENT(gen+1)`；
- 串行：advisory 锁保证"读到的值在写之前不会被另一个 credgen 改掉"。

这是一个在**单 key 全局锁 + 事务**保护下的 compare-and-set 等价物。**注意它不等于 CAS**：`ALTER ROLE` 本身仍是无条件覆盖，安全性完全来自"锁内比较"。因此**任何绕过 advisory 锁的 credgen 都会破坏这个性质** —— 必须写成硬性契约（C-B1-3）。

#### ⑤ 是否存在更合适且不修改数据库结构的方案？

见 §5.1：**不存在**。G-a 已是足迹最小值；其余候选要么需要 DDL、要么引入行为副作用、要么触碰 I-E5 红线、要么对反例 B 无效。

#### ⑥ COMMENT 的安全副作用（文档明确警告）

文档逐字：

> "There is presently no security mechanism for viewing comments: any user connected to a database can see all the comments for objects in that database. **For shared objects such as databases, roles, and tablespaces, comments are stored globally so any user connected to any database in the cluster can see all the comments for shared objects. Therefore, don't put security-critical information in comments.**"

**逐条对齐**：

| 问题 | 回答 |
|---|---|
| 代次是否机密？ | **否**。它是一个单调整数，泄露它不泄露任何口令信息 |
| 是否违反"don't put security-critical information"？ | **不违反其本意**。该警告针对**机密性**（不要把口令、令牌写进注释）。代次是**完整性**锚点，不含秘密 |
| 篡改代次的后果？ | 可让后续 credgen 误判"有别人动过"而停机 → **拒绝服务**，不是提权 |
| 篡改需要什么权限？ | 文档逐字："you must be **superuser** to comment on a superuser role, or have the **`CREATEROLE` privilege and have been granted `ADMIN OPTION` on the target role**" |
| 该权限是否高于改口令？ | **不高于**。能 `COMMENT ON ROLE` 的人（superuser，或 CREATEROLE+ADMIN OPTION）**本来就能直接 `ALTER ROLE ... PASSWORD`** → **本机制不引入任何新的攻击面** |

**这一条是本设计的关键论证**：代次放在一个"能读的人很多、能写的人与能改口令的人完全相同"的位置，是**恰好正确的**。若代次可被低权限者写，才是缺陷。

#### ⑦ 权限耦合（必须在任务书里写死）

- 现方案 credgen 以 **ROLE-M = `gcos_test_admin`（superuser，已由验收 SQL 硬断言）** 执行 → `COMMENT ON ROLE` 与四項 `SET LOCAL` 均可行。
- **若将来 D-10 收紧为非超级用户**：`ALTER ROLE ... PASSWORD` 需 `CREATEROLE`；`COMMENT ON ROLE` 需 `CREATEROLE` **且** 对目标角色有 `ADMIN OPTION`；四项 `PGC_SUSET` GUC 需 `GRANT SET ON PARAMETER`（是否可授，**UNKNOWN**，需实测）。
  → **登记为 R-33**：代次机制把 credgen 的权限下限抬高了一个 `ADMIN OPTION`。这条不构成阻断，但 D-10 若批准，必须先解这个耦合。

### 5.3 in-doubt 判定表（本设计的核心收益）

**有了 DB 侧代次，COMMIT 应答丢失不再是"不确定"——它变成可判定的。** 令 `J` = journal 记录的代次，`G` = 重连后读到的 DB 代次：

| 关系 | 含义 | 动作 | 是否自动 |
|---|---|---|---|
| `G = J` | 事务**未提交**（代次没推进） | 明文仍在 `.tmp` → **可安全重放**（这不是"盲重放"，是"确定未生效的重做"） | 是 |
| `G = J + 1` | 事务**已提交**（只有本次 ALTER 能推进它） | **不重放**。直接进入文件侧补写（P4→P5） | 是 |
| `G > J + 1` | 期间有**其他 credgen** 成功推进 | **停机**（STALE_JOURNAL） | 否 |
| `G < J` | 代次**回退**（`pg_restore`／角色重建／注释被清） | **停机**（GEN_REGRESSED） | 否 |
| `G` 不可读（无 token／多 token／权限不足／解析失败） | 失去唯一判据 | **停机**（GEN_UNREADABLE） | 否 |

> **这张表取代了第 3 轮"自动重放 1 次"的启发式。** 第 3 轮的问题是"重放一次看看"，本设计是"**先判定再动手**"。这消除了 R1 的 F-R1-3（"不确定"未定义）与 F-R1-5（幂等表述过度）。

**仍存在的残余**：`G = J` 时，理论上存在"另一个 credgen 也用同一个 J 并且失败回滚了"的巧合——但那种情况下它的写入也未生效，重放仍然正确。**唯一危险的是"另一个 credgen 用了同一个 J 且提交成功"，那必然使 `G = J+1`**，被第二行捕获。因此判定表是**完备**的。

### 5.4 代次缺失时为什么必须停机而不是"当作 0"

若代次不可读就推定为 0，则任何一次注释被清空都会让**所有**历史 journal 变成"代次 2、3、4…均大于 0"→ 全部判为 STALE → 全部停机（结果一样），**但**若恰好某份 journal 是 gen=0，就会被误判为"可以重放"→ 覆盖现行凭证。**概率低不等于后果轻**，而正确的失败方向只有一个：停。

### 5.5 代次与 oid 的双重锚定（防"角色重建"）

仅比代次挡不住"DROP ROLE + CREATE ROLE"（代次从 1 重新开始，可能与旧 journal 撞上）。因此 journal 必须同时记录 **`pg_roles.oid`**；启动时：

```
if db_oid <> journal_oid      →  exit 3 (ROLE_REBUILT)      -- 不比较名称，只比较 OID
```

依据第 2 轮 E-05 的结论：**名称只用于展示，一律用 OID 断言**。

---

## 6. 任务书列出的 7 种场景逐条裁决

| # | 场景 | 结果 | 依据 |
|---|---|---|---|
| 1 | 两个 credgen 同时执行 | 第二个在 L1 立即 `exit 2`；若绕过 L1（跨会话/跨机），则在 L2 阻塞等待；若连 L2 也被绕过（代码缺陷），L3 的比较使后者 `exit 3` | §3、§4、§5.2④ |
| 2 | COMMIT 成功但应答丢失 | 按 §5.3 判定表：`G=J+1` → 不重放，补写文件；`G=J` → 重做 | §5.3 |
| 3 | 旧 journal 被新任务恢复 | `G > J+1` 或 `oid` 不符 → `exit 3`，**不写任何东西** | §5.3、§5.5 |
| 4 | 文件替换期间第二个任务启动 | 不可能：L1 全程持有，L2 覆盖事务，替换发生在事务提交之后、L1 释放之前 | §3.3 |
| 5 | 进程崩溃后锁释放 | L1 由内核释放；L2 由服务端在事务/连接终止时释放；**L3 不释放（这正是它存在的理由）** | §2 |
| 6 | 不同主机同时操作 | L1 无效 → L2 串行化 → L3 保证后者不覆盖前者 | §2 表 |
| 7 | DB 代次与本地 journal 代次不一致 | §5.3 的四种关系各有确定动作；**没有任何一种走"猜"** | §5.3 |

---

## 7. 协议形状（伪代码，不可执行）

```
DESIGN-PSEUDOCODE  —— 非可执行
────────────────────────────────────────────────────────────────
# L1
hMutex := CreateMutexW(NULL, FALSE, "Global\\GCOS_credgen_v1")
if WaitForSingleObject(hMutex, 0) != WAIT_OBJECT_0: exit 2

# 前置：读 journal（若存在）→ 得到 J, J_oid, phase, tmp_path
# 若 journal 损坏/CRC 不符 → 走 B-3 的 CR-19 分支，不进入本流程

conn := connect(dsn_with_passfile_only)           # 见 B-5
conn.autocommit := False

BEGIN
  SELECT pg_advisory_xact_lock(:k1, :k2)          # 必须事务级

  v_oid := (SELECT oid FROM pg_roles WHERE rolname = :role_a)
  if journal_exists and v_oid <> J_oid: ROLLBACK; exit 3   # ROLE_REBUILT

  v_gen := parse_generation(obj_description(v_oid, 'pg_authid'))
  if v_gen is NULL:                ROLLBACK; exit 3        # GEN_UNREADABLE
  if journal_exists and v_gen >  J: ROLLBACK; exit 3        # STALE_JOURNAL
  if journal_exists and v_gen <  J: ROLLBACK; exit 3        # GEN_REGRESSED

  # v_gen = J  → 本次是"未生效的第一次"或"确定未提交的重做"；v_gen 为初值 → 首次 init
  SET LOCAL <四项抑制 GUC>                                  # 见 E-04
  ALTER ROLE :role_a WITH PASSWORD :verifier                # 唯一明文→验证器的注入点
  COMMENT ON ROLE :role_a IS build_comment(v_gen + 1, free_text)
  <后置断言：rolcanlogin / rolsuper=false / rolbypassrls=false ...>
COMMIT
# 到此 DB 侧完成；应答丢失时按 §5.3 用 G 判定，不做盲重放

# 文件侧（B-2）：写 .tmp → flush → fsync → os.replace → 写 journal P5(gen+1) → 清 .tmp/journal
────────────────────────────────────────────────────────────────
```

### 7.1 硬性契约（新增，编号延续第 2 轮 C-1..C-7）

| 编号 | 契约 | 违反后果 |
|---|---|---|
| **C-B1-1** | L1 必须在**任何**数据库连接建立之前获取 | 两个进程都连上库，浪费服务端连接且失去早失败 |
| **C-B1-2** | `pg_advisory_xact_lock` 必须是 `BEGIN` 之后的**第一条**语句 | 前置读可能读到未串行化的值 |
| **C-B1-3** | **禁止**任何绕过 advisory 锁的凭证写入路径（含人工 SQL） | 比较-写入的原子性失效，反例 A 复活 |
| **C-B1-4** | 代次读取必须与 `ALTER` **在同一事务、同一连接** | 读到的是过期快照（`READ COMMITTED` 下单语句快照） |
| **C-B1-5** | 代次 token 解析**只认行首精确前缀**，且**只接受唯一一个 token** | 人工注释可能被误解析 |
| **C-B1-6** | 代次不可读时**不得**推定默认值 | §5.4 |
| **C-B1-7** | journal 必须同时记录 `gen` 与 `role_oid` | §5.5 |

---

## 8. 本设计明确**不覆盖**的范围（诚实边界）

| 不覆盖 | 后果 | 归属 |
|---|---|---|
| 人工直接执行 `ALTER ROLE ... PASSWORD`（不走 credgen，不拿锁） | 代次不推进 → 下一次 credgen 认为 `G=J`，可能覆盖人工设置的口令 | **R-34**；只能靠运维规程禁止 |
| `pg_restore` 恢复旧 catalog 快照 | 代次回退 + 口令回退 → 两侧同时回退，反而自洽；但若只恢复文件不恢复库则不一致 | B-3 的 CR-16 / CR-25 |
| 两台主机各自有本机 `.tmp` 与 journal | 代次能挡住"覆盖"，但两侧文件副本可能不同 | **R-35**；设计要求"单点执行" |
| `Global\` 互斥体被拒后的跨会话保护 | 退化为仅 advisory 锁 | **U-21** |
| 代次能防"恶意"篡改 | **不能**（无签名）；但篡改者权限 ≥ 改口令权限 | §5.2⑥ |

---

## 9. 结论

### 9.1 判定表

| 核验项 | 判定 | 证据等级 |
|---|---|---|
| 三层是否覆盖三反例 | **PASS** | 设计成立（§2 表逐格） |
| L1 崩溃自动释放 | **PASS** | 内核对象语义（设计成立） |
| L2 必须事务级 | **PASS** | 官方文档逐字（`held until the current transaction ends`） |
| L3 载体唯一性与足迹最小 | **PASS** | §5.1 五候选逐项否决 |
| COMMENT 副作用可控 | **PASS** | §5.2 七问；文档权限规则逐字 |
| 代次能阻止旧任务覆盖 | **PASS** | §5.3 四关系完备性论证 |
| 代次能防角色重建误判 | **PASS** | §5.5 OID 锚定 |
| 代次防恶意篡改 | **UNKNOWN → 不承诺** | 无签名；以"权限等价"论据替代 |
| `Global\` 互斥体在本机是否可创建 | **UNKNOWN** | U-21，需运行时验证 |
| D-10 收紧后的权限耦合 | **UNKNOWN** | R-33 |

### 9.2 与 D-16 的关系

| D-16 | 本项状态 | 自动重放 |
|---|---|---|
| **批准** | **PASS**，B-1 关闭 | 允许，但**不是"盲重放"**，而是 §5.3 的判定后重做 |
| **不批** | **FAIL**，B-1 未关闭 | **禁止**。`G` 无来源 → 一切 in-doubt 转 `exit 3` 人工裁决。此时 credgen 仍可用，但每次应答丢失都要人工介入 |

> 任务书要求"不能证明安全时，不得批准自动重放"。本设计的回答是：**在 D-16 批准的前提下，"自动重放"这一说法应当作废**——因为有了代次，`G=J` 时的动作不是"重放一个不确定的结果"，而是"确认未生效后重做"。措辞的变化不是文字游戏，它对应两种不同的风险模型。

---

*本文件为 Rev3 静态设计修订。所有 SQL 为形状说明，不可执行；未连接数据库、未创建任何对象、未读取任何验证器。*
