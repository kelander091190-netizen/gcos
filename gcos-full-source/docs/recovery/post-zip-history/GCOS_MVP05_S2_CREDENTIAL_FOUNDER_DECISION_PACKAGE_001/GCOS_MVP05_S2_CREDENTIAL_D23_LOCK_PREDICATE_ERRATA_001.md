# D-23 勘误：Advisory Lock 核验表达式（ERRATA-001）

**任务编号**：`GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-D23-LOCK-PREDICATE-ERRATA-001`
**任务性质**：AUTHORIZED **READ-ONLY** DESIGN ERRATA（**不授予任何实施权限**）
**勘误对象**：`GCOS_MVP05_S2_CREDENTIAL_FOUNDER_DECISION_PACKAGE_001.md` §4.2 第 6 项（D-23 八项规定之一）
**勘误性质**：**实质技术错误**，不是措辞问题
**状态**：

> ## **D23 PREDICATE ERRATA COMPLETE — PENDING FOUNDER SIGNATURE**

---

## 0. 一句话结论

原表达式

```sql
((classid::bigint << 32) | objid::bigint) = <GCOS_LOCK_KEY>
```

存在**三个缺陷**：

| # | 缺陷 | 后果 |
|---|---|---|
| **E-1** | **缺少 `objsubid = 1`** | 会把"两 int 形式的锁"误认为"我们的 bigint 锁" → **假通过** |
| **E-2** | 依赖 `int8` 左移溢出（符号位进一） | 对高位为 1 的 Key（负数）虽在实践中可得正确值，但**依赖 C 有符号溢出的实现行为**，不是可依赖的语义 |
| **E-3** | 配套表述"**行数恰为 1**"被用来支撑"取锁次数严格为 1" | **不成立**：会话级锁可叠加，`pg_locks` 对同一 (对象, 模式, 进程) 只有**一行** |

**修正后的表达式**（详见 §2）：

```sql
SELECT count(*) FROM pg_locks
 WHERE locktype = 'advisory'
   AND objsubid = 1
   AND database = (SELECT oid FROM pg_database WHERE datname = current_database())
   AND pid      = pg_backend_pid()
   AND granted
   AND mode     = 'ExclusiveLock'
   AND classid::bigint = ((:key >> 32) & 4294967295)
   AND objid::bigint   = ( :key        & 4294967295);
-- 断言结果 = 1
```

并把"取锁次数严格为 1"的证明**从取锁期移到释放期**（§4）。

---

## 1. 原文与依据

### 1.1 官方文档（PostgreSQL 16 §54.12 `pg_locks`）逐字

> "Advisory locks can be acquired on keys consisting of either a single `bigint` value or two integer values. A `bigint` key is displayed with its **high-order half in the `classid` column**, its **low-order half in the `objid` column**, and **`objsubid` equal to 1**. The original `bigint` value can be reassembled with the expression `(classid::bigint << 32) | objid::bigint`. Integer keys are displayed with the first key in the `classid` column, the second key in the `objid` column, and **`objsubid` equal to 2**. The actual meaning of the keys is up to the user. **Advisory locks are local to each database**, so the `database` column is meaningful for an advisory lock."

### 1.2 同一视图的行粒度定义（逐字）

> "`pg_locks` contains **one row per active lockable object, requested lock mode, and relevant process**. Thus, the same lockable object might appear many times, if multiple processes are holding or waiting for locks on it."

### 1.3 会话级锁的叠加语义（§9.27.10 逐字）

> "**Multiple session-level lock requests stack**, so that if the same resource identifier is locked three times there must then be three unlock requests to release the resource in advance of session end."

> "`pg_advisory_unlock` ( *`key`* `bigint` ) → `boolean` — Releases a previously-acquired exclusive session-level advisory lock. **Returns `true` if the lock is successfully released.** If the lock was not held, `false` is returned, and in addition, an SQL warning will be reported by the server."

### 1.4 两个键空间不重叠（§9.27.10 引言，逐字）

> "All these functions are intended to be used to lock application-defined resources, which can be identified either by a single 64-bit key value or **two 32-bit key values (note that these two key spaces do not overlap)**."

> **这句话恰恰是 E-1 的根源**：两个键空间**在锁管理器的资源标识上**不重叠（一个 bigint 锁与一个 int 对锁是**两个不同的资源**，互不冲突）；**但它们在 `pg_locks` 的展示列上是同形的**——两者都占用 `classid` 与 `objid`，唯一的区分标志是 **`objsubid`（1 vs 2）**。因此若不筛 `objsubid`，SQL 无法区分二者。

---

## 2. 修正后的表达式

### 2.1 推荐形式：**分半比较**（不使用重组）

```sql
DESIGN-SHAPE（不可执行，:key 为绑定参数，类型 bigint）
SELECT count(*)
  FROM pg_locks
 WHERE locktype   = 'advisory'
   AND objsubid   = 1                                                  -- ① bigint 形式
   AND database   = (SELECT oid FROM pg_database WHERE datname = current_database())  -- ② 库作用域
   AND pid        = pg_backend_pid()                                    -- ③ 本会话
   AND granted                                                          -- ④ 已持有（非等待）
   AND mode       = 'ExclusiveLock'                                     -- ⑤ 排他（非共享）
   AND classid::bigint = ((:key >> 32) & 4294967295)                    -- ⑥ 高 32 位
   AND objid::bigint   = ( :key        & 4294967295);                   -- ⑦ 低 32 位
```

**断言**：结果**恰为 1**。

### 2.2 逐项解释（含类型转换与位运算）

| 项 | 表达式 | 类型推导 | 说明 |
|---|---|---|---|
| ① | `objsubid = 1` | `int2` 与整数常量比较 | `pg_locks.objsubid` 为 `int2`。**bigint 形式＝1**；两 int 形式＝2。**这是 E-1 的修正点，不可省略** |
| ② | `database = (SELECT oid …)` | `oid` = `oid` | 文档：advisory lock 的 `database` 列"有意义"（非零、非 null）。用子查询而非硬编码 `current_database()::oid` 转换，避免依赖隐式转换 |
| ③ | `pid = pg_backend_pid()` | `int4` = `int4` | 排除其他会话（**包括正在等待同一 Key 的其他会话**，它们的行 `granted=false` 且 pid 不同） |
| ④ | `granted` | `bool` | `true` ＝ 持有；`false` ＝ 正在等待。只认持有 |
| ⑤ | `mode = 'ExclusiveLock'` | `text` | `pg_advisory_lock` 取排他；`pg_advisory_lock_shared` 取 `ShareLock`。**不加此条件时，共享锁也会被当成我们的锁**——另一处假通过 |
| ⑥ | `classid::bigint = ((:key >> 32) & 4294967295)` | `oid → bigint`；`:key` 为 `bigint` | 高 32 位。`classid::bigint` 把无符号 4 字节 oid 转为 `[0, 2^32−1]` 的 int8，**无符号问题**；右侧先算术右移再掩码 |
| ⑦ | `objid::bigint = (:key & 4294967295)` | 同上 | 低 32 位。`4294967295` = 2^32−1，在 int8 范围内，故 `&` 为 int8 位与 |

### 2.3 位运算符与优先级（必须显式加括号）

PostgreSQL 中 `::`（类型转换）的优先级**高于**所有普通运算符，因此 `classid::bigint` 等价于 `(classid)::bigint`，不需要额外括号。

而 `<<`、`>>`、`&`、`|` 属于同一优先级层级（PostgreSQL 把这类运算符统一归入"any other operator"），并且**左结合**。因此：

| 写法 | 实际解析 | 判定 |
|---|---|---|
| `:key >> 32 & 4294967295` | `((:key >> 32) & 4294967295)` | 语义正确，但**依赖结合律推理，不可接受** |
| `((:key >> 32) & 4294967295)` | 同上，显式 | **采用** |

> **规则**：勘误后的表达式**禁止**省略括号。原因不是"解析会错"，而是"读者会错"——审阅者无法在 3 秒内确认结合方向，而这个断言一旦写错，后果是"以为持锁其实没持锁"。

### 2.4 为什么用"分半比较"而不是文档给出的重组

文档给出的重组式是 `(classid::bigint << 32) | objid::bigint`。它在**数学上正确**，但存在一个实现层面的脆弱点：

| 事实 | 后果 |
|---|---|
| `classid` 为 `oid`（无符号 32 位），`classid::bigint` ∈ `[0, 2^32−1]` |
| 当 Key 的高位为 1（即 Key 为**负数**，或 Key ≥ 2^63）时，`classid::bigint << 32` 的最大值可达 `2^64 − 2^32`，**超出 int8 上限 `2^63−1`** |
| PostgreSQL 的 `int8` 左移不做溢出检查；在 C 层面这是**有符号左移溢出**，语言标准中属未定义行为（实际编译器普遍实现为按位回绕） | 结果在**实践中**正确（两补码回绕后与 `objid` 按位或恰好得到原负值），但**依赖实现行为而非可依赖语义** |

**分半比较完全绕开了这个问题**：没有任何值会接近 int8 边界，两个比较各自都在 `[0, 2^32−1]` 内闭合。

### 2.5 与文档重组式的等价性交叉验证（建议在实施期做一次）

实施期可用一次只读查询验证两种写法等价（**本任务不执行**，仅列为验收项）：

```sql
DESIGN-SHAPE（不可执行）
-- 取一行已知的 advisory bigint 锁，验证三种写法给出同一个 Key
SELECT (classid::bigint << 32) | objid::bigint                    AS doc_form,
       ((:key >> 32) & 4294967295)                                AS hi_expected,
       (:key & 4294967295)                                        AS lo_expected,
       classid::bigint                                            AS hi_actual,
       objid::bigint                                              AS lo_actual
  FROM pg_locks
 WHERE locktype='advisory' AND objsubid=1 AND pid=pg_backend_pid();
```

预期：`hi_expected = hi_actual` 且 `lo_expected = lo_actual`；并记录 `doc_form` 与 `:key` 是否相等（对负数应相等，但**这是被测事实，不是前提**）。

---

## 3. 负数 Key 的处理：**限制**＋**完整定义**（两者都给）

### 3.1 限制（建议采纳）

| 项 | 规定 |
|---|---|
| `GCOS_LOCK_KEY` 允许范围 | **`0 ≤ key ≤ 9223372036854775807`**（即 `[0, 2^63−1]`，**非负**） |
| 理由 1 | 常量由**人**填写并抄录；一个前导负号极易在转抄中丢失，而丢失后仍是一个"合法整数"，**不会报错**，只会静默变成另一个锁 |
| 理由 2 | 非负时，"无符号重组值"与"有符号值"**恒等**，因此任何独立审计工具（按文档重组式写的）与本断言**必然一致**；一旦允许负数，两者会相差 2^64，造成对账歧义 |
| 理由 3 | 64 位键空间取非负仍有 2^63 个值，对"避免与其他工具的 Key 冲突"这一目的完全够用 |

### 3.2 完整定义（即使限制被采纳，也须写明，以防将来放开）

对任意 int64 `k`，其在高/低 32 位的表示为：

```
hi(k) = (k >> 32) & 0xFFFFFFFF        # 算术右移后掩码 → 无符号高 32 位
lo(k) =  k        & 0xFFFFFFFF        # 位与       → 无符号低 32 位
```

与无符号重组值 `u ∈ [0, 2^64−1]` 的映射：

```
u = hi(k) * 2^32 + lo(k)
k = u                    若 u < 2^63
k = u − 2^64             若 u ≥ 2^63
```

**验证示例**（用于说明表达式对负数同样正确）：

| `k` | `k >> 32`（算术） | `hi(k)` | `lo(k)` | 文档重组 `(hi<<32)\|lo` | 是否 = `k` |
|---|---|---|---|---|---|
| `0` | `0` | `0` | `0` | `0` | 是 |
| `1` | `0` | `0` | `1` | `1` | 是 |
| `4294967296`（2^32） | `1` | `1` | `0` | `4294967296` | 是 |
| `-1` | `-1` | `4294967295` | `4294967295` | `-1`（回绕） | 是 |
| `-4294967296` | `-1` | `4294967295` | `0` | `-4294967296` | 是 |

> **结论**：§2.1 的表达式**对负数 Key 也是正确的**。§3.1 的限制是**治理简化**（降低人工转抄风险、消除对账歧义），**不是**为修补表达式的正确性。

### 3.3 签署时的填写约束

| 约束 | 检查方式 |
|---|---|
| 必须是合法**有符号 64 位整数**字面量（不带千分位、不带引号、不带 `0x` 前缀） | 人工核对签署栏 |
| **必须非负**（`≥ 0`） | 人工核对；实施期加编译期/启动期断言 `GCOS_LOCK_KEY >= 0` |
| **不得为 0 或小整数**（避免与其他工具的 advisory lock 键空间碰撞） | 人工核对；实施期加断言 `GCOS_LOCK_KEY >= 1000000`（阈值待定，属实施细节） |
| 一旦确定**不得变更** | 写入变更控制 |

> **本文件未填写、未推测、未假定 `GCOS_LOCK_KEY` 的任何数值。签署栏保持为空。**

---

## 4. 第三个缺陷（E-3）：`pg_locks` 行数不能证明"取锁次数＝1"

### 4.1 问题

原决策包把"行数恰为 1"放在第 6 项（锁存在性核验）下，而第 7 项单独要求"取锁次数必须严格为 1"。读者会自然地把前者当作后者的证明。**这不成立**，理由是两句文档原文的组合：

| 文档 | 含义 |
|---|---|
| "`pg_locks` contains **one row per active lockable object, requested lock mode, and relevant process**" | 行粒度是 (对象, 模式, 进程)，**不是**取锁次数 |
| "**Multiple session-level lock requests stack**, so that if the same resource identifier is locked three times there must then be three unlock requests to release the resource in advance of session end" | 同一会话取同一锁 3 次，仍只占 **1 行**，但需 **3 次解锁** |

**推论**：`行数 = 1` 与 `取锁次数 = 3` 完全相容。因此：

> **取锁期的 `pg_locks` 断言只能证明"本会话持有该锁"，不能证明"只取了一次"。**

### 4.2 修正：把该证明移到**释放期**

```
DESIGN-SHAPE（不可执行）
  -- 清理阶段（写 P5 之后、关闭会话之前）
  released := query("SELECT pg_advisory_unlock(%s)", GCOS_LOCK_KEY)   -- 只调用一次
  assert released IS TRUE
  assert query(<§2.1 的 count>) == 0
```

| 断言 | 证明什么 | 依据 |
|---|---|---|
| `pg_advisory_unlock(key)` 返回 **`true`** | 该锁被**真正释放**（计数降为 0），因此取锁次数**恰为 1** | 文档："**Returns `true` if the lock is successfully released.**" 若取锁 2 次，第一次解锁只把计数从 2 降到 1，**锁并未被释放**，按文档字面不应返回 `true` |
| 解锁后 `pg_locks` 计数 = **0** | 锁确实已不在本会话 | 行粒度定义 |
| 二者任一不符 | 出现"未持有"或"叠加取锁"两种异常之一 → **`S6`，`exit 6`**，**不得循环解锁、不得静默忽略** | 两者对本次设计都属异常 |

**分级（诚实标注）**：

| 判据 | 级别 |
|---|---|
| `行数 = 1` ⟺ 持有（不是次数） | **L-B 官方文档支持** |
| `unlock` 返回 `true` ⟺ 计数降为 0 ⟺ 取锁次数为 1 | **L-B**（依据"successfully released"字面）＋ **L-D**（实施期实测确认，尤其确认"计数 2→1 时返回 false 且报 WARNING"这一行为） |

> **不得**把 L-D 项写成"已验证"。实施前它只能是"按文档字面成立、待实测"。

### 4.3 附带发现：fast-path 锁的采集非快照一致（低影响）

文档逐字：

> "When the view is queried, data on fast-path locks (with `fastpath` = `true`) is gathered from each backend one at a time, **without freezing the state of the entire lock manager**, so it is possible for locks to be taken or released while information is gathered."

| 影响 | 处置 |
|---|---|
| 该断言是"准实时"而非"快照一致" | 对本用途**足够**：我们只查 `pid = pg_backend_pid()`（自己的后端），而自身状态在本次查询内不会被并发改变 |
| 不得据此宣称"绝对原子" | 在验收说明中写明"单会话视角下成立" |

---

## 5. 能力边界（必须与断言一同写入批准文本）

> **§2.1 的断言只能证明：本会话当前持有"指定数据库中的、指定的那个 64 位 Key 的、排他会话级 advisory 锁"。它不能证明任何"不遵守本协议"的写入者不存在。**

| 情形 | 本断言能否发现 |
|---|---|
| 另一个 `credgen` 按协议连同一库、取同一 Key | **能**（它无法取得锁，故不会进入写阶段） |
| 另一个 `credgen` 误连**同一集群的另一个库**、取同一 Key | **不能**（库级隔离；它拿到的是另一把锁，两个会话各自看到"我持有"） |
| 有人用 `psql` 直接 `ALTER ROLE … PASSWORD …` | **不能**（不取锁） |
| 有人以超级用户改角色或恢复 `pg_dumpall` | **不能**（且可能使代次回退） |
| 另一会话正在**等待**我们的锁 | 会出现在 `pg_locks`（`granted=false`，不同 pid），但**不影响**本断言的计数（本断言筛 `pid`） |

**因此**：

1. 本断言是**互斥协议内的自检**，不是"全局唯一性证明"；
2. 对协议外写入者的防护只能靠：**权限收紧**（D-10）、**轮换后审计查询**（列出该 Key 在所有 `database` 上的持锁者，预期 0 行）、以及**应用侧 `28P01`** 这一唯一可靠信号；
3. 这一点同时是 **R-45** 的正式表述，须在批准文本中与断言并列，不得只在附录里提。

---

## 6. 勘误前后对照（供签署时逐行核对）

| 项 | 勘误前（决策包 §4.2 第 6 项） | 勘误后（本文件 §2.1） |
|---|---|---|
| `objsubid` | **无** | `objsubid = 1` |
| Key 匹配 | `((classid::bigint<<32)\|objid::bigint) = <KEY>` | `classid::bigint = ((:key>>32)&4294967295)` **AND** `objid::bigint = (:key&4294967295)` |
| 位运算括号 | 部分（`<<` 与 `\|` 未显式分组） | **全部显式** |
| 模式 | **无** | `mode = 'ExclusiveLock'` |
| 库作用域 | `database=<当前库 oid>`（示意） | `database = (SELECT oid FROM pg_database WHERE datname = current_database())` |
| 会话 | `pid = pg_backend_pid()` | 保留 |
| 持有状态 | `granted` | 保留 |
| 锁类型 | `locktype='advisory'` | 保留 |
| 负数 Key | **未定义** | §3.1 限制为非负 ＋ §3.2 完整定义 |
| 取锁次数＝1 | 以"行数恰为 1"支撑（**不成立**） | 移至释放期：`unlock` 返回 `true` ＋ 解锁后计数 `0`（§4.2） |
| 能力边界 | 仅在 §4.3 提及 | **§5 单列，并要求与断言并列写入批准文本** |

**保留不变的三项**（任务要求）：`database` OID 核验、`pid`、`granted`、`locktype` 等原有条件全部保留；**取锁次数严格为 1 的要求保留**（只是改变其证明方式）。

---

## 7. 本轮未执行（严格禁止清单）

| # | 禁止项 | 状态 |
|---|---|---|
| 1 | 连接 PostgreSQL（含只读） | **未执行** |
| 2 | 执行任何 SQL（含 `EXPLAIN`、`SELECT`） | **未执行** |
| 3 | 修改源码、配置、Migration | **未执行** |
| 4 | 修改 `GCOS_LOCK_KEY` | **未执行**（仍为空，见 §3.3） |
| 5 | 替创始人签署 D-23 | **未执行**（签署栏仍空） |
| 6 | 修改 Rev3 / Rev4 / Rev5 原始文件 | **未执行**（SHA 见 §8） |
| 7 | 把任何建议值写入正式实施代码 | **未执行**（本文件全部为 DESIGN-SHAPE，不可执行） |

---

## 8. 基线核验

| 对象 | 状态 |
|---|---|
| Rev3（8 份） | 未修改（SHA-256 与 `GCOS_MVP05_S2_CREDENTIAL_DECISION_SHA256.csv` 的 IN-01..IN-08 一致） |
| Rev4（5 份） | 未修改（IN-09..IN-13 一致） |
| Rev5（7 份） | 未修改（IN-14..IN-20 一致） |
| 决策包（4 份） | **本轮按任务要求更新勘误引用**（主文件 §0.4 / §4.2 第 2、6、7 项 / §4.3 / §4.4 / §4.9 / §8 / §9 / §10；决策表 D23-A 行）；更新后 SHA 见 `GCOS_MVP05_S2_CREDENTIAL_DECISION_SHA256.csv`（**27 行**：IN-01..IN-20 + DL-01..DL-07） |

---

## 9. 判定

| 项 | 结论 |
|---|---|
| E-1（缺 `objsubid=1`） | **已修正**（§2.1 ①） |
| E-2（int8 左移溢出依赖） | **已消除**（改用分半比较，§2.4） |
| E-3（行数≠取锁次数） | **已修正**（释放期证明，§4.2） |
| 负数 Key | **已限制并完整定义**（§3） |
| 能力边界 | **已单列并要求写入批准文本**（§5） |
| D-23 是否已可签署 | **是**——本勘误不改变 D-23 的选项结构，只修正其第 6 项的核验表达式与第 7 项的证明方式 |
| 实施授权 | **无**。本文件不构成任何实施授权 |

**旁证（秘密扫描）**：复用 `../CREDENTIAL_SEQUENCE_SECRET_SCAN.py`（`SELFTEST 72/72`）扫描本目录 7 份文本/脚本（`SCANNED_FILES=7`，不含 SHA 清单自身——清单合法包含 64 位十六进制哈希），`TOTAL_HITS=0`、`SCAN PASS`；扫描器只输出计数与判定，不打印被匹配原文。

> ## **D23 PREDICATE ERRATA COMPLETE — PENDING FOUNDER SIGNATURE**

---

*本文件为 DESIGN ERRATA。所有 SQL 为形状说明，**不可执行**；未连接数据库、未执行任何语句、未包含任何秘密值、未填写 `GCOS_LOCK_KEY`。*
