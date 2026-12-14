# CLOSURE_B4｜Windows ACL 主体与运行身份裁决（REV3）

**归属**：`GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-DESIGN-CLOSURE-001`
**关闭对象**：`B-4`（D-12 与 D-15 的判据冲突）、`F-R3-1`（`0600` 表述）、`R-20`（断继承影响备份）、`R-23`（专用账户自身凭据生命周期）
**结论**：**PASS（推荐方案 A 成立）**。推荐的 ACL 主体集合为 **`{Administrator（完全控制）, NT AUTHORITY\SYSTEM（完全控制）}`**，断继承；**D-15（专用非管理员账户）本轮不采纳，转为"何时才需要"的触发条件**。本轮**未创建任何账户、未修改任何 ACL**。

---

## 1. 冲突的准确表述

第 4 轮 `D-12` 的验收判据写的是：

> `icacls <dir>` 输出中**不得出现 `(I)`**，且主体集合 **⊆ {当前用户, SYSTEM}**

而 `D-15` 提议"专用非管理员 OS 账户"。若采纳，目录 ACL 必须给该账户授权 → 主体集合变成 **`{gcos_credgen, SYSTEM}`** 或 **`{Administrator, gcos_credgen, SYSTEM}`** → **与 `D-12` 的判据字面冲突**：按 `⊆ {当前用户, SYSTEM}` 验收必然 FAIL。

这不是文字问题：**验收脚本会真的判失败，然后有人会把判据放宽**——而"为了通过验收而放宽判据"正是安全治理里最危险的动作。所以必须在设计阶段裁决，而不是留到验收阶段。

---

## 2. 三个候选方案

### 2.1 方案 A：`Administrator` + `SYSTEM`（现状路径）

| 维度 | 内容 |
|---|---|
| **ACL 主体** | `MS-UDGECUFEXYMS\Administrator`（完全控制，`(OI)(CI)F`）、`NT AUTHORITY\SYSTEM`（完全控制，`(OI)(CI)F`）；**无继承 ACE** |
| **运行权限** | `credgen` 以当前登录的管理员身份运行；可写 `.gcos_secrets`、可读 SRC-5 与 `admin.pgpass`、可执行 `psql`/`python` |
| **备份任务兼容性** | **兼容**：以 `Administrator` 用户运行的备份（当前实际形态）命中用户 ACE；以 `SYSTEM` 运行的计划任务命中 SYSTEM ACE。**不兼容**的是"以其他管理员账户运行"的工具（见 §5） |
| **凭证访问边界** | 任何获得 `Administrator` 登录会话的主体都可读两个秘密文件。**这是本方案的主要弱点**：边界等于"管理员边界" |
| **新增账户自身凭据生命周期** | **无新增凭据**（这是最大优点） |
| **回滚方式** | `icacls <dir> /inheritance:e` + `/remove:g` 撤销显式 ACE；或 `icacls /restore` 用事前导出的 ACL 备份文件（`icacls /save`） |
| **本机可验证性** | 高：`icacls` 直接读；不依赖新账户 |

### 2.2 方案 B：专用本地账户 `gcos_credgen` + `SYSTEM`

| 维度 | 内容 |
|---|---|
| **ACL 主体** | `.<主机>\gcos_credgen`（`(OI)(CI)F`）、`SYSTEM`（`(OI)(CI)F`）、**移除 `Administrator`** |
| **运行权限** | 需为该账户授予"作为批处理作业登录"（`SeBatchLogonRight`）或用 `runas /savecred`；需可执行 `psql`/`python`（通常需 `Users` 组，而该组在目录 ACL 上无权限，不影响执行） |
| **备份任务兼容性** | **破坏性**：备份若以 `Administrator` 运行 → **被拒**；必须改为以 `SYSTEM` 或 `gcos_credgen` 运行。**这正是 R-20 的具体形态** |
| **凭证访问边界** | 收窄为"能以 `gcos_credgen` 身份运行的主体"。**理论收益明确**：日常管理员（人）不再直接可读 |
| **新增账户自身凭据生命周期** | **引入递归问题（R-23）**：该账户的密码本身是一个新秘密。存哪里？→ 若存文件，又需要一个受保护的位置（回到原点）；若存 LSA Secret，需管理员权限读取（鸡生蛋）；若用 `runas /savecred`，凭据进入凭据管理器（又一个未审查的存储） |
| **回滚方式** | 删除本地账户 + 恢复目录 ACL；但**若备份已改为以该账户运行，删除账户会同时打断备份** |
| **本机可验证性** | 低：本轮禁止创建账户 |
| **致命问题** | 它把"保护一个秘密"变成"保护一个秘密 + 一个能读该秘密的账户凭据"，**净复杂度上升、净风险不确定** |

### 2.3 方案 C：无密码的服务身份（虚拟服务账户 / gMSA）

| 维度 | 内容 |
|---|---|
| **ACL 主体** | `NT SERVICE\gcos_credgen`（虚拟账户）或 `DOMAIN\gcos_credgen$`（gMSA） |
| **运行权限** | 必须把 `credgen` **注册为 Windows 服务**（SCM 才能提供虚拟账户令牌）；或加入域并使用 gMSA |
| **备份任务兼容性** | 需重新设计触发方式（服务 + 事件/队列），不再是"人工跑一条命令" |
| **凭证访问边界** | **最优**：无自管密码，密码由 LSA/AD 轮换 |
| **新增账户自身凭据生命周期** | **无**（这是相对 B 的决定性优势） |
| **回滚方式** | 卸载服务 + 恢复 ACL |
| **代价** | `credgen` 从"运维命令"变成"常驻服务"：需 SCM 注册、启动类型、失败重启策略、日志落盘、服务账户权限（`SeServiceLogonRight`）、以及**一个新的常驻进程面**（本身就是攻击面） |
| **本轮适用性** | **不适用**：本轮与下一阶段都是**人工触发的凭证轮换**，不是常驻服务。为一个每次运行 3 秒的命令注册服务，是过度工程 |

---

## 3. 推荐：方案 A，并把 D-15 转为"触发条件"

### 3.1 推荐理由（按权重排序）

| # | 理由 |
|---|---|
| 1 | **不引入新的凭据**。B 的递归问题（R-23）没有干净解法，而"没有凭据"胜过"凭据管理得好"。 |
| 2 | **威胁模型不匹配**。本设计要防的是"秘密进入 argv/日志/备份/仓库"，**不是**"本机管理员偷看"。若攻击者已是本机管理员，他可以直接读 `credgen` 进程内存（R-21 REV2 / U-20），ACL 收窄**挡不住**。方案 B 的核心收益在这个威胁模型下接近于零。 |
| 3 | **验收可执行**。A 的判据可以用 `icacls` 当场断言；B/C 需要先做系统级变更，而变更本身需要另一轮授权，形成循环。 |
| 4 | **回滚成本最低**。A 的回滚是两条 `icacls`；B 的回滚要动账户，且可能已与备份耦合。 |
| 5 | **B/C 的真正价值在"无人值守"场景**。当前 `credgen` 是人手动执行的；一旦它变成服务（方案 C 的形态），价值才成立。 |

### 3.2 D-15 的触发条件（替代"批准/不批准"）

D-15 不应被判为"否决"，而应被判为**"暂不适用，满足下列任一条件时重新评估"**：

| 触发条件 | 说明 | 届时首选 |
|---|---|---|
| T1 `credgen` 转为无人值守（计划任务高频执行 / 服务化） | 人不在场 → "管理员会话"这一前提消失 | **方案 C**（虚拟服务账户），不是 B |
| T2 `.gcos_secrets` 需要被多个不同身份读取 | 边界模糊 → 需要显式主体 | 重新做主体枚举，可能 B |
| T3 出现"必须限制本机管理员读取"的合规要求 | 威胁模型改变 | B 或 C，并接受 R-21 无法消除 |
| T4 备份改为以非 `Administrator`、非 `SYSTEM` 身份运行 | 兼容性破裂 | 先解决备份身份，再谈 ACL |

> **明确写入**：**即使将来采纳 B 或 C，`R-21 REV2`（进程内存驻留）仍然存在**。ACL 收窄只改变"谁能打开文件"，不改变"谁能读内存"。不得把方案 B/C 宣传为"解决了内存暴露"。

### 3.3 目标 ACL 的具体形态（设计要求，本轮不执行）

```
DESIGN-COMMANDS  ——  形状说明，本轮未执行、禁止执行
────────────────────────────────────────────────────────
icacls "C:\Users\Administrator\.gcos_secrets" /save  "%TEMP%\gcos_secrets_acl_backup.txt" /t
    ↑ 先留回滚点（注意：该备份文件本身在 %TEMP%，不是秘密，但含 ACL 结构，用完即删）

icacls "C:\Users\Administrator\.gcos_secrets" /inheritance:r
icacls "C:\Users\Administrator\.gcos_secrets" /grant:r "Administrator:(OI)(CI)F"
icacls "C:\Users\Administrator\.gcos_secrets" /grant:r "NT AUTHORITY\SYSTEM:(OI)(CI)F"
icacls "C:\Users\Administrator\.gcos_secrets" /remove:g "BUILTIN\Administrators" "Users" "Everyone" "Authenticated Users"
────────────────────────────────────────────────────────
```

**逐条说明**：

| 命令 | 为什么必须 | 不做会怎样 |
|---|---|---|
| `/inheritance:r` | 切断来自 `C:\Users\Administrator` 的继承 | 上游 ACL 一改，这里静默跟随（本机 `.gcos_pg16_env` 正是此状态：三项 ACE 全带 `(I)`） |
| `/grant:r "Administrator:…F"` | 唯一业务主体；`(OI)(CI)` 让新建的子文件/子目录继承同一 ACL | 新建的 `.tmp` 会退回默认 ACL |
| `/grant:r "SYSTEM:…F"` | 备份/服务账户需要 | 以 SYSTEM 运行的备份会失败（R-20） |
| `/remove:g BUILTIN\Administrators` | **这是方案 A 的关键一步**：去掉"组"授权，只留"用户"授权 | 任何本地管理员组的成员（可能包含非预期账户）都能读 |
| **不设** `/deny "NT AUTHORITY\NETWORK"` | **本轮撤销第 3 轮的这条建议**：显式 deny ACE 优先级最高，会连带阻断本机回环/服务访问，且难以诊断。断继承 + 只授两个主体已经排除了网络身份 | 若照抄第 3 轮，可能在备份或服务场景产生难以定位的拒绝 |

> **注意**：`/remove:g "BUILTIN\Administrators"` 之后，**以 `Administrator` 用户**运行的进程仍可访问（用户 ACE 命中），**以 SYSTEM** 运行的进程仍可访问（SYSTEM ACE 命中）。被拒绝的是"其他管理员账户"和"管理员组令牌未包含 Administrator 用户的情况"——后者在正常登录下不存在。

---

## 4. 验收判据（替换 D-12 原文，消除冲突）

| # | 判据 | 判定方式 |
|---|---|---|
| A-1 | `icacls <dir>` 输出中**无 `(I)`** | 文本匹配 |
| A-2 | 主体集合 **⊆ {`Administrator`, `NT AUTHORITY\SYSTEM`}** | 解析 ACE 行 |
| A-3 | **不含** `Everyone` / `Users` / `Authenticated Users` / `BUILTIN\Administrators` / `NETWORK` | 文本匹配 |
| A-4 | 两个主体的权限均含 `(F)` 且带 `(OI)(CI)` | 文本匹配 |
| A-5 | 目录 **Owner** = `Administrator`（不是 `Administrators` 组） | `icacls` 输出或 `Get-Acl` |
| A-6 | **文件级**：`app-db.env` 与 `admin.pgpass` 的 ACE 与目录一致（继承而来、无独立 ACE） | 每次替换后重跑 |
| A-7 | 以 `Administrator` 运行的备份**实测仍可读取**该目录 | 只读 `dir` + 打开一个测试文件（非秘密） |

**A-7 必须在断继承之后、写入任何秘密之前执行**。顺序错了（先写秘密再验备份）会导致"验不过就回滚"，而回滚时秘密已经落盘。

---

## 5. 备份兼容性的精确边界（R-20 落地）

| 备份运行身份 | 断继承 + 方案 A 后 | 说明 |
|---|---|---|
| `Administrator`（当前实际） | **可访问** | 用户 ACE 命中 |
| `NT AUTHORITY\SYSTEM` | **可访问** | SYSTEM ACE 命中 |
| `NT AUTHORITY\LOCAL SERVICE` / `NETWORK SERVICE` | **不可访问** | 若备份改用这两个身份 → 破裂 |
| 其他管理员账户（如 `Admin2`） | **不可访问** | **这是设计意图**，须写入运维手册 |
| 域账户（若加入域） | **不可访问** | 同上 |

**必须写入运维手册的一句话**：**`.gcos_secrets` 不是"管理员都能读"的目录，它只对 `Administrator` 与 `SYSTEM` 开放。** 这条容易被后来的运维当成故障去"修"（把 Administrators 加回去），因此必须在手册里显式声明为**预期行为**。

---

## 6. 与 `0600` 表述的清理

`ERRATA_ROLE_M:154` 的"写入 `admin.pgpass.tmp`（**0600**，同目录）"必须删除 `0600`。原因：

| 事实 | 后果 |
|---|---|
| Windows 的 `open(path, "w", 0o600)` **只影响"只读"属性位**，不设置 DACL | 实施者会以为已加固 |
| 文档明确 Windows 对 pgpass **不做权限检查** | 没有安全网，配置错了不报错 |
| 唯一控制点是**父目录的继承 ACL** | 文件自身在创建瞬间无法加固（Python 无 `SECURITY_ATTRIBUTES`） |

**替换表述**：`admin.pgpass.tmp` 与 `admin.pgpass` 的 ACL **由父目录 `.gcos_secrets` 继承而来**，创建后立即以 `icacls` 断言 A-1/A-2/A-3/A-6。

---

## 7. 结论

| 核验项 | 判定 |
|---|---|
| 冲突是否已裁决 | **PASS**（推荐 A，D-12 判据改写为 A-1..A-7） |
| 推荐方案是否有明确主体集合 | **PASS**（`{Administrator, SYSTEM}`，断继承） |
| 备份兼容性是否已界定 | **PASS**（§5 五种身份逐条） |
| 新增账户的凭据生命周期 | **PASS**（方案 A 无新增凭据；B 的递归问题已登记 R-23） |
| 回滚方式 | **PASS**（`icacls /save` + `/inheritance:e` + `/remove:g`） |
| 是否擅自创建账户或改 ACL | **否**（§3.3 全部为形状说明，未执行） |
| 本机实测 ACL | **UNKNOWN**（`.gcos_secrets` 尚不存在；U-18） |
| 本项判定 | **PASS** |

**需创始人裁决**：确认采纳方案 A（推荐），并将 D-15 转为 §3.2 的四个触发条件。若创始人选择 B 或 C，则 `D-12` 的判据必须同步改写，且需新增一轮"账户与凭据"设计。

---

*本文件为 Rev3 静态设计修订。所有 `icacls` 命令为形状说明，本轮未执行；未创建 Windows 用户、未修改任何 ACL。*
