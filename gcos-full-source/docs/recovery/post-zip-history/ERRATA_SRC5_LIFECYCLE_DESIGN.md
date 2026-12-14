# SRC-5 凭证文件生命周期设计（REV3）

**归属**：`GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-LIFECYCLE-ERRATA-002`（E-06）
**状态**：`DESIGN ONLY — NOT AUTHORIZED FOR EXECUTION`
**前提**：第 2 轮勘误把 SRC-5 定为 `C:/Users/Administrator/.gcos_pg16_env/app-db.env`。**本文件推翻该位置**，理由见 §2。

---

## 0. 一页结论

| 问题 | 结论 |
|---|---|
| 第 2 轮选定位置是否可用 | **不可用**。该目录是备份源 `pg_env_and_dumps` 的扫描根 → SRC-5 会被每轮复制进 `I:\GCOS` |
| 建议位置 | `C:/Users/Administrator/.gcos_secrets/`（经包含性验证：**不被 34 个目录型备份源中的任何一个覆盖**） |
| 现有 `db.env` 是否已在备份中 | **是**（`GCOS_BACKUP_20261130_005135/database_backups/PG_ENV_AND_PRE_MIGRATION_DUMPS/db.env`）→ 既有暴露，本任务不能修 |
| ACL 现状 | 仅 `SYSTEM` / `Administrators` / `Administrator` 三段，**全部为继承 `(I)`**，含 `Administrators` |
| 建议 ACL | 断继承 + 仅 `Administrator`（完全控制）+ `SYSTEM`（完全控制）；移除 `Administrators` 继承项 |
| 备份排除如何留痕 | **仅登记路径 + 文件名集合哈希 + 源清单哈希 + 包含性判定布尔**；不登记内容、大小、内容哈希 |
| 恢复方式 | **不做文件级恢复**（该文件不进备份）。恢复 = 重新供给（rotate/init），再以 T-08 认证门验证 |
| 临时文件 | 允许，但**必须同目录、同 ACL、`credgen` 独占命名、启动时清理**；禁止写入 `E:/tmp`（是备份源）与系统 `%TEMP%` |

---

## 1. 结论第一条：SRC-5 的位置不是"偏好"，是"边界"

第 2 轮把 SRC-5 放在 `.gcos_pg16_env/`，理由是"与凭证目录同级，便于整体隔离与删除"。这个理由在**访问控制**维度成立，但在**备份边界**维度直接失效。

### 1.1 取证（VERIFIED）

`GCOS_BACKUP_SYSTEM/config.json` 的 `sources[]` 中有一条：

```
id          : pg_env_and_dumps
type        : dir
path        : C:/Users/Administrator/.gcos_pg16_env
bucket      : database_backups
subdir      : PG_ENV_AND_PRE_MIGRATION_DUMPS
description : PG 环境脚本与 db.env（含真实 APP_PASSWORD/POSTGRES_PASSWORD）以及 4 份迁移前
              pg_dump 自定义格式备份（PGDMP）。敏感度等同数据库本体，备份介质须同级保密。
```

也就是说：**该目录被整目录、递归、无条件纳入备份**，且其 `description` 字段本身已承认其中含真实口令。

### 1.2 后果（VERIFIED，已实测）

```
I:/GCOS/GCOS_BACKUP_20261130_005135/database_backups/PG_ENV_AND_PRE_MIGRATION_DUMPS/
    ├── 01-create-test-role-db.sh
    ├── db.env                      ← 真实 POSTGRES_PASSWORD + APP_PASSWORD
    ├── pre_T1T12_002_*.dump
    ├── pre_T1T12_*.dump
    ├── pre_cart_t1_003_*.dump
    └── pre_public_store_index_recovery_*.dump
```

若 SRC-5 沿用第 2 轮位置，下一轮备份就会在那个目录里多出 `app-db.env`，且**同时进入 ZIP 与 manifest**（manifest 会把文件名写进 `I:\GCOS`，即使文件本身后来被删，文件名仍留在历史清单里）。

这与 `GCOS-PERMANENT-BACKUP-POLICY-001` 的"`I:\GCOS` 只存备份，不得存放凭证文件"**直接冲突**：备份里的凭证文件，仍然是凭证文件。

---

## 2. 建议位置与验证方法

### 2.1 候选与判定

判定方法（**可复现，非猜测**）：把候选路径与 34 个目录型源的 `path` 逐一做**路径包含性测试**——候选是否等于某源、或是否位于某源之下。

| 候选路径 | 判定 | 覆盖它的源 |
|---|---|---|
| `C:/Users/Administrator/.gcos_pg16_env` | **被覆盖** | `pg_env_and_dumps` |
| `E:/tmp` | 被覆盖 | `tmp_intermediates` |
| `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/**` | 被覆盖 | `workspace_full` 等 13 条 |
| `C:/Users/Administrator/.workbuddy/**` | 被覆盖 | `conversation_*` / `workbuddy_*` |
| `C:/Users/Administrator/Downloads/GCOS*` | 被覆盖 | `dl_*` |
| **`C:/Users/Administrator/.gcos_secrets`** | **不被覆盖** | 无 |
| `C:/Users/Administrator/AppData/Local/Temp` | 不被覆盖 | 无（但**仍禁止**用作秘密暂存，见 §5） |
| `I:/GCOS` 内任何位置 | 不被覆盖（非源） | 无（但**明令禁止**：违背"只存备份"） |

**结论**：`C:/Users/Administrator/.gcos_secrets/` 是当前源清单下唯一同时满足"不在备份范围"且"不在备份仓库内"的稳定位置。取证时该目录**尚不存在**（未创建，符合"本任务不改环境"）。

### 2.2 位置不是永久保证——必须配一条复检控制

源清单会变（本轮之前就刚从 25 条扩到 52 条）。因此：

> **控制 B-1（备份边界复检）**：任何新增/修改备份源的变更，**必须**重跑包含性检查，并断言 `SRC-5` 所在目录不在任何源的包含域内。检查结果为 `FAIL` 时，备份任务的发布门禁必须拒绝发布。

这条控制写进 D-13（见主报告 §5），因为"位置安全"是**当前源清单的函数**，不是常量。

### 2.3 文件布局

```
C:/Users/Administrator/.gcos_secrets/            ← 目录，ACL 见 §3
    app-db.env                                   ← SRC-5，唯一键 APP_DB_PASSWORD，0600
    app-db.env.tmp                               ← 仅写入期存在（§5）
    admin.pgpass                                 ← E-07 的 ROLE-M 凭据载体（见该文件）
    credgen.journal                              ← 崩溃恢复意图日志（非秘密，见 E-08）
```

> **为什么 SRC-5 与 admin.pgpass 放在同一目录**：两者都是秘密，共享同一套 ACL 与同一个"备份边界"判定。分成两个目录会引入两套 ACL、两次包含性检查，收益为零、出错面翻倍。

---

## 3. Windows ACL 要求

### 3.1 现状（VERIFIED，`icacls` 只读查询）

```
C:/Users/Administrator/.gcos_pg16_env
    NT AUTHORITY\SYSTEM:(I)(OI)(CI)(F)
    BUILTIN\Administrators:(I)(OI)(CI)(F)
    MS-UDGECUFEXYMS\Administrator:(I)(OI)(CI)(F)
```

三个问题：

1. **全部带 `(I)`** = 全部**继承**自 `C:\Users\Administrator`。继承意味着上游 ACL 一改，这里静默跟着改——安全属性不可控。
2. 含 `BUILTIN\Administrators`。管理员本来就能提权，这条不是"漏洞"，但它把"能读这个秘密的集合"从"当前用户"扩大到"任何能提权的账户"，违背最小权限。
3. 无审计（SACL）。读失败/读成功都无痕迹。

### 3.2 目标 ACL（设计要求，**本轮不执行**）

| 步骤 | 命令形状（`DESIGN ONLY`） | 目的 |
|---|---|---|
| 断继承并移除继承项 | `icacls <dir> /inheritance:r` | 安全属性不再随上游漂移 |
| 仅授予当前用户完全控制 | `icacls <dir> /grant:r "%USERNAME%":(OI)(CI)F` | 唯一业务主体 |
| 仅授予 SYSTEM 完全控制 | `icacls <dir> /grant:r "NT AUTHORITY\SYSTEM":(OI)(CI)F` | 备份/服务账户需要 |
| 显式拒绝网络身份 | `icacls <dir> /deny "NT AUTHORITY\NETWORK":(OI)(CI)F` | 阻断远程路径读取 |
| 打开失败审计 | `icacls <dir> /audit ...`（需 `SeSecurityPrivilege`） | 提供读痕迹（属可选增强） |

**判据**：`icacls <dir>` 输出中**不得出现 `(I)`**，且主体集合 ⊆ `{当前用户, SYSTEM}`。

### 3.3 文件级要求

| 要求 | 判据 |
|---|---|
| SRC-5 与 `admin.pgpass` 均为 `0600` 等价（仅属主 + SYSTEM） | 文件级 `icacls` 无 `(I)`、无 `Everyone`、无 `Users` |
| 不允许 `Everyone` / `Users` / `Authenticated Users` 出现在任何一项 | 主体白名单检查 |
| 文件属性：非只读、非系统、非隐藏**不强制** | 隐藏属性不构成安全控制（`dir /a` 即见），不得以"隐藏"替代 ACL |

> **不要用"隐藏文件"当安全措施**。这是常见误判：`.gcos_pg16_env` 名字以点开头，在资源管理器里不显示，但在 `dir /a`、任何备份工具、任何脚本遍历中都是普通文件。本设计的全部安全性来自 **ACL + 备份边界**，与文件名无关。

---

## 4. 备份收集面：程序层面到底会不会捡到 SRC-5

### 4.1 文件发现机制（VERIFIED，读源码）

`gcos_backup.py:183-215` 的 `iter_source()`：

```python
for dp, dn, fn in os.walk(p):
    dn[:] = sorted(d for d in dn if d not in excludes)
    for name in sorted(fn):
        fp = Path(dp) / name
        if globs and not any(fnmatch.fnmatch(name, g) for g in globs):
            continue
        rel = os.path.relpath(fp, p).replace(os.sep, "/")
        out.append((fp, rel))
```

| 特性 | 事实 | 对 SRC-5 的含义 |
|---|---|---|
| 递归 | `os.walk(p)` 全树 | 子目录也会被扫 |
| 排除粒度 | `excludes` = `exclude_dirs` = `{node_modules, __pycache__, .git}`，只比**目录名** | `.gcos_secrets` 这种名字不在排除表内 → **不会被排除** |
| 隐藏文件 | 无"以 `.` 开头即跳过"的逻辑 | `.env` 类文件**照收**（这正是 `db.env` 进备份的原因） |
| `include_globs` | 按**basename** 过滤（`fnmatch.fnmatch(name, g)`），且仅当源配置了该字段 | `pg_env_and_dumps` **未配置** globs → 全收 |
| 符号链接 | `os.walk` 默认 `followlinks=False`；**Windows junction / 重解析点**行为未核验 | **UNKNOWN**（见 §7） |

### 4.2 ZIP 打包范围（VERIFIED）

`gcos_backup.py:91` 对 **staging 目录**做遍历打包。因此链条是：

```
源目录 → (逐文件复制) → staging（I:/GCOS/.staging） → ZIP → I:/GCOS/<BACKUP_ID>/
```

**staging 本身也在备份仓库内**（`I:/GCOS/.staging`）。这意味着即使最终 ZIP 里被清理，**staging 期的副本仍然是明文落地**。所以"事后从 ZIP 里删掉"不是补救手段，唯一有效的控制是**不让它进入源**。

### 4.3 结论

| 问题 | 结论 |
|---|---|
| 现有备份脚本会收集 SRC-5 吗 | **会**——只要 SRC-5 位于任一源目录内。程序层无文件名黑名单 |
| 能否靠改配置排除 | 能（新增 `exclude_dirs` 项或改 `include_globs`），但**本任务禁止改备份脚本/配置**，且改配置会让"边界"依赖配置正确性 |
| 因此选哪条路 | **靠位置**：SRC-5 置于任何源之外 + 控制 B-1 复检 |
| manifest 会不会泄露 | 会泄露**文件名**（若被收集）。位置正确时不发生 |

---

## 5. 临时文件、异常退出与崩溃残留

任务明确要求防"临时副本与恢复副本"。这里必须把"允许"与"禁止"划清。

### 5.1 允许的位置（白名单，唯一）

| 用途 | 路径 | 生命周期 |
|---|---|---|
| 原子替换暂存 | `C:/Users/Administrator/.gcos_secrets/app-db.env.tmp` | 从写入到 rename，最长一次操作 |
| 意图日志 | `C:/Users/Administrator/.gcos_secrets/credgen.journal` | 常驻（非秘密） |

**判据**：`tmp` 必须与 `app-db.env` **同目录**——因为 Windows 的 `os.replace()` 只在同一卷内保证原子性；跨卷退化为"复制 + 删除"，中间存在半文件状态。

### 5.2 禁止的位置（黑名单，逐条给理由）

| 禁止位置 | 理由 |
|---|---|
| `E:/tmp` | **是备份源**（`tmp_intermediates`）→ 临时文件会被打包 |
| 项目树 `E:/AI智能/.../GCOS_WORKSPACE_20261127/**` | 是 `workspace_full` 等 13 条源 → 同上 |
| `%TEMP%` / `%LOCALAPPDATA%\Temp` | 不在备份源内，但**多进程可枚举、清理工具会扫、崩溃后长期残留** |
| `I:/GCOS/**`（含 `.staging`） | 违背"只存备份"；且 staging 会被 ZIP |
| 任何 `.bak` / `.old` / `.1` 恢复副本 | 恢复副本 = 又一份明文；本设计**不存在文件级恢复**（§6），故不需要副本 |
| 系统回收站 | 删除应通过 `os.remove`（不进回收站），避免"删了但还在" |

### 5.3 异常退出与残留清理

| 场景 | 残留 | 处理 |
|---|---|---|
| 正常退出 | 无 | — |
| 写入 `.tmp` 时崩溃 | 半个 `.tmp`（含部分明文） | **下次启动第一步**：无条件删除 `app-db.env.tmp`（不解析、不校验、不保留） |
| rename 前崩溃 | 完整 `.tmp` | 同上（删除后重新生成新值；**不复用** `.tmp` 内容，避免"陈旧值"风险） |
| rename 后崩溃 | 无 `.tmp` | — |
| 进程被强杀（`TerminateProcess`） | 同上 | 同上 |
| 机器断电 | 同上，且 journal 可能停在中间相 | 见 E-08 矩阵 |

> **为什么"下次启动无条件删除 `.tmp`"而不是"尝试复用"**：复用需要判断 `.tmp` 是否完整，而判断完整性要么需要校验和（= 对秘密做哈希，形成确认 oracle），要么需要重新解析（增加代码路径）。删除重建的成本只是"再生成一个随机口令"，收益是**彻底消除一类判断错误**。这是本设计有意选择的"以简单换安全"。

### 5.4 清理的责任边界

- `credgen` **自己**负责清理自己的 `.tmp`（启动即清理，退出前再清理一次）。
- **不依赖**外部清理脚本、系统清理、人工删文件——任何依赖人工的清理都会在"人忘了"时失效。
- **不进入回收站**：用 `os.remove`/`os.unlink` 而非 `send2trash`；用 `os.replace` 覆盖而非"先删后写"。

---

## 6. 恢复策略（关键：不做文件级恢复）

### 6.1 为什么不做

任务要求"如何恢复 SRC-5，以及恢复后如何验证其可用性而不输出秘密"。**答案的第一句是：不从备份恢复。**

原因：SRC-5 被**有意排除**在备份之外（§2）。若它出现在备份里，说明 §2 的控制已失效——此时从备份恢复等于把"控制失效"正常化。**没有副本，就没有"从副本恢复"这条路**，这是设计意图而非缺陷。

### 6.2 三种"丢失/不一致"情形的处理

| 情形 | 判定依据 | 处理 | 是否需创始人授权 |
|---|---|---|---|
| **文件丢失，DB 口令未知** | 文件不存在 | 执行 `credgen rotate --new`（生成新值 + 写文件 + 改 DB），随后 T-08 验证 | **需要**（生产写入） |
| **文件在，DB 口令不同** | T-08 认证失败（仅输出布尔 + SQLSTATE 类） | 同上（向前修复） | **需要** |
| **文件在且可用** | T-08 认证成功 | 无需动作 | — |

### 6.3 验证可用性而不输出秘密

验证只有一种合规方式：**以 ROLE-A 身份做一次认证**（T-08）。它的输出被严格限制为：

- 布尔：`auth_ok = true/false`
- 失败时的 SQLSTATE **类别**（如 `28P01` = invalid_password）
- `current_user`、`transaction_read_only` 等**非秘密**断言

**禁止**：把口令哈希后比对（形成确认 oracle）、把口令长度/前缀打印出来、把连接串（含口令）打进日志。

> 这条与第 2 轮 T-08 完全一致，无需改动；此处只是明确"验证"这个词在本设计中的唯一合法实现。

---

## 7. UNKNOWN 与残余风险

| 编号 | 事项 | 为何 UNKNOWN | 影响 |
|---|---|---|---|
| **U-7** | `os.walk` 是否穿越 Windows junction / 重解析点 | 需实测（本任务禁止创建链接） | 若某源目录内含指向 `.gcos_secrets` 的 junction，包含性检查会漏判。缓解：B-1 复检时同时检查 reparse point（`fsutil reparsepoint query`，只读） |
| **U-8** | `I:/GCOS/.staging` 是否在失败后被清理 | 需读备份程序失败路径（已读，但异常路径未全覆盖） | staging 残留会让"未入 ZIP"的文件仍留在仓库内。缓解：备份后核验 `.staging` 为空 |
| **U-9** | Windows 上 libpq 对 `passfile` 的权限检查缺失（见 E-07）如何被我们的 ACL 兜住 | 文档明确"Windows 不做权限检查"，但未规定"检查失败"的行为 | ACL 必须由我们保证；否则宽松 ACL 会静默生效 |
| **U-10** | 现有 `db.env` 已在历史备份中，且 `managed_count=80` 远超 `retention=20` | 历史备份不可清理（任务禁止），保留策略未裁决 | 暴露窗口持续存在，见 R-18 |

**残余风险（必须登记，不得宣称已消除）**

| 编号 | 风险 | 说明 |
|---|---|---|
| **R-18** | `db.env` 的明文已在 `I:\GCOS` 的历史备份中 | 至少 `GCOS_BACKUP_20261130_005135` 及之前多份。修复路径只有"轮换使其失效"，且旧备份不可删（策略未裁决） |
| **R-19** | SRC-5 位置安全性依赖"源清单不变" | 由 B-1 复检兜住，但复检本身是人/流程执行 |
| **R-20** | ACL 断继承属系统级变更，可能影响其他工具（如某些备份/同步程序以 Administrators 身份运行） | 需在实施期先做干跑并记录回滚命令（`icacls /restore`） |

---

## 8. 与本轮其他文件的关系

| 文件 | 关系 |
|---|---|
| `ERRATA_ROLE_M_SECRET_TRANSPORT_DESIGN.md` | `admin.pgpass` 与本文件共用同一目录与 ACL；E-07 的传输路径依赖本文件 §3 的 ACL |
| `ERRATA_CREDGEN_CRASH_RECOVERY_MATRIX.csv` | 本文件 §5 的 `.tmp` 与 journal 是 E-08 矩阵的状态变量 |
| `ERRATA_AC26_SECURITY_ACCEPTANCE_REV2.md` | 本文件 §4 的"备份收集面"是 AC-26 新增检查项之一 |

---

*本文件为设计产物。`icacls` / `os.replace` / `fsutil` 命令均为形状说明，不可直接执行；"位置安全"不等于"秘密安全"。*
