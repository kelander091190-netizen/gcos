# GCOS_MVP05_S2 — `GCOS_APP` 凭证生命周期：设计收口报告（Rev3）

**任务编号**：`GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-DESIGN-CLOSURE-001`
**任务性质**：READ-ONLY DESIGN CLOSURE REVIEW（纯静态设计修订；**不是实施授权**）
**基线**：第 1–4 轮全部交付物，**13 份基线文件逐份核验未改动（13/13 UNCHANGED，见 §1）**
**本轮产出**：6 份 Rev3 文件 + 2 份台账/裁决表 + 1 份 SHA-256 清单

---

## 0. 结论摘要（先回答必答问题）

> **问：`GCOS_APP` 凭证生命周期是否已经具备受控实施条件？如果仍未具备，具体还剩哪些阻断项？**

**答：设计层已具备；实施层尚缺 3 项裁决 + 1 项环境前置。**

第 4 轮列出的 9 项阻断 **B-1 ~ B-9，本轮全部在设计与文档层面关闭（9/9 PASS）**。收口过程中有三处不是"补文档"，而是**改了设计本身**：

| # | 收口前的说法 | 收口后的说法 | 性质 |
|---|---|---|---|
| 1 | "COMMIT 应答丢失 → 自动重放 1 次，看能不能收敛" | **"先读代次再动手"**：`G=J` 是"确定未提交"，`G=J+1` 是"确定已提交" | **风险模型改变**（从"赌一次"变成"判定"） |
| 2 | "`.tmp` 崩溃后无条件删除" vs "直接 rename 复用"（两条相反指令） | **".tmp 存亡由数据库代次决定"**：`G=J+1` 必须保留（它是唯一明文副本），`G=J` 才可删 | **矛盾消解** |
| 3 | "ACL 主体 ⊆ {当前用户, SYSTEM}" 与 "引入专用账户"（判据冲突） | **主体集合写死为 `{Administrator, SYSTEM}`**，专用账户转为四个触发条件 | **判据统一** |

**仍剩的阻断（4 项，其中 3 项是裁决，1 项是环境验证）**：

| # | 阻断项 | 类型 | 谁能解 |
|---|---|---|---|
| **R1** | **D-16**（`COMMENT ON ROLE` 承载代次）未裁决 | 裁决 | 创始人 |
| **R2** | **D-12（修订判据）+ D-15（转为触发条件）** 未联合裁决 | 裁决 | 创始人 |
| **R3** | **D-18**（AC-28 三项条件）未裁决 | 裁决 | 创始人 |
| **R4** | `.gcos_secrets` 的**实测 ACL**（U-18）与备份兼容性（A-7）未验证 | 环境 | T-16 执行后 |

**另有 3 项不可消除的残余**（**不阻断**，但必须由创始人书面接受）：`R-27`（重命名断电持久性 UNKNOWN）、`U-19`（Windows dump/页面文件）、`U-20`（EDR/管理员读内存）。它们不是"待办"，而是**本设计的固有边界**。

**因此准确表述是**：**D-16/D-12/D-15/D-18 一经批准，且 T-16 的 ACL 实测通过，即可进入受控实施**（T-15 → T-16 → T-06/T-07 → T-19）。在此之前不得启动 T-06/T-07。

---

## 1. 基线完整性核验（本轮未改动任何历史文件）

方法：对 13 份基线文件重算 SHA-256，与既有清单登记值逐份比对。**结果 13/13 UNCHANGED**：

| 轮次 | 文件 | SHA-256（前 16 位） | 状态 |
|---|---|---|---|
| 第 4 轮 | `GCOS_MVP05_S2_CREDENTIAL_IMPLEMENTATION_READINESS_REVIEW_001.md` | `c1471eceb42d6ab7…` | 未变 |
| 第 4 轮 | `READINESS_R1_COMMIT_IN_DOUBT_CONCURRENCY.md` | `9a66a4f5678b05f5…` | 未变 |
| 第 4 轮 | `READINESS_R2_NTFS_ATOMIC_REPLACE_AND_RECOVERY.md` | `fbdae665a8c10de1…` | 未变 |
| 第 4 轮 | `READINESS_R3_LIBPQ_PASSFILE_WINDOWS.md` | `6c520599c2cd8bca…` | 未变 |
| 第 4 轮 | `READINESS_R4_SECRET_MEMORY_BOUNDARY.md` | `7e10168a1467fd9f…` | 未变 |
| 第 4 轮 | `READINESS_RISK_AND_DECISION_DELTA.csv` | `2ea41fada0da80b4…` | 未变 |
| 第 3 轮 | `GCOS_MVP05_S2_CREDENTIAL_LIFECYCLE_ERRATA_002.md` | `ecd7821bd2581c05…` | 未变 |
| 第 3 轮 | `ERRATA_SRC5_LIFECYCLE_DESIGN.md` | `559cb37201327e9a…` | 未变 |
| 第 3 轮 | `ERRATA_ROLE_M_SECRET_TRANSPORT_DESIGN.md` | `39a1f328951da3ff…` | 未变 |
| 第 3 轮 | `ERRATA_CREDGEN_CRASH_RECOVERY_MATRIX.csv` | `c96b69de2b9686d6…` | 未变 |
| 第 3 轮 | `ERRATA_AC26_SECURITY_ACCEPTANCE_REV2.md` | `1480246d8637ebce…` | 未变 |
| 第 3 轮 | `ERRATA_PSYCOPG2_LIBPQ_API_CAPABILITY_EVIDENCE.md` | `d88fdfb4799e56da…` | 未变 |
| 第 2 轮 | `GCOS_MVP05_S2_GCOS_APP_CREDENTIAL_SOURCE_DESIGN_ERRATA_REPORT.md` | `022fcd6401e1ae53…` | 未变 |

**所有修订以新增 `CLOSURE_*_REV3` 文件完成，未覆盖任何历史版本，SHA 链完整。**

---

## 2. B-1 ~ B-9 逐项结论

| # | 阻断项 | 判定 | 关闭证据（本报告内的位置） | 需裁决 | 阻断后续实施 |
|---|---|---|---|---|---|
| **B-1** | 并发锁与代次隔离 | **PASS** | `CLOSURE_B1` §2 三层表、§5.2 七问、§5.3 判定表、§5.5 OID 锚定 | **是（D-16）** | 是（D-16 不批则降 FAIL） |
| **B-2** | 文件与 journal 持久化 | **PASS**（2 项 UNKNOWN 保留） | `CLOSURE_B2` §1 四层拆分、§2 五个 API 逐条、§3 journal、§4.1 `.tmp` 规则 | 否 | 否 |
| **B-3** | 崩溃矩阵与恢复策略 | **PASS** | `CLOSURE_B3_CRASH_RECOVERY_MATRIX_REV3.csv`（24 场景 × 11 列） | 否 | 否 |
| **B-4** | ACL 主体冲突 | **PASS** | `CLOSURE_B4` §2 三方案、§3 推荐 A、§4 判据 A-1..A-7 | **是（D-12+D-15 联合）** | 是 |
| **B-5** | `passfile` 规则 | **PASS** | `CLOSURE_B5_B9` B-5（5 小节 + 6 条契约） | 否 | 否 |
| **B-6** | 秘密边界 | **PASS** | `CLOSURE_B5_B9` B-6（六层 + 12 条禁用 + 12 条扫描规则 + 7 项人工审查） | 否 | 否 |
| **B-7** | 临时文件与 ACL | **PASS** | `CLOSURE_B5_B9` B-7（7 条规定 + 4 项断言） | 否 | 否 |
| **B-8** | journal 完整性 | **PASS** | `CLOSURE_B2 §3` + `CLOSURE_B5_B9` B-8（8 条属性 + 交叉核验表） | 否 | 否 |
| **B-9** | SRC-5 有效性验收（AC-28） | **PASS** | `CLOSURE_B5_B9` B-9（三项条件 + 五条红线） | **是（D-18）** | 否（但须在 T-07 前裁决） |

**统计：PASS 9 / FAIL 0 / UNKNOWN 0（阻断层面）；内含 2 项保留 UNKNOWN（D-3 与 `Global\` 互斥体）已在 B-2/B-1 中显式声明。**

---

## 3. 三处真正的设计改动（不是补文档）

### 3.1 代次把 in-doubt 从"不可判定"变成"可判定"

**第 4 轮的问题**：`ALTER ROLE ... PASSWORD` 是 last-writer-wins；COMMIT 应答丢失后，"重放一次"这个动作在并发下**会覆盖别人的凭证**（反例 B）。

**Rev3 的解法**：既然 `ALTER` 与 `COMMENT`（代次 +1）在**同一事务**，那么重连后读到的代次 `G` 就是**事务是否提交的直接证据**：

| `G` 与 `J`（journal 代次） | 结论 | 动作 |
|---|---|---|
| `G = J` | 未提交 | 重做（不是"盲重放"） |
| `G = J + 1` | **已提交** | **不重放**，只补文件侧 |
| `G > J + 1` | 他人推进 | 拒绝（`exit 3`） |
| `G < J` | 代次回退 | 拒绝（`exit 3`） |
| 不可读 | 失去判据 | 停止（`exit 3`） |

**完备性论证**：若另一 credgen 用同一个 `J` 且成功提交，必然使 `G = J+1`（被第二行捕获）；若它失败回滚，则写入未生效，重做仍正确。**没有第三种可能。**

**副作用审查**（任务书要求）：`COMMENT ON ROLE` 需 superuser 或 `CREATEROLE` + `ADMIN OPTION`（PG 16 文档逐字）；**这组权限与"直接改口令"所需的权限完全等价**，因此代次放在这里**不引入任何新的攻击面**。文档同时警告"any user … can see all the comments for shared objects … don't put security-critical information in comments"——代次是**完整性锚点而非机密**，不违反该警告的本意。

**同时明确**：不存在"不修改数据库结构"的持久化代次方案。任何 DB 侧持久状态都要写入 catalog 或表；`COMMENT` 是足迹最小的一个（一个文本字段、无 DDL、可逆、不进单库 `pg_dump`）。

### 3.2 `.tmp` 的存亡由数据库代次决定（消解跨文件矛盾）

第 4 轮发现：`ERRATA_SRC5 §5.3` 说"rename 前崩溃 → 无条件删除、不复用"，`CR-06` 说"tmp 完整 → 直接 rename"。**两条相反指令**。

**Rev3 的解法**：

| DB 侧 | `.tmp` 的地位 | 动作 |
|---|---|---|
| `G = J+1`（**已提交**） | **唯一**的明文副本（DB 只有验证器，不可逆） | **必须保留**，任何"启动即清理"都不得触碰 |
| `G = J`（未提交） | 未生效，删掉只损失一次随机数 | 可删（`§5.3` 在此成立） |
| 判定不了 | — | 保留不动，转 CR-16 |

**"无条件"三个字是错的**；正确的规则是"**仅在代次证明未提交时删除**"。而"证明"的能力来自 §3.1 → **B-2 的这条结论依赖 D-16**。

### 3.3 ACL 主体冲突的裁决

`D-12` 判据 `⊆ {当前用户, SYSTEM}` 与 `D-15` 专用账户**字面冲突**：照原文同时执行，验收必然 FAIL，然后大概率有人"放宽判据"——那是治理里最危险的动作。

**裁决**：主体集合写死为 **`{Administrator, SYSTEM}`**，断继承，并**移除 `BUILTIN\Administrators` 组 ACE**（只留用户 ACE，以 Administrator 运行的备份仍可读）。`D-15` 不判"否决"，转为 **T1~T4 四个触发条件**（无人值守 / 多身份读取 / 合规要求 / 备份身份变更），届时首选**虚拟服务账户（无自管密码）而非自管密码账户**。

**为什么不选专用账户**：它把"保护一个秘密"变成"保护一个秘密 + 一个能读该秘密的账户凭据"（R-23 递归）；而它承诺的收益（限制本机管理员）在本威胁模型下接近于零——**管理员本来就能读进程内存**（R-21 REV2 / U-20）。

---

## 4. 四类证据的分配（继续严格执行区分）

| 等级 | 本轮条目 |
|---|---|
| **① 设计成立** | 三层控制覆盖三反例；代次判定表完备性；`G=J+1` 时 `.tmp` 必须保留；AC-28 三项必要性；ACL 判据 A-1..A-7 |
| **② 官方文档支持** | `pg_advisory_xact_lock` 事务级（"held until the current transaction ends; there is no provision for manual release"）；`COMMENT ON ROLE` 的权限规则与"共享对象注释全集群可见"；`MOVEFILE_REPLACE_EXISTING` 的 ACL 要求与跨卷不搬 SD；`MOVEFILE_WRITE_THROUGH` 的保证范围；`REPLACEFILE_WRITE_THROUGH` = **"This value is not supported."**；`ReplaceFileW` 保留 DACL 与 1176/1177/1175 三码；`FlushFileBuffers` 语义；pgpass 格式/首行匹配/`:` 与 `\` 转义/**Windows 不做权限检查**；`passfile` **文件不存在不报错**；psycopg2 `encrypt_password` 与 `dsn_parameters` 剔除 password、`ConnectionInfo.password` 存在 |
| **③ 本机已验证** | Python 3.13.14 / Windows 11 10.0.26200；`os.replace` 文档串无 atomicity/durability；`os.sync` 不存在；`kernel32` 符号可用（仅 `hasattr`）；`.gcos_pg16_env` 三项 ACE 全带 `(I)`；`%APPDATA%\postgresql` 与 `~/.pgpass` 均不存在；13 份基线哈希未变 |
| **④ 实施后才能验证（UNKNOWN）** | `.gcos_secrets` 断继承后的实测 ACL（U-18）；备份在断继承后能否读取（A-7）；`Global\` 互斥体能否创建（U-21）；`passfile` 在本机 libpq 版本下是否被识别（U-16）；断电后重命名是否丢失（R-27）；WER dump／页面文件是否捕获明文（U-19）；EDR 读取（U-20） |

> **本轮没有任何一条把 ④ 写成 ①/②/③。** 特别地：**设计 PASS ≠ 运行环境 PASS**。B-4 的 ACL 判据是"设计上可断言"，不是"已经断言通过"。

---

## 5. 风险与 UNKNOWN 台账变化

| 编号 | 第 4 轮状态 | Rev3 状态 | 变化说明 |
|---|---|---|---|
| R-18 | 不可消除 | **ACCEPTED（不可消除）** | 无变化 |
| R-19 | 成立 | **MITIGATED（依赖 D-13）** | 增加 reparse point + 清单指纹 |
| R-20 | 成立 | **MITIGATED（B-4 §5）** | A-7 实测 + 手册声明 |
| **R-21** | 不完整 | **REV2（中 → 中高）** | 覆盖 init/rotate/stage-admin 全部；四位置六路径 |
| **R-22** | 一般风险 | **UPGRADED → CR-16** | 双副本不一致＝无法自动判定，必须停机 |
| R-23 | 成立 | **DEFERRED** | D-15 转触发条件 |
| R-24 | 不可消除 | **ACCEPTED** | 本轮全部产物未复述该值 |
| R-25 | 新增 | **CLOSED（设计层）** | AC-28 REV3 三项条件 |
| **R-26** | 新增（阻断） | **CLOSED** | §3.2 由代次裁决 |
| R-27 | 新增 | **OPEN（UNKNOWN 保留）** | 如实保留，配 CR-16 兜底 |
| R-28 | 新增 | **CLOSED（B-6）** | SEC-01 静态阻断 |
| R-29 | 新增 | **CLOSED（CR-15）** | 有界重试后停机 |
| R-30 | 新增 | **CLOSED（B-5）** | 四段字面量 + SEC-09 |
| R-31 | 新增 | **CLOSED（B-5.5）** | 字母表 + 固定长度 |
| **R-32 ~ R-36** | — | **本轮新增** | 人工 COMMENT 覆盖／权限下限抬高／人工绕过／双主机／`icacls` 解析本地化 |
| **U-16 ~ U-20** | UNKNOWN | **保持 UNKNOWN** | 未取得新证据，不得升级 |
| **U-21** | — | **本轮新增 UNKNOWN** | `Global\` 互斥体可创建性 |

**台账完整性：19 项风险（R-18~R-36）+ 6 项 UNKNOWN（U-16~U-21），全部见 `CLOSURE_RISK_REGISTER_REV3.csv`（25 行）。**

---

## 6. 剩余阻断项（完整清单）

### 6.1 必须先裁决（3 项）

| # | 裁决 | 不批的后果 |
|---|---|---|
| **R1** | **D-16** 批准 `COMMENT ON ROLE` 承载代次 | 一切 in-doubt 停机；CR-23（陈旧 journal）无法判定；B-1 降为 FAIL |
| **R2** | **D-12 修订判据 + D-15 转触发条件**（联合） | 无法建目录 → SRC-5 无处安放（BL-1）；验收判据自相矛盾 |
| **R3** | **D-18** 采纳 AC-28 三项条件 | 只能引入内容哈希 → 构成 S4 确认 oracle（**红线，本报告明确不建议**） |

### 6.2 必须先验证（1 项，环境层）

| # | 项 | 由谁在何时验证 |
|---|---|---|
| **R4** | `icacls` 断言 A-1..A-7 通过；并且**以 Administrator 运行的备份仍可读** | T-16 执行后（需先获 D-12 批准）；A-7 必须在**写入任何秘密之前**做 |

### 6.3 不可消除的残余（3 项，需创始人**书面接受**，不阻断）

| # | 项 | 为什么不可消除 |
|---|---|---|
| `R-27` | 重命名元数据的断电持久性 | `os.replace` 无 flags；`REPLACEFILE_WRITE_THROUGH` 不受支持；Windows 无 `os.sync`。**三条路径全部不可达** |
| `U-19` | 页面文件／休眠文件／内存压缩／WER dump | 由系统策略决定，不由 `credgen` 决定 |
| `U-20` | `SeDebugPrivilege` 主体读内存 | 管理员机器上的默认能力，不是漏洞 |

**对这三项的正确态度**：写进验收报告的"已知残余暴露"一节，**不得**用"已加固""已消除"之类的措辞掩盖。

---

## 7. 需创始人裁决的事项（一句话版 + 推荐）

| 编号 | 事项 | 推荐 | 详见 |
|---|---|---|---|
| **D-12** | 建 `.gcos_secrets` + 断继承，判据改为 A-1..A-7 | **批准（修订后）** | `CLOSURE_B4` §4 |
| **D-13** | 备份边界复检 + reparse point + 清单指纹 | **批准（含 +2 前置）** | `CLOSURE_B4` §5 |
| **D-14** | `stage-admin` 一次性物化 | **批准，但按 R-21 REV2 重述范围** | `CLOSURE_RISK_REGISTER_REV3.csv` R-21 |
| **D-15** | 专用非管理员账户 | **本轮不采纳，转四个触发条件** | `CLOSURE_B4` §3.2 |
| **D-16** | `COMMENT ON ROLE` 代次 | **批准**（否则必须关闭自动重放） | `CLOSURE_B1` §5 |
| **D-17** | Win32 持久化方案 | **继续用 `os.replace` + `fsync`**（不引入 FFI） | `CLOSURE_B2` §6 |
| **D-18** | AC-28 三项条件 | **批准** | `CLOSURE_B5_B9` B-9 |

完整的**逐选项利弊与残余风险**见 `CLOSURE_D12_D18_FOUNDER_DECISION_TABLE.csv`（16 行 × 10 列，每个裁决 2–3 个选项）。

---

## 8. 交付物

| # | 文件 | 字节 | SHA-256（前 16 位） |
|---|---|---:|---|
| 1 | `GCOS_MVP05_S2_CREDENTIAL_DESIGN_CLOSURE_001.md`（本文件） | 见清单 | 见清单 |
| 2 | `CLOSURE_B1_CONCURRENCY_AND_GENERATION_REV3.md` | 23,859 | `fc46648e7703f74c…` |
| 3 | `CLOSURE_B2_WINDOWS_PERSISTENCE_REV3.md` | 18,820 | `fda77ad751ef3ff6…` |
| 4 | `CLOSURE_B3_CRASH_RECOVERY_MATRIX_REV3.csv`（24 × 11） | 6,107 | `a635988f6c707683…` |
| 5 | `CLOSURE_B4_WINDOWS_ACL_IDENTITY_DECISION.md` | 13,406 | `3b5143d34aa475f1…` |
| 6 | `CLOSURE_B5_B9_IMPLEMENTATION_ACCEPTANCE_REV3.md` | 20,525 | `ecf4ce3ff70c7432…` |
| 7 | `CLOSURE_D12_D18_FOUNDER_DECISION_TABLE.csv`（16 × 10） | 6,223 | `93574fba269f072a…` |
| 8 | `CLOSURE_RISK_REGISTER_REV3.csv`（25 × 9） | 5,355 | `e3e7767c22c9e4dc…` |
| 9 | `GCOS_MVP05_S2_CREDENTIAL_DESIGN_CLOSURE_SHA256.csv` | 见清单 | —（不含自身，避免自引用） |

---

## 9. 本轮做了什么 / 没做什么

**做了**：逐字取得 PG 16 `COMMENT` 与 advisory lock 文档、复核 B-2 所引 API 文档；把第 4 轮 14 项缺陷逐条落到 9 项阻断的关闭证据；重写崩溃矩阵为 24 场景 × 11 列；把 `.tmp` 矛盾与 ACL 冲突两处**设计级矛盾**消解；生成 7 项裁决的利弊表与 25 行风险台账；核验 13 份基线未改动。

**没做（明令禁止）**：未连接 PostgreSQL；未执行任何 SQL/Migration/`ALTER ROLE`/`CREATE ROLE`；未修改源码/Migration/CI；未安装/下载/升级任何依赖；未生成任何真实 SCRAM 验证器；未读取或比较任何验证器；未读取或输出任何明文密码；**未创建 `.gcos_secrets`**；**未创建 `admin.pgpass`/SRC-5/journal/`.tmp`**；**未修改任何 Windows ACL**；**未创建 Windows 用户**；**未调用任何 Win32 文件写入 API**（`kernel32` 仅做 `hasattr` 存在性探测，未调用）；未修改备份脚本或历史备份；未执行 AUTH GATE / CART-T1 / T1–T12；**未启动 T-15 ~ T-19**。

---

## 10. 判定汇总

| 项 | 结论 |
|---|---|
| B-1 ~ B-9 | **9/9 PASS**（设计层） |
| 最终状态 | **DESIGN CLOSED — READY FOR AUTHORIZATION**（设计收口完成，等待裁决） |
| 是否具备实施条件 | **设计层：是。实施层：缺 3 项裁决 + 1 项环境验证** |
| 是否授予实施权限 | **否**。本任务不是实施授权 |
| 下一步 | 等待创始人就 D-12/D-13/D-14/D-15/D-16/D-17/D-18 书面裁决；裁决后方可启动 T-15/T-16 |

**在创始人书面裁决前，`credgen` 的编码不得开始。**

---

*本文件为 Rev3 静态设计修订产物。全文 SQL / 命令行 / 正则 / 代码均为形状说明，不可执行；未包含任何秘密值。*
