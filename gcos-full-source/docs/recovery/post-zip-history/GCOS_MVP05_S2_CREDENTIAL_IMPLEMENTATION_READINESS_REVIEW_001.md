# GCOS_MVP05_S2 — `GCOS_APP` 凭证生命周期：实施就绪审查报告（第 4 轮）

**任务编号**：`GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-IMPLEMENTATION-READINESS-REVIEW-001`
**任务性质**：AUTHORIZED READ-ONLY READINESS REVIEW（纯静态审查，不授予任何实施权限）
**审查基线**：第 3 轮 `GCOS-MVP05-S2-CREDENTIAL-LIFECYCLE-ERRATA-002` 全套交付物（保持原样，未修改、未覆盖）
**本轮产出**：6 份（本报告 + 4 份分项 + 1 份风险裁决差异表）+ 1 份 SHA-256 清单

---

## 0. 结论摘要（先回答任务书的必答问题）

> **问：`GCOS_APP` 凭证生命周期设计是否已具备进入受控实施阶段的条件？**

**答：否。**

设计在第 3 轮已经**显著收敛**——E-06/E-07/E-08/E-09 的方向都是对的，`credgen` 双动词、五条不变量、七条契约、`passfile` 传输路径、journal 五相，这些**在单进程、无崩溃、无并发的路径上都能自洽**。本轮不是推翻它，而是把它放到"多进程 + 断电 + Windows 语义"三个条件下压测，结果暴露出 **3 类体系性缺口**：

| 类 | 缺口 | 本质 |
|---|---|---|
| **A** | 并发与代次：没有任何互斥，`ALTER ROLE` 是 last-writer-wins，`.tmp` 无代次归属 | 把"单进程假设"当成了"设计前提" |
| **B** | 持久化：全链路**没有一处** `fsync`；`os.replace` 只保证名称层原子 | 把"原子替换"当成了"已落盘" |
| **C** | 秘密边界：`passfile` 的收益被写成"不进进程内存"；`conn.info.password` 可一行代码打破 | 把"默认不用"当成了"结构上不可能" |

**剩余阻断项共 9 项，分两类**（详见 §8）：

- **体系性阻断 4 项**（B-1 ~ B-4）：必须**先裁决或重设计**，无法靠补文档关闭。
- **编码前可修 5 项**（B-5 ~ B-9）：属**文档级补丁**，可在 T-06/T-07 编码前一次性关闭，不需要新裁决（其中 2 项需 D-16/D-17 裁决）。

**一句话**：**设计意图成立，实施条件不成立**。现在开始写 `credgen`，会写出一份"在正常路径上完美、在异常路径上静默错误"的程序——而凭证治理的全部价值恰恰在异常路径。

---

## 1. 证据来源与准确版本

任务要求区分四类证据强度，本节先固定"我们到底看了什么版本的东西"。

| # | 来源 | 准确版本 / 位置 | 获取方式 | 能证明 | **不能证明** |
|---|---|---|---|---|---|
| E1 | PostgreSQL 官方文档 §34.16 `The Password File` | PG **16**，`postgresql.org/docs/16/libpq-pgpass.html` | 本轮逐字抓取 | 密码文件格式、`*` 通配、首行匹配、`:`/`\` 转义、**Unix 检查权限 / Windows 不做检查** | `passfile` 的引入版本；密码是否进错误消息 |
| E2 | PostgreSQL 官方文档 §34.18 连接参数 `passfile` | PG **16**，`libpq-connect.html` | 本轮逐字抓取 | `passfile` 可指定路径；默认 `%APPDATA%\postgresql\pgpass.conf`；**文件不存在不报错** | 与 `PGPASSFILE` 的优先级；版本标注 |
| E3 | psycopg2 官方文档 `psycopg2.extensions` | psycopg2 **2.9.13** | 本轮逐字抓取 | `encrypt_password(password, user, scope=None, algorithm=None)` 全签名与语义；`scope` 在 md5 下可为 `None`（反证 SCRAM 必须有连接）；非 md5 需 **libpq ≥ 10**；`ConnectionInfo.dsn_parameters` **剔除 password**；`ConnectionInfo.password` **存在且不脱敏** | Python 侧内存行为；字符串清零可行性 |
| E4 | Microsoft `MoveFileExW` | Windows SDK（`winbase.h`），learn.microsoft.com | 本轮逐字抓取 | `MOVEFILE_REPLACE_EXISTING` 需满足 ACL 要求；`MOVEFILE_WRITE_THROUGH` 的保证范围；**跨卷不搬安全描述符**（反证同卷会搬） | 同卷替换后 ACL 的实测结果 |
| E5 | Microsoft `ReplaceFileW` | 同上 | 本轮逐字抓取 | 保留**原文件** DACL；**`REPLACEFILE_WRITE_THROUGH` = "This value is not supported."**；三个失败码 1176/1177/1175 的后果 | 失败后 ACL 的实测状态 |
| E6 | Microsoft `FlushFileBuffers` | 同上 | 本轮逐字抓取 | 刷"指定文件的全部缓冲信息"；句柄需 `GENERIC_WRITE`；**无目录句柄语义** | 目录项持久化如何强制 |
| E7 | 本机 Python 运行时 | **Python 3.13.14**（MSC v.1944 64-bit）/ **Windows 11 10.0.26200** | `python -c` 直读 `os.replace.__doc__` 等 | `os.replace` 文档串**不含 atomicity/durability**；`os.sync` **不存在**；`O_TEMPORARY`/`O_NOINHERIT` 存在 | 实现内部是否调用 `MoveFileEx` |
| E8 | 本机 `kernel32` 符号探测 | 同上 | `ctypes.WinDLL` 仅做 `hasattr`，**未调用任何函数** | `ReplaceFileW` / `MoveFileExW` / `FlushFileBuffers` / `LockFileEx` 均可用 | 其运行时行为 |
| E9 | 本机 `icacls` 只读查询 | 同上 | 前序轮次已执行并存证 | `.gcos_pg16_env` 三项 ACE **全部带 `(I)`** → 继承链未被切断 | `.gcos_secrets`（尚不存在）的将来状态 |
| E10 | 备份程序源码与配置 | `GCOS_BACKUP_SYSTEM/gcos_backup.py`、`config.json` | 前序轮次已读 | `iter_source()` 用 `os.walk` 全树递归；`excludes` 只比目录名；无隐藏文件跳过 | junction 是否被穿越（U-7） |
| E11 | 第 3 轮设计交付物 | 见 §2 | 本轮只读 | 被审对象的原文位置 | — |

> **必须明确的一条**：E1–E6 全部是**官方文档支持**，**不等于本机环境已验证**。文档说"Windows 不做权限检查"，意思是"文档承诺不做检查"，不是"我们已经在 `C:\Users\Administrator\.gcos_secrets` 上实测过 ACL 生效"。**前者给设计，后者给验收**——本报告全篇严格区分这两件事（见 §6）。

---

## 2. 审查对象与原文位置

| 文件 | 角色 | 本轮定位到的原文位置 |
|---|---|---|
| `GCOS_MVP05_S2_CREDENTIAL_LIFECYCLE_ERRATA_002.md` | 第 3 轮主报告 | `:26`（E-07 结论"不进入 Python 堆"）、`:117`（"journal 只是意图日志，不是 2PC"）、`:119-133`（五相）、`:138-146`（in-doubt 重放）、`:241-243`（R-21/R-23） |
| `ERRATA_SRC5_LIFECYCLE_DESIGN.md` | SRC-5 生命周期 | `:16-20`（ACL 现状与目标）、`:103-140`（ACL 要求）、`:198-201`（`.tmp` 同目录判据）、`:219-225`（崩溃残留与"不复用"）、`:259`（禁止哈希比对） |
| `ERRATA_ROLE_M_SECRET_TRANSPORT_DESIGN.md` | ROLE-M 传输 | `:97`（Windows 不检查权限=陷阱）、`:101`（C-ACL）、`:148-155`（`stage-admin` 伪代码，含 `0600`）、`:202`（`admin.pgpass` 常驻）、`:251-253`（R-21/R-23） |
| `ERRATA_CREDGEN_CRASH_RECOVERY_MATRIX.csv` | 14 场景矩阵 | 行 CR-04 / CR-06 / CR-07 / CR-09 / CR-11 / CR-12 / CR-14 |
| `ERRATA_PSYCOPG2_LIBPQ_API_CAPABILITY_EVIDENCE.md` | API 能力证据 | C-3 契约（`algorithm='scram-sha-256'` + `scope=conn`）、AC-19 三级探测 |
| `ERRATA_AC26_SECURITY_ACCEPTANCE_REV2.md` | AC-26 重定义 | `:170`（零命中≠无秘密）、`:177-182`（S4 确认 oracle） |
| `ERRATA_IMPLEMENTATION_DEPENDENCY_REV2.csv` | 任务依赖 | T-01..T-14 |
| `ERRATA_DECISION_TABLE_D1_D7_REV2.csv` | 裁决表 | D-1..D-11（全部 `OPEN`） |

---

## 3. 四项核验的核心结论

### 3.1 R1｜COMMIT in-doubt 重放与并发隔离 — **FAIL**

**关键发现**：`ALTER ROLE ... PASSWORD '<V>'` 的语义是**无条件覆盖**，即 **last-writer-wins，不是 CAS**。第 3 轮的"同一明文重放对认证幂等"**只在同一代内成立**；一旦有第二个 `credgen`、或一个陈旧的 `.tmp` 被"恢复"重放，恢复动作本身就会制造不一致。

三个反例（详见 `READINESS_R1`）：

| 反例 | 机制 | 结果 |
|---|---|---|
| **A** 两进程并发 | `os.replace` 到同一路径**无任何互斥**，Windows 两个 `MoveFileEx(REPLACE_EXISTING)` 均可能成功，最终内容取决于完成次序 | DB=B、文件=A，**两进程都返回 0** |
| **B** 陈旧 journal 重放 | 旧代 `.tmp` 被"in-doubt 恢复"重放 → 覆盖新一代 | **凭据失效**，且由恢复动作造成 |
| **C** 跨主机 | 本机文件锁完全无效 | 同 A |

**必需三件套**：本地排他句柄（只防本机）+ `pg_advisory_xact_lock`（**必须事务级**）+ **DB 侧代次**（唯一能阻止反例 B）。代次方案 **G-a：`COMMENT ON ROLE ... IS 'gcos-credgen:gen=N'`**——与 `ALTER ROLE` 同事务原子写入、受 WAL 保护；G-b 建表违反"不改结构"，G-c 只放 journal 对反例 B 完全无效。

**锁释放的致命细节**：**COMMIT 已提交、应答丢失时，事务级锁已经释放** → "锁还在"**不能**作为"未提交"的证据，必须靠代次。

### 3.2 R2｜NTFS 原子替换与崩溃恢复 — **FAIL**

**关键发现**：全链路**没有一处 `fsync`**（三份设计文件 `grep -i "fsync|flush|落盘"` → **0 命中**）。后果不是"可能丢一点数据"，而是：

> `.tmp` 写完后未 `fsync` → `os.replace` 成功 → 断电 → **名称指向新 inode，但数据块未落盘** → 文件内容可能为零填充或截断 → **而 `credgen` 返回退出码 0，没有任何一方报错**。

| 层次 | 结论 | 依据 |
|---|---|---|
| 名称层原子性 | **成立** | `os.replace` 在同卷是单一目录项替换 |
| 数据层持久性 | **未保证** | 无 `fsync`；`os.replace` 签名无 flags（E7） |
| 重命名元数据持久性 | **UNKNOWN 且不可强制** | `MOVEFILE_WRITE_THROUGH` 不可达（`os.replace` 无 flags）；`REPLACEFILE_WRITE_THROUGH` **"not supported"**（E5）；无 `os.sync`（E7） |

**第二个关键发现（跨文件矛盾）**：`ERRATA_SRC5 §5.3` 说"rename 前崩溃 → **不复用** `.tmp`、删除后重生成"；`CR-06` 说"tmp 完整 → **直接 rename**"。**同一场景，两条相反指令。** 裁决依据（DB 是否已提交）恰恰是 R1 指出的缺失项 → 实施者二选一**必错一个**。

**第三个**：`os.replace` 之后目标文件的 ACL **不是**"保留目标 ACL"——按 E4 反证，同卷移动会携带 `.tmp` 自己的安全描述符；若用 `ReplaceFileW` 则保留**旧文件**的 DACL（E5）。两者语义不同，第 3 轮未区分，且**没有替换后的 `icacls` 复验**。

**边界澄清（必须保留第 3 轮的正确结论）**：第 3 轮 §4.1 已明确"journal 是意图日志，不是 2PC 协调者"，**本轮确认正确**。R2 的结论更进一步：**连文件侧自身的持久性都没保证，跨资源更无从谈起**。

### 3.3 R3｜Windows libpq `passfile` — **PASS（有条件）**

**机制成立**：秘密由 libpq C 层读取，不进 argv / env / SQL / `conn.dsn`；`dsn_parameters` 由 psycopg2 **明确剔除 password**（E3 逐字）。Windows **不做权限检查**已被第 3 轮正确识别并立了 C-ACL 控制项。

**但 6 项须修正，其中 2 项高危**：

| 编号 | 问题 | 为什么高危 |
|---|---|---|
| **F-R3-3** | 未规定五字段取值，未禁止 `*` | `*:*:*:*:<pwd>` 会让**任何本机 libpq 连接**命中该行 → ROLE-M 口令对所有 libpq 使用者可用；而 `*` 看起来"更通用所以更省事" |
| **F-R3-5** | 未禁止 DSN 中出现 `password=` | §34.16 首句已隐含"已显式给密码则不用文件" → `passfile` 被**静默绕过** |
| F-R3-1 | `ERRATA_ROLE_M:154` 仍写"写入 `.tmp`（**0600**）" | `0600` 在 Windows 上**不产生 ACL 效果**；文档已明说 Windows 不检查 → **双重失效且零告警** |
| F-R3-2 | 未约束口令字母表 | 需转义 `:`/`\`；转义写错表现为 `28P01`，与"口令本就错"不可区分 |
| F-R3-4 | 未利用"**文件不存在不报错**" | passfile 丢失后 libpq 静默跳过，唯一信号是认证失败 |
| F-R3-6 | 未禁止打印 `str(exc)` / `conn.dsn` | 异常文本不受控；今日不含秘密，明日改动后会含 |

**4 项 UNKNOWN**：`passfile` 引入版本、与 `PGPASSFILE` 优先级、密码是否进错误消息、替换后 ACL 实测。

### 3.4 R4｜秘密内存边界 — **FAIL（表述与范围）**

**必须纠正的误读**：`passfile` 的收益是"**密码不进入 Python 侧默认可观测对象**"，**不是**"密码不进入进程内存"。libpq 必须把口令读进 `PGconn` 才能算 SCRAM 的 `ClientProof`；`PQpass()` 的存在本身即证明它被保存在连接对象里。

**新发现的可执行泄露面**：psycopg2 暴露 `conn.info.password`（E3 逐字，且**不脱敏**，对比 `dsn_parameters` 明确剔除）→ **一行代码就能把 `passfile` 里的口令物化为 Python `str`**。因此"不进 Python 堆"是**纪律**而非**结构**。

**R-21 不完整**：范围只写 `stage-admin`，但每次 `init`/`rotate` 同样驻留；缺 6 项机制（`str` 不可清零、C 释放≠清零、traceback 帧延长驻留、连接 getter、Windows dump 载体、内存压缩）。已改写为 **R-21 REV2**（等级 中 → **中高**）。

**八个层次的分离结论**（`READINESS_R4 §2`）：只有"返回值不含明文"一项可标 **PROVEN-ABSENT**；第 2/3/7 层**必然经过**（PROVEN-PRESENT）；第 4/5/6/8 层为 **NOT-PROVEN**。**本报告没有任何一条结论声称"能证明没有泄露"。**

---

## 4. 缺陷总表（按严重度分级）

### P0｜体系性（阻断，须裁决或重设计）

| 编号 | 缺陷 | 影响 | 推荐替代方案 |
|---|---|---|---|
| **F-R1-1** | 无任何互斥（本地锁与 advisory 锁都没有） | 反例 A：两进程均"成功"，DB/文件不一致 | 本地排他句柄 + `pg_advisory_xact_lock` |
| **F-R1-2** | 无代次校验，`.tmp` 只有"存在"没有"属于哪一代" | 反例 B：恢复动作制造故障 | `COMMENT ON ROLE` 承载代次（**需 D-16**） |
| **F-R2-6** | 全链路无 `flush`/`fsync` | 静默错误口令，零报错 | `flush → fsync(fd) → replace`（三行） |
| **F-R2-8** | `.tmp` 复用与"无条件删除"**互相矛盾** | 实施者二选一必错 | 以 DB 侧代次为唯一裁决依据 |

### P1｜高危（可在编码前以文档补丁关闭）

| 编号 | 缺陷 | 推荐替代方案 |
|---|---|---|
| F-R2-1 | 未要求 `.tmp` **必须在目标目录内创建** | 明写"创建点必须在 `.gcos_secrets` 内"（`%TEMP%` 与目标**同卷** → 会带入宽松 SD） |
| F-R2-2 | `os.replace` 后**无 ACL 复验** | 每次替换后 `icacls` 断言；出现 `(I)` 即 BL-4 |
| F-R2-3 | journal 无终止标记/无校验/无原子写 | `tmp + fsync + replace`；末行 `END`；加 CRC32（**journal 非秘密，无 oracle 风险**） |
| F-R2-4 | CR-06/CR-07 未覆盖"`.tmp` 已不存在但文件已替换" | 按 R2 §2.5 三分支判据重写 |
| F-R2-5 | 把"同卷原子替换"等同于"已持久化" | 名称层/数据层/元数据层**分开陈述** |
| F-R2-7 | 把"结构校验"当有效性判据 | 降为必要条件；有效性 = P5 + fsync + T-08 |
| F-R3-1 | `0600` 表述 | 删除；改"父目录继承 + `icacls` 验收" |
| F-R3-2 | 未约束口令字母表 | 限 `A-Za-z0-9`（必要时加 `-_`）；禁 `:` `\` 空白 `#` `=` |
| F-R3-3 | 五字段未收紧、未禁 `*` | 四段全字面量 |
| F-R3-4 | 未显式断言 passfile 存在 | 连接前 `os.path.exists` 断言，失败退 2 |
| F-R3-5 | 未禁 `password=` 出现在 DSN | 构造后自检，命中即退 78 |
| F-R4-1 | "不进 Python 堆"未加"默认" | 改为纪律性约束 + 静态检查 `\.info\.password` |
| F-R4-4 | 未禁 `exc_info` / `format_exc` / `conn.info` 整体 `repr` | 静态检查 + 代码评审项 |

### P2｜表述与一致性

| 编号 | 缺陷 |
|---|---|
| F-R1-3 | "不确定"未定义 → 明确为 R1 §2.8 七条 |
| F-R1-4 | 未说明 advisory 锁必须**事务级** |
| F-R1-5 | "同一明文重放对认证幂等"应为"**同一代内**幂等" |
| F-R3-6 | 未禁打印 `str(exc)` / `conn.dsn` |
| F-R4-2 | R-21 范围偏窄 → REV2 |
| F-R4-3 | 未记录 `str` 不可清零 / C 释放≠清零 |
| F-R4-5 | 未把 Windows dump/页面文件/休眠/内存压缩 列为独立载体 |
| F-R4-6 | AC-26 已禁"彻底销毁"，但 SRC5 §5.4 仍用"清理"并暗示已消除 |

---

## 5. 新增问题（独立编号，不覆盖旧编号）

| 类型 | 新增编号 | 摘要 |
|---|---|---|
| 风险 | **R-25** | SRC-5 完整性**无法本地静态验证**（结构校验必要不充分：挡不住零填充/旧值/同长度替换） |
| 风险 | **R-26** | `.tmp` 复用 vs 无条件删除的**跨文件规则冲突** |
| 风险 | **R-27** | 重命名元数据持久性**不可从 Python 强制** |
| 风险 | **R-28** | `conn.info.password` 可物化口令（**唯一新增的可执行泄露面**） |
| 风险 | **R-29** | P4 后目标被占用 → replace 持续失败（DB 已提交、文件未换） |
| 风险 | **R-30** | `admin.pgpass` 用 `*` 使口令泛化可用 |
| 风险 | **R-31** | 口令字母表未约束 → 转义歧义 |
| 崩溃场景 | **CR-15** | P4 后替换持续失败（有界重试后停止，**不得回滚 DB**） |
| 崩溃场景 | **CR-16** | `db.env` 与 `admin.pgpass` 不一致 → **无法自动判定**（R-22 升级） |
| 裁决 | **D-16 / D-17 / D-18** | 见 §9 |
| UNKNOWN | **U-16 ~ U-20** | `passfile` 版本 / 错误消息泄密 / 替换后 ACL 实测 / Windows dump 载体 / EDR 读取 |

---

## 6. 四类证据等级的分配（任务书强制要求区分）

这是本报告最容易被误读的一节，因此单独成节、逐条归类。

| 等级 | 含义 | 本轮的条目 |
|---|---|---|
| **① 设计成立**（内部逻辑自洽，无外部依赖） | 逻辑推理可完成 | 五条不变量 I-E1..I-E5 自洽；`credgen` 双动词统一；journal 五相；P0 三级探测；三件套必要性（R1 §2.4） |
| **② 官方文档支持** | 有逐字引文，但**未在本机验证** | Windows 不做 pgpass 权限检查（E1）；`passfile` 可指定路径 + 不存在不报错（E2）；`encrypt_password` 签名与 `scope` 约束、libpq≥10、`dsn_parameters` 剔除口令、`ConnectionInfo.password` 存在（E3）；`MOVEFILE_REPLACE_EXISTING` 的 ACL 要求与 `WRITE_THROUGH` 范围、跨卷不搬 SD（E4）；`ReplaceFileW` 保留 DACL 且 `WRITE_THROUGH` 不支持（E5）；`FlushFileBuffers` 语义（E6） |
| **③ 目标运行环境已验证**（本机实测） | 有命令输出 | Python 3.13.14 / Windows 11 26200；`os.replace` 文档串无 atomicity；`os.sync` 不存在；`kernel32` 符号可用；`.gcos_pg16_env` ACL 三项全带 `(I)`；`%APPDATA%\postgresql` 与 `~/.pgpass` 均不存在；备份配置 52 源 / 34 目录型；`db.env` 已在历史备份内 |
| **④ 实施后才能验证（UNKNOWN）** | 本轮禁止执行，故不可知 | `.gcos_secrets` 断继承后的实测 ACL；替换后 SRC-5/`admin.pgpass` 的 ACL；`passfile` 在**本机 libpq 版本**下是否被识别；断电后重命名是否丢失；Windows dump 是否捕获明文；`os.walk` 是否穿越 junction；`.staging` 失败清理；NTFS `$LogFile`/USN 残留 |

> **禁止的换算**：不得把 ② 当成 ③。文档说"Windows 不做检查"≠"我们已经在目标目录上确认过 ACL 生效"。**②给设计，③给验收**——本报告的 PASS 只表示"设计有②支撑"，不表示"环境已验收"。

---

## 7. 验收口径总表（PASS / FAIL / UNKNOWN）

| # | 核验项 | 判定 | 依据等级 | 是否阻断实施 |
|---|---|---|---|---|
| R1-1 | in-doubt 的判定方法 | **PASS** | ①（只能靠"未收到答复"，两将军问题固有边界） | 否 |
| R1-2 | 同一明文重放的幂等性 | **FAIL** | ①（仅同一代内成立，跨代不成立） | 是 |
| R1-3 | 并发互斥 | **FAIL** | ① | **是** |
| R1-4 | 代次机制 | **FAIL** | ① | **是** |
| R1-5 | 自动重放一次是否安全 | **FAIL** | ①（六条前提未列，现状不安全） | **是** |
| R2-1 | 同卷名称层原子性 | **PASS** | ② | 否 |
| R2-2 | 数据层持久性 | **FAIL** | ②+③ | **是** |
| R2-3 | 重命名元数据持久性 | **UNKNOWN** | ②（`WRITE_THROUGH` 不可达 / `not supported`） | 否（须禁止宣称已持久化） |
| R2-4 | `.tmp` 创建时 ACL | **PASS（设计）/ UNKNOWN（实测）** | ②+④ | 否 |
| R2-5 | 替换后 ACL | **FAIL**（无复验） | ②+④ | 是（P1） |
| R2-6 | journal 损坏识别 | **FAIL** | ① | 是（P1） |
| R2-7 | 替换成功但 journal 失败 | **FAIL**（分支不完备） | ① | 是（P1） |
| R2-8 | 不完整文件误判为有效 SRC-5 | **UNKNOWN** | ① | 否（须以 T-08 收口，D-18） |
| R2-9 | 是否把原子替换扩大为跨资源事务 | **PASS**（未扩大） | ① | 否 |
| R3-1 | `passfile` 指定独立路径 | **PASS** | ② | 否 |
| R3-2 | 不进 argv / env / SQL / Python 堆（默认） | **PASS** | ②+（堆为推断） | 否 |
| R3-3 | Windows ACL 无安全网已被识别 | **PASS** | ② | 否 |
| R3-4 | 字段格式 / 首行匹配 / 转义 | **PASS**（机制）/ **FAIL**（未收紧取值） | ② | 是（P1，高危） |
| R3-5 | 认证失败不泄密 | **UNKNOWN** | ②（文档无承诺） | 否 |
| R3-6 | 替换后 pgpass ACL | **UNKNOWN** | ④ | 否 |
| R4-1 | `encrypt_password` 参数/返回值边界 | **PASS** | ② | 否 |
| R4-2 | libpq 读 passfile ⇒ 不进进程内存 | **FAIL**（不成立） | ② | 否（须改表述） |
| R4-3 | Python `str` 可安全清除 | **FAIL**（不成立） | ②+③ | 否 |
| R4-4 | C 层释放 = 清零 | **FAIL**（不成立） | ② | 否 |
| R4-5 | 异常/堆栈保留秘密 | **UNKNOWN 且无控制** | ③ | 是（P1） |
| R4-6 | `conn.info.password` | **FAIL**（可物化） | ② | 是（P1） |
| R4-7 | R-21 描述完整性 | **FAIL**（不完整） | ① | 否（须 REV2） |

**统计**：PASS 9 · FAIL 14 · UNKNOWN 5（含 2 项"设计 PASS / 实测 UNKNOWN"）。

> 判据口径：**PASS = 有充分证据**；**FAIL = 明确设计缺陷**；**UNKNOWN = 无法静态证明**。本轮**没有**把任何 UNKNOWN 写成 PASS。

---

## 8. 剩余阻断项（对任务书必答问题的完整回答）

### 8.1 体系性阻断（4 项，须裁决或重设计）

| # | 阻断项 | 关闭条件 |
|---|---|---|
| **B-1** | **无互斥 + 无代次**（F-R1-1 / F-R1-2 / R-26） | 实现本地排他句柄 + `pg_advisory_xact_lock` + **D-16 批准的代次载体**；同时消解 `.tmp` 复用/删除的规则冲突 |
| **B-2** | **无持久化屏障**（F-R2-6 / R-27） | `.tmp` 与 journal 全链路 `flush → fsync → replace`；并按 **D-17** 决定是否改用 Win32 拿写入穿透 |
| **B-3** | **崩溃矩阵不完备**（F-R2-4 / CR-15 / CR-16 / R-22） | 重写 CR-06/CR-07 分支；新增 CR-15（替换持续失败）、CR-16（双副本不一致，**无自动恢复路径**） |
| **B-4** | **D-12 与 D-15 判据冲突** | D-12 的验收判据"主体 ⊆ {当前用户, SYSTEM}"与 D-15"专用 OS 账户"**不能同时按原文成立**，须**联合裁决** |

### 8.2 编码前可修（5 项，文档级补丁）

| # | 阻断项 | 关闭条件 |
|---|---|---|
| **B-5** | pgpass 五字段与字母表未收紧（F-R3-3 / F-R3-5 / R-30 / R-31） | 四段全字面量；字母表限 `A-Za-z0-9`；禁 DSN 中 `password=` |
| **B-6** | 秘密边界表述错误（F-R4-1 / R-28） | 改"默认不进 Python 堆"；加静态检查 `\.info\.password`；禁 `exc_info`/`format_exc`/`conn.info` 整体 `repr` |
| **B-7** | `.tmp` 创建点与 ACL 复验（F-R2-1 / F-R2-2 / F-R3-1） | 明写"在目标目录内创建"；删除 `0600`；每次替换后 `icacls` 断言 |
| **B-8** | journal 完整性（F-R2-3） | `tmp + fsync + replace`；末行 `END`；CRC32（**非秘密，无 oracle 风险**） |
| **B-9** | AC-28 判据不充分（F-R2-7 / R-25） | 按 **D-18** 改为"P5 + fsync + T-08"三者齐备 |

### 8.3 不构成阻断但必须如实登记

R-18（历史备份含 `db.env` 明文，**不可消除**）、R-24（第 1 轮清单的确认 oracle 与精确字节数，**不可消除**）、R-21 REV2（内存驻留，**不可静态排除**）、U-19/U-20（Windows dump 与 EDR，**不在 `credgen` 控制内**）。

---

## 9. 需创始人裁决事项

### 9.1 既有裁决 D-12 ~ D-15 的复核

| 编号 | 原裁决 | 本轮复核 | 结论 |
|---|---|---|---|
| **D-12** | 建 `.gcos_secrets` + ACL 断继承 | 方向正确，**前置条件不足**：①断继承前须先验证备份/同步工具仍可运行（R-20：以 `Administrators` 运行的备份会**静默失败**）②创建后立即 `icacls` 断言 ③覆盖 `admin.pgpass` 的同类断言 | **前置条件 +3** |
| **D-13** | 控制 B-1（源清单变更即复检） | 方向正确，**检测面不足**：未含 reparse point（U-7）、未含"清单被第三方修改"的独立检测 | **前置条件 +2** |
| **D-14** | 批准 `stage-admin` 并接受 R-21 | "接受 R-21"的口径须**按 REV2 重述**，否则创始人批准的范围**远小于**真实暴露 | **前置条件改写** |
| **D-15** | 专用非管理员 OS 账户 | **与 D-12 判据冲突**（第三个主体进入 ACL） | **CONFLICT，须联合裁决** |

### 9.2 新增裁决

| 编号 | 事项 | 批准 → | 不批 → |
|---|---|---|---|
| **D-16** | 用 `COMMENT ON ROLE` 承载 credgen 代次 | 可保留"自动重放一次"；B-1 可关闭 | **取消自动重放**，in-doubt 一律停机等授权（CR-09 的 `auto_retry` 改为"否"） |
| **D-17** | 是否经 `ctypes` 调 Win32（`ReplaceFileW` 或 `MoveFileEx+MOVEFILE_WRITE_THROUGH`）代替 `os.replace` | 可拿到写入穿透；但引入自写 FFI 与 1176/1177/1175 三个失败码的处理（且 `lpBackupFileName` 必须为 `NULL`，否则**留下第二份明文**） | 接受 R-27（重命名持久性 UNKNOWN） |
| **D-18** | 是否接受"SRC-5 完整性只能事后认证（T-08）" | AC-28 判据改为"P5 + fsync + T-08" | 只能引入内容哈希 —— **而那构成 S4 确认 oracle**，本报告不建议 |

---

## 10. 本轮做了什么 / 没做什么（诚实清单）

**做了**：
- 逐字取得 6 份官方文档的关键段落（PG 16 §34.16/§34.18、psycopg2 2.9.13、`MoveFileExW`、`ReplaceFileW`、`FlushFileBuffers`），所有引文可回溯。
- 本机只读探测：Python 3.13.14 的 `os.replace`/`os.fsync` 文档串与签名、`os.sync` 缺失、`kernel32` 符号存在性（**仅 `hasattr`，未调用**）。
- 对三份第 3 轮设计文件做 `fsync|flush|落盘` 全量检索（结果 0 命中），确认"无持久化屏障"不是推断而是事实。
- 交叉比对 `ERRATA_SRC5 §5.3` 与 `CR-04/CR-06`，定位到**规则冲突**。
- 8 个交付物全部落盘并计算 SHA-256（见清单）。

**没做（且被明令禁止）**：
- 未连接 PostgreSQL；未执行任何 SQL / Migration / `ALTER ROLE` / `CREATE ROLE`；未执行 Phase 0 / Phase 1。
- 未安装/升级/下载/解包任何依赖；未生成任何真实 SCRAM 验证器；未读取或比较任何数据库验证器。
- 未读取或输出任何明文密码；**未创建 `.gcos_secrets`**；**未修改任何 Windows ACL**；未创建/写入 `admin.pgpass`、SRC-5、journal 或 `.tmp`。
- 未修改源码 / Migration / CI / 环境文件 / 备份脚本 / 备份目录；未清理任何历史备份。
- **未将本任务解释为 D-12 ~ D-18 的实施授权**；**未启动 T-15 / T-16 / T-17 / T-18 / T-19**。

---

## 11. 本轮判定

| 项 | 结论 |
|---|---|
| 最终状态 | **BLOCKED — IMPLEMENTATION NOT READY** |
| 设计意图 | **成立**（第 3 轮方向正确，本轮未推翻任何一条核心不变量） |
| 实施条件 | **不成立**（B-1~B-4 体系性 + B-5~B-9 补丁级） |
| 是否存在"无法自动判定的恢复状态" | **存在**（R-22 → CR-16：双副本不一致时无自动恢复路径，只能停机等授权） |
| 是否可进入受控实施阶段 | **否** |
| 关闭 B-1~B-9 后的预期状态 | 可进入受控实施（T-06/T-07/T-15/T-19），且届时 T-19 的崩溃演练**必须包含断电相位**（当前 T-19 限定"仅无秘密相位"——R-27 的 UNKNOWN 只能用真实断电或受控 `TerminateProcess` 逼近，这一步需单独授权） |

---

## 12. 交付物清单

| # | 文件 | 字节 | SHA-256（前 16 位） |
|---|---|---:|---|
| 1 | `GCOS_MVP05_S2_CREDENTIAL_IMPLEMENTATION_READINESS_REVIEW_001.md`（本文件） | 见清单 | 见清单 |
| 2 | `READINESS_R1_COMMIT_IN_DOUBT_CONCURRENCY.md` | 12,371 | `9a66a4f5678b05f5…` |
| 3 | `READINESS_R2_NTFS_ATOMIC_REPLACE_AND_RECOVERY.md` | 25,894 | `fbdae665a8c10de1…` |
| 4 | `READINESS_R3_LIBPQ_PASSFILE_WINDOWS.md` | 17,104 | `6c520599c2cd8bca…` |
| 5 | `READINESS_R4_SECRET_MEMORY_BOUNDARY.md` | 19,615 | `7e10168a1467fd9f…` |
| 6 | `READINESS_RISK_AND_DECISION_DELTA.csv`（28 行 × 10 列） | 12,567 | `2ea41fada0da80b4…` |
| 7 | `GCOS_MVP05_S2_CREDENTIAL_IMPLEMENTATION_READINESS_SHA256.csv` | 见清单 | —（不含自身，避免自引用） |

---

**本报告不授予任何实施权限。所有结论等待创始人书面裁决。**

*本文件为只读审查产物。全文 SQL / 命令行 / 代码均为形状说明，不可执行；未包含任何秘密值。*
