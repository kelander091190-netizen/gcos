# GCOS MVP-05 S2 — gcos_app 凭证来源裁决与治理设计报告

- 任务编号：`GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-SOURCE-DECISION-AND-REMEDIATION-DESIGN-001`
- 任务性质：**纯静态审查 + 架构设计**。不授予任何实施权限。
- 报告时间：2026-11-30（GMT+8）
- 工作区：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`
- 最终状态：**PARTIAL — DESIGN COMPLETE WITH OPEN DECISIONS**
  - 未取 `PASS` 的原因：D-1..D-4 均为待创始人裁决项，且本任务在设计过程中**新发现三项必须由创始人裁决的事实**（D-5 第二处硬编码字面量、D-6 CI 门禁缺口、D-7 角色标识解析）。设计已完成，但设计对象本身尚未获批。

---

## 0. 结论摘要

### 0.1 四句话结论

1. **`0001_auth_tenant.sql` 不需要也不应该修改**。它是冻结 Migration，且其中的 `IF NOT EXISTS` 守卫可以被**绕开而非改写**：只要在迁移前先创建 `gcos_app`，该守卫整段跳过，硬编码字面量永不生效。这是结构性免疫，不是补丁。
2. **凭证耦合的物理位置只有一处代码**：`apps/api/src/db/test-db.config.ts:74` 的 `APP_PASSWORD: 'APP_DB_PASSWORD'` 别名回退。它让 `gcos_test_app` 的口令可以**静默**成为 `gcos_app` 的口令。删掉这一行，耦合即在结构上断裂。
3. **本次新发现第二处硬编码口令字面量**：`apps/api/src/db/database.module.ts:13` 的 `APP_DB_PASSWORD ?? '<开发默认>'` 运行时回退默认值。此前 D-1 的认定只覆盖 `0001_auth_tenant.sql:14` 一处，**低估了范围**。
4. **撤除一项本人先前的错误判断，并替换为一项真实缺陷**：本任务曾一度认为证据档案存在"角色名笔误"，经逐字节核验，**该判断是假阳性**——磁盘上的冻结 SQL、初始化脚本与历史报告在角色标识上彼此一致。真实缺陷是另一个：该角色标识在**磁盘表示**与**工具回显**之间存在两种字符序列（指向同一角色），因此**任何依赖人工键入该角色名的 SQL 都可能指向一个不存在的角色**。本设计据此改用目录派生解析（见 D-7、R-11、AC-20）。

### 0.2 关键量化事实

| 事实 | 值 | 等级 |
|---|---|---|
| `infrastructure/db/` 内 `PASSWORD '<字面量>'` 出现次数 | **1**（`0001_auth_tenant.sql:14`） | VERIFIED |
| `apps/` 内凭证回退默认字面量 | **1**（`database.module.ts:13`） | VERIFIED |
| 库内角色（23/24 号报告记录 + Phase -1 实测） | `gcos_test_admin`(superuser)、`gcos_test_app`(owner)、`gcos_app` | STATICALLY SUPPORTED |
| 拥有者角色标识的呈现一致性 | 磁盘冻结 SQL 与工具回显为两种字符序列（同一角色）；人工键入有指向不存在角色的风险 | VERIFIED |
| `0001` / `0015` 的 down 脚本是否 DROP 上述角色 | **否**（仅 `0013.down` DROP `gcos_s1_owner`） | VERIFIED |
| `pg_stat_statements` 是否可用 | **不可用**（扩展未安装，`track_utility` 不在 `pg_settings`） | VERIFIED（Phase -1） |
| CI 是否检查 SQL 口令字面量 | **否**（仅查云密钥/私钥模式） | VERIFIED |
| `psycopg2-binary==2.9.13` 的 cp313-win_amd64 wheel 摘要 | `691da68a…c355c8`，2,767,914 B | STATICALLY SUPPORTED（本地 PyPI 元数据） |

### 0.3 本任务**没有**做的事

未连接 PostgreSQL、未执行任何 SQL/Migration、未安装任何包、未修改任何源码/配置/环境文件/Migration、未生成验证器、未尝试认证、未读取或输出任何明文口令或验证器、未执行 Phase 0/Phase 1/AUTH Gate/CART-T1/T1–T12。

---

## 1. 合规声明与取证事件披露

### 1.1 禁止项逐条核对

| 禁止项（任务书五节） | 状态 |
|---|---|
| 连接 PostgreSQL | 未执行 |
| 执行任何 SQL / Migration / 数据库写入 | 未执行 |
| 安装 Python 包、驱动或其他软件 | 未执行（仅读取本地已有 PyPI 元数据文件） |
| 修改源码、环境变量、Migration、配置、冻结文件 | 未执行 |
| 生成真实 SCRAM 验证器 | 未执行 |
| 进行任何 `gcos_app` 认证尝试 | 未执行 |
| 执行 Phase 0 / Phase 1 / AUTH Gate / CART-T1 / T1–T12 | 未执行 |
| 读取、输出、复制或保存明文密码和验证器 | **见 §1.2 披露** |

### 1.2 取证事件披露（必须留痕，不得省略）

**事件 E-1**：为完成"只读检查环境变量加载器"与"定位硬编码字面量"，本任务读取了 `apps/api/src/db/database.module.ts` 全文。该文件第 13 行含一个**明文回退默认口令字面量**，随文件读取**进入了本次会话记录**。

- 性质：**取证操作失误**（未对该文件预置掩码，与 2026-11-29 任务 I 的同类失误同因）。
- 影响边界：该值**未写入本报告、任何交付文件、任何证据文件**（本报告全部以 `<REDACTED_DEV_DEFAULT>` 指代）。该值是仓库内**静态字面量**，任何具备仓库读权限者本即可见。
- 与既有档案的关系：该字面量在 `26F:262`、`26H:506` 已被登记为"未完成的默认开发口令回退移除门禁项"，并被 2026-11-29 诊断报告以 `<REDACTED=开发默认>` 指代，故并非首次被知晓。
- 处置建议：升级 D-1 的处置对象范围（见 §3）；该值应视为已泄露；本会话记录不得外发。
- 后续纪律：本任务此后对含凭证字面量的文件一律采用"先掩码再输出"（`sed -E "s/PASSWORD '[^']*'/PASSWORD '<REDACTED>'/g"`），例如 §2.2 的 `0001` 取证即按此方式执行。

**事件 E-2**：`0001_auth_tenant.sql` 的字面量**未被读取为明文**。取证命令输出经掩码管道处理，上下文仅见到 `<REDACTED_LITERAL>`。

### 1.3 范围判定

任务书二节允许"只读检查 Migration、初始化脚本、环境变量加载器、Harness、凭证来源映射和相关 ADR"。实际读取范围：

- `infrastructure/db/0001_auth_tenant.sql`（掩码）
- `infrastructure/db/0015_security_definer_owner_hardening.sql`（角色门禁段、REVOKE 段）
- `infrastructure/db/*.down.sql`（仅 grep `DROP ROLE`）
- `apps/api/src/db/test-db.config.ts`（全文）
- `apps/api/src/db/database.module.ts`（全文，触发 E-1）
- `apps/api/src/cart/cart.postgres.integration.harness.ts`（池构造段）
- `apps/api/src/cart/cart.postgres.integration.test.ts`（`beforeAll` 段）
- `.github/workflows/ci.yml`、`.env.example`
- `.gcos_pg16_env/01-create-test-role-db.sh`（全文，无明文，仅 psql 变量引用）
- `.gcos_pg16_env/db.env`（**仅键名**，值未读取；本任务对该文件执行 `sed` 掩码后仅见键名）
- `CREDENTIAL_SOURCE_SYNC_MAP.txt` / `AUTH_GATE_SPEC.txt` / `SQL_SCOPE_SPEC.txt` / `ROLE_INVARIANCE_SPEC.txt` / `ROLE_RESPONSIBILITY_MATRIX.txt` / `BACKUP_RECOVERY_BOUNDARY.txt` / `STOP_CONDITIONS_AND_AUTHORIZATION.txt` / `STATIC_ACCEPTANCE.txt`
- 历史报告 `23 / 24 / 25 / 26A / 26F / 26H / 26I / 003 / CREDENTIAL-CHAIN-DIAGNOSTIC-001`
- `C:/Users/Administrator/AppData/Local/Temp/s2b_bind/psycopg2-binary.json`（本地 PyPI 元数据快照，用于 D-4 哈希）

**未读取**：`docs/13_ARCHITECTURE_DECISIONS.md` 中无凭证相关条目（grep 命中 0，已确认），故 ADR 无既有约束可引用。

---

## 2. 证据基础与文件基线

### 2.1 输入文件 SHA-256（本任务基线）

| 文件 | SHA-256 | 字节 |
|---|---|---:|
| `infrastructure/db/0001_auth_tenant.sql` | `fd4dbfb266618d08f238768fd93e2a5a3085a9daccd44870766d54763ddaa87d` | 6,239 |
| `infrastructure/db/0015_security_definer_owner_hardening.sql` | `9ee0c37a776ed9eb1c6dc623adb2ac185cc8f131046d89a57a8574e7d1c1e6e7` | 39,780 |
| `apps/api/src/db/test-db.config.ts` | `49128b3db2674c3a2afcf7e5e26f94603c82c0ab562e3e74d934a29aaac50fcd` | 10,685 |
| `apps/api/src/db/database.module.ts` | `06c53d6e5d42f67ea1910caac73e42eba55172baad9ad1fd53db7cbc557d4bbd` | 2,348 |
| `apps/api/src/cart/cart.postgres.integration.harness.ts` | `6d191d3f30f2813920a33d2d4cdee1b18aded31c63d96c19a83c11d0f714fb71` | 21,461 |
| `apps/api/src/cart/cart.postgres.integration.test.ts` | `242f56d8db21af855fd7205714eb2df19fcb5c07dfe51b4f6424289cb0328877` | 16,288 |
| `.github/workflows/ci.yml` | `9622f92e1655dffbc29d8961eb5eb11f33937e60017e24b046427660c061f71b` | 963 |
| `.env.example` | `8defca9a4ff14bd5d0b6b9290b8b567ba1ca00b29d126d086d03372a1099e075` | 1,915 |
| `01-create-test-role-db.sh` | `152bfd5e8bcbb6cfe8a61a62e7a7cb57efe05e617966cb18098fa90f193403fc` | 304 |
| `db.env`（仅元数据，未读值） | `cb0f1c563039fb832af3f36f15d6e54f4e9a202f1c54fde2943dc801ab81dbc5` | 121 |
| `psycopg2-binary.json`（PyPI 元数据快照） | `b82539ccb4b7d746c1c25d805fb76019a30ba220e0c9f5d42d2b407ec3a5b741` | 1,118,630 |

全部 11 份输入文件在本任务执行前后 SHA-256 未变（本任务全程只读，未产生任何写入）。

### 2.2 `0001_auth_tenant.sql` 口令构造段（掩码取证）

取证方式：`sed -n '8,20p' ... | sed -E "s/PASSWORD '[^']*'/PASSWORD '<REDACTED_LITERAL>'/g"`

```sql
-- 0. Roles (runtime app role has NO SUPERUSER / NO BYPASSRLS per M0 rules)
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'gcos_app') THEN
    CREATE ROLE gcos_app LOGIN PASSWORD '<REDACTED_LITERAL>' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO gcos_app;
```

**结构性事实（VERIFIED）**：`PASSWORD` 子句位于 `IF NOT EXISTS` 的 `THEN` 分支内。角色已存在时，整个 `CREATE ROLE` 语句**不被求值**，字面量不参与任何计算，也不产生新的验证器。这既是"不轮换"的原因，也是"可绕开"的入口。

### 2.3 全库字面量扫描（掩码输出）

```
grep -rnE "PASSWORD +'" infrastructure/db/ | sed -E "s/PASSWORD '[^']*'/PASSWORD '<REDACTED_LITERAL>'/g"
→ infrastructure/db/0001_auth_tenant.sql:14  （唯一一条）
```

**结论（VERIFIED）**：`infrastructure/db/` 下 36 个 SQL 文件中，口令字面量恰好 **1** 处。`0015` 中的 `REVOKE ... FROM PUBLIC, gcos_app, gcos_test_app` 等均不含口令。

### 2.4 交付物清单与完整性锚点

| # | 文件 | 内容 | 对应任务书条目 |
|---|---|---|---|
| 1 | `GCOS_MVP05_S2_..._DESIGN_REPORT.md` | 本报告，§0–§13 | 交付物 1 |
| 2 | `CREDENTIAL_SOURCE_MAP_V2.txt` | 凭证来源新旧映射图（SRC-1..SRC-6、CP-1..CP-4、I-J1..I-J6） | 交付物 2 |
| 3 | `FOUNDER_DECISION_TABLE_D1_D4.csv` | 创始人裁决表 D-1..D-7（**全部 `OPEN`**） | 交付物 3 |
| 4 | `IMPLEMENTATION_TASK_BREAKDOWN.csv` | 实施任务拆分 T-01..T-11 及依赖 | 交付物 4 |
| 5 | `RISK_MATRIX_AND_ROLLBACK_BOUNDARY.txt` | 风险矩阵 R-01..R-15 与回滚边界（含 T-07 两级语义） | 交付物 5 |
| 6 | `GCOS_MVP05_S2_CREDENTIAL_SOURCE_DECISION_SHA256.csv` | 输入 + 交付文件 SHA-256 清单（16 行：11 `input` + 5 `deliverable`） | 交付物 6 |

清单第 6 项**不登记自身**（避免自引用导致哈希不可验证）；其余 16 份文件均在清单内，且已逐份回读磁盘重算校验为 `SELF_VERIFY 16/16`。清单中 `db.env` 一行**只登记路径、字节数与哈希，未读取、未输出其内容**。

辅助工具（非交付物，不列入清单）：`S2_CREDSOURCE_DESIGN_SECRET_SCAN.py` 与 `S2_CREDSOURCE_DESIGN_SECRET_SCAN_RESULT.txt`，自测 `15/15`、对待检 5 份交付物 `TOTAL_HITS=0`、`STATUS=PASS`。该脚本以码点方式构造测试向量，自身不含明文；命中时仅输出长度，不回显值。

---

## 3. D-1：历史硬编码凭证治理

### 3.1 事实基础：两处字面量，而非一处

| 编号 | 位置 | 性质 | 触发条件 | 等级 |
|---|---|---|---|---|
| **SRC-3** | `infrastructure/db/0001_auth_tenant.sql:14` | 迁移内建角色口令 | 角色**不存在**时由 DO 守卫创建 | VERIFIED |
| **SRC-6**（新） | `apps/api/src/db/database.module.ts:13` | 运行时连接串回退默认 | `process.env.APP_DB_PASSWORD` 缺失时 | VERIFIED |
| SRC-2 | `db.env:APP_PASSWORD` | 初始化期 `gcos_test_app` 口令 | 容器初始化执行 `01-create-test-role-db.sh` | VERIFIED |
| SRC-1 | `db.env:POSTGRES_PASSWORD` | `gcos_test_admin` 管理口令 | `--env-file` 注入容器 | VERIFIED |

> **编号说明**：本报告新增 `SRC-6` 以容纳 `database.module.ts:13`。既有 `CREDENTIAL_SOURCE_SYNC_MAP.txt` 的 SRC-1..SRC-4 编号继续有效，未改动。

**SRC-6 为何比 SRC-3 更危险**：SRC-3 只在"角色不存在"的一个瞬间生效；SRC-6 在**每一次** `APP_DB_PASSWORD` 缺失时生效，且作用于生产路径 `DatabaseModule`（`database.module.ts:31` 的 `useFactory` 直接调用 `buildConnectionString()`）。这意味着生产环境若漏配环境变量，不会 fail-closed，而是**静默使用一个仓库内公开的默认口令**去连接数据库。

### 3.2 Q1：如何保留 Migration 0001 的历史完整性？

**结论：完全保留，一个字节都不改。**

三项理由：

1. **合法性**：`0001` 是已冻结 Migration，其 SHA-256 `fd4dbfb2…` 已被多份历史报告与备份登记为基线。任何改动都会使历史上所有基于该哈希的完整性证明失效，代价远高于收益。
2. **必要性为零**：见 §3.3，守卫可被前置创建绕开。改写 `0001` 不是解决问题的唯一路径，甚至不是最好的路径。
3. **可审计性**：保留字面量反而是**证据**——它证明了"该角色在这个仓库的历史上曾被一个公开口令创建过"，是后续必须轮换的书面依据。抹掉它会让新接手者失去这个警示。

**因此 D-1 的治理目标不是"删除字面量"，而是"使字面量失效"**。这是一个必须在裁决表里写清的语义差别（见 D-1 裁决项）。

### 3.3 Q2：如何阻止未来新环境继续使用硬编码口令？

设计为三道互不依赖的防线，任一道生效即可阻断。

#### 防线 A（结构性，最强）：迁移前预先创建 `gcos_app`

机制：在 Migration 链执行**之前**，由初始化脚本用**独立凭证源**创建 `gcos_app`。此后 `0001` 执行时 `IF NOT EXISTS` 为假，`CREATE ROLE` 整条不求值，SRC-3 永不生效。

设计要点：

- 新增 `02-provision-app-credential.sh`（与既有 `01-create-test-role-db.sh` 同级、同风格），职责单一：创建 `gcos_app` 并设置其独立口令，**不触碰** `gcos_test_app`。
- 口令通过 psql 变量传入（`-v app_db_password="$APP_DB_PASSWORD"`），SQL 内只出现 `:'app_db_password'`，**不出现字面量**。
- 幂等：`IF NOT EXISTS ... CREATE ROLE ... ELSE ALTER ROLE ... PASSWORD` 会引入"每次初始化都轮换"的副作用，故设计为**只在不存在时创建**；已存在则由 §3.3 防线 C 的显式轮换任务处理。这一点必须写死，否则每次 `docker compose up` 都会静默轮换口令，导致已配置的应用连不上。
- 角色属性必须与 `0001` 完全一致：`LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE`。不得多、不得少——多了改变安全边界，少了与冻结基线不符。

> **为什么不直接修改 `01-create-test-role-db.sh`？** 因为该脚本的 SHA `152bfd5e…` 已被 23/24/25 号报告与 Phase -1 核验作为证据基线引用。新增脚本比修改既有脚本更符合"不改历史证据"的一贯纪律。是否合并为一个脚本属于实施期决策，不单列裁决项，由 T-01 在获批后按最小改动原则处置。

#### 防线 B（检测性）：CI 静态门禁

现状（VERIFIED，`ci.yml:33-39`）：`Nightly secret scan` 仅匹配

```
AKIA[0-9A-Z]{16}|sk_live_|whsec_|-----BEGIN (RSA |EC )?PRIVATE KEY
```

**不覆盖数据库口令字面量**。这是 D-1 最直接的制度缺口。

设计为在既有步骤中追加两条规则（不新建 job，避免 CI 结构变更）：

| 规则 | 正则（示意） | 拦截对象 | 误报处理 |
|---|---|---|---|
| R-CI-1 | `PASSWORD[[:space:]]+'[^']+'` | SQL 内口令字面量 | 排除 `PASSWORD[[:space:]]+:'`（psql 变量引用） |
| R-CI-2 | `\?\?[[:space:]]*'[A-Za-z0-9_\-]{12,}'` | JS/TS 凭证回退默认 | 仅作用于 `apps/**/src/**`、匹配串长度 ≥12 且含 `_` 或 `-` |

R-CI-1 若在提交历史首次运行即检出 `0001_auth_tenant.sql:14`，必须配置**显式白名单**（按 path+line 或按文件哈希），否则 CI 立刻红。白名单必须带注释说明"冻结迁移，见 D-1"，且**只允许该一个文件**。这是设计上必须预先交代的成本，不能留给实施者临场决定。

#### 防线 C（治理性）：新环境交付清单强制轮换

任何新环境（含 CI 库、评审库、未来的 staging）必须在应用首次连接前完成一次显式轮换，并把轮换记录（时间、执行者、角色、方法、结果）落盘。**未完成轮换的环境不得被视为可用环境。**

这一条无法由技术手段强制（因为没有可信的"已轮换"标记可查，见 §3.4），因此必须以**流程门禁**形式写入交付清单，并接受其可被跳过的现实——这正是需要补偿审计（§5.4）的原因。

### 3.4 Q3：是否需要后续 Migration 或初始化流程调整？

**Migration：不需要。初始化流程：需要。**

#### 为什么不需要新增凭证 Migration（四条理由）

1. **语义错配**：迁移管的是 schema 与权限，凭证轮换是 cluster 级认证状态变更。把 `ALTER ROLE ... PASSWORD` 放进迁移链，会让"回滚 schema"隐含"回滚口令"，语义不成立。
2. **幂等性无法保证**：迁移要求可重复执行且结果确定；而每次对同一口令执行 `ALTER ROLE` 都会生成**不同的 SCRAM salt**，验证器字节每次都不同。这会让基于迁移哈希的漂移检测失效。
3. **会破坏 0015 的既有断言**：`0015` 已把 `gcos_app` 与 `gcos_test_app` 同时列为 `MIGRATION_PRECONDITION_FAILED` 的前置条件（`0015:61-67`）。任何试图在迁移中创建/改名角色的设计都会与之冲突。
4. **无法用迁移检测"是否用了字面量"**：要判断 `gcos_app` 当前验证器是否等于 SRC-3 的验证器，必须读取 `pg_authid.rolpassword` 并持有 SRC-3 的派生值。前者被明令禁止，后者等于把秘密派生值写入仓库。**因此"迁移级检测"在设计上不可行**，不是"暂不采用"。

#### 初始化流程需要调整（唯一必要变更）

见 §3.3 防线 A。变更点集中在"迁移前多一个步骤"，不触及迁移文件本身。

**因此 D-1 的实施面收敛为三件事**：新增一个初始化脚本、追加两条 CI 规则、执行一次一次性轮换。没有 Migration 变更，没有 schema 变更，没有 ACL/Owner/RLS 变更。

### 3.5 Q4：历史 Git 记录与已有备份中的凭证如何评估风险？

#### Git

| 检查 | 结果 | 等级 |
|---|---|---|
| 工作区是否存在 `.git` | **不存在** | VERIFIED（前次审计 F 项，本次未复检） |
| 备份的 4 个 ZIP 内是否有 `.git` 条目 | **无** | VERIFIED（前次审计） |
| 是否存在远端仓库或历史快照 | **不可知** | UNKNOWN |
| `ci.yml` 表明存在 `push: branches:[main]` 与 `pull_request` 触发器 | 说明**曾经或计划**存在远端 | INFERRED |

**评估**：若远端确实存在且曾推送过 `0001_auth_tenant.sql`，则 SRC-3 已在远端历史中永久留痕。删除远端历史（force push / filter-branch）属于破坏性操作，且会使所有协作者的克隆失效——**不建议**，也不在本任务授权内。正确处置仍是"使值失效"。

#### 已有备份

| 载体 | 是否含 SRC-3 明文 | 是否含 SRC-6 明文 | 等级 |
|---|---|---|---|
| `I:/GCOS` 下 77 份受管备份 | 是（`source_code/infrastructure/db/0001_auth_tenant.sql`） | 是（`apps/api/src/db/database.module.ts`） | VERIFIED |
| `GCOS_ALL_OUTPUTS_20261128.zip`（1,631 条目） | 是 | 是 | STATICALLY SUPPORTED |
| `GCOS_产出物分类打包_20261126.zip`（1,182 条目，三处副本 MD5 相同） | 是 | 是 | STATICALLY SUPPORTED |
| `Downloads/` 下 10 组历史交付包 | 待核（未逐包解压） | 待核 | UNKNOWN |
| `I:/GCOS網站_Windows一鍵啟動版` 等 | 待核 | 待核 | UNKNOWN |

**关键判断**：备份中的字面量**无法清理**（清理历史归档会破坏完整性证明，且与"永久滚动备份"制度冲突）。因此备份侧的风险只能靠"值失效"来中和。这一条必须写入裁决表，避免创始人误以为"备份清理"是一个可选动作。

**风险量化（INFERRED）**：SRC-3 与 SRC-6 的访问门槛 = "具备 `I:/GCOS` 读权限"或"具备仓库读权限"。在本机单用户环境下，实际门槛等同于"能登录这台机器"。故其真实威胁模型是**介质外流**（备份盘被拷贝、截图外发、ZIP 被上传），而非远程攻击。这与 2026-11-30 备份报告中 `HIGH` 类凭证文件的处置要求一致。

### 3.6 D-1 设计决定汇总

| 编号 | 决定 | 等级 |
|---|---|---|
| DES-1-1 | `0001_auth_tenant.sql` 保持字节冻结，不修改、不新增、不重排 | 设计决定 |
| DES-1-2 | 新环境通过"迁移前创建 `gcos_app`"绕开 DO 守卫，而非改写守卫 | 设计决定 |
| DES-1-3 | 不新增凭证类 Migration（不可行 + 语义错配） | 设计决定 |
| DES-1-4 | 治理语义为"使字面量失效"，不承诺"删除字面量" | 设计决定 |
| DES-1-5 | SRC-6（`database.module.ts:13`）必须改为 fail-closed，与 D-2 一并实施 | 设计决定 |
| DES-1-6 | CI 追加 R-CI-1 / R-CI-2，并对 `0001` 单点白名单 | 设计决定 |

---

## 4. D-2：凭证来源拆分

### 4.1 现状与耦合点定位

#### 角色拓扑（STATICALLY SUPPORTED）

```
gcos_test_admin   SUPERUSER         ← db.env:POSTGRES_PASSWORD（SRC-1），容器 POSTGRES_USER
      │                              用途：迁移执行、Fixture Seed、G12 验收（adminPool）
      │
gcos_test_app     NOSUPERUSER       ← db.env:APP_PASSWORD（SRC-2），01-create-test-role-db.sh:5
      │             NOLOGIN? 否（LOGIN）
      │             库 gcos_mvp05_s2_test 的 OWNER（01-create-test-role-db.sh:6）
      │                              用途：23 号任务的"宿主连接冒烟账户"，应用代码从不使用
      │
gcos_app          NOSUPERUSER       ← 0001 守卫字面量（SRC-3）
                    NOBYPASSRLS        用途：应用运行时身份（RLS 边界），0015 的 21 项 GRANT 目标
```

**关键结构约束（VERIFIED）**：`0015:61-67` 要求 `gcos_app` 与 `gcos_test_app` **同时存在**，否则迁移以 `MIGRATION_PRECONDITION_FAILED` 中止。因此：

> **任何合并、改名、删除其中一个角色的方案，都会直接破坏迁移链。**
> 唯一可行的方向是**保留两个角色、只拆分它们的凭证来源**。

这也正面否定了 25 号设计中的备选方案 R2（`GRANT gcos_app TO gcos_test_app`）——任务书三节已明确"不允许通过 GRANT 角色成员关系绕过认证问题"，与本约束方向一致。

#### 耦合点（4 处，按严重度排序）

| # | 位置 | 代码 | 耦合性质 | 等级 |
|---|---|---|---|---|
| **CP-1** | `test-db.config.ts:74` | `APP_PASSWORD: 'APP_DB_PASSWORD'` | **别名回退**：env 文件里的 `APP_PASSWORD`（即 `gcos_test_app` 的口令）在没有 canonical `APP_DB_PASSWORD` 时，被静默提升为 `gcos_app` 的口令 | VERIFIED |
| CP-2 | `test-db.config.ts:71-75` | `TEST_DB_ENV_ALIASES` 整表 | 别名机制本身允许"同一个键值服务两个角色" | VERIFIED |
| CP-3 | `database.module.ts:13` | `APP_DB_PASSWORD ?? '<默认>'` | 缺失时回退到 SRC-6，与 SRC-3 可能同值（**未比较，也不得比较**）→ 使"漏配"表现为"能连上" | VERIFIED |
| CP-4 | 临时 env 文件（SRC-4，已清理） | 人工构造 `TEST_DATABASE_URL` + `APP_DB_PASSWORD` | 若构造者从 `db.env` 复制 `APP_PASSWORD` 的值，耦合在实际操作层发生 | STATICALLY SUPPORTED |

**CP-1 的精确危害**：`db.env` 只有 `POSTGRES_PASSWORD` 与 `APP_PASSWORD`（VERIFIED：仅 2 个键）。若把 `db.env` 直接当作 `TEST_DB_ENV_FILE`，因缺 `TEST_DATABASE_URL` 会在第 1 道校验 fail-closed（`test-db.config.ts:189-195`）。**但只要有人额外补上一行 `TEST_DATABASE_URL`，`APP_PASSWORD` 就会通过别名变成 `gcos_app` 的口令，且全过程没有任何提示**。这就是"共用 `APP_PASSWORD`"的实际机制。

### 4.2 Q1：`gcos_test_app` 的现有凭证来源如何保持不变？

**保持不变，且必须显式写入不变式。**

| 项目 | 现状 | 拆分后 | 说明 |
|---|---|---|---|
| 凭证源 | `db.env:APP_PASSWORD`（SRC-2） | **不变** | 同一文件、同一键名、同一值 |
| 创建者 | `01-create-test-role-db.sh:5` | **不变** | 脚本不改 |
| 角色属性 | `LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE` | **不变** | 不执行任何 `ALTER ROLE gcos_test_app` |
| 库 Owner | `gcos_mvp05_s2_test` 的 `datdba` | **不变** | 不做 `ALTER DATABASE ... OWNER` |
| 用途 | 宿主连接冒烟 / 库 owner | **不变** | 应用代码继续不使用它 |

**不变式 I-J1**：本设计**不产生任何针对 `gcos_test_app` 的写操作**。其验证器在整个拆分过程中不被触碰。

> 注意：`0015` 对 `gcos_test_app` 做了 21 条 `REVOKE ... FROM PUBLIC, gcos_app, gcos_test_app`，即它**被显式排除**在所有 SECURITY DEFINER 函数之外，并据 `0015:471` 的 `test_exec` 列被持续断言"必须无 EXECUTE"。这说明 `gcos_test_app` 在设计上已被定位为"库 owner 但无业务函数执行权"的隔离角色。保持其凭证来源不变，与这一定位一致。

### 4.3 Q2：`gcos_app` 如何建立独立凭证来源？

设计**新增一个凭证源 SRC-5**，与 SRC-2 在文件、键名、权限、生命周期四个维度全部独立。

#### SRC-5 定义

| 维度 | SRC-2（`gcos_test_app`） | **SRC-5（`gcos_app`，新增）** |
|---|---|---|
| 文件 | `C:/Users/Administrator/.gcos_pg16_env/db.env` | `C:/Users/Administrator/.gcos_pg16_env/app-db.env`（**新文件**） |
| 键名 | `APP_PASSWORD` | `APP_DB_PASSWORD`（canonical 名，与加载器一致） |
| 文件内键数 | 2（`POSTGRES_PASSWORD`、`APP_PASSWORD`） | **1**（仅 `APP_DB_PASSWORD`） |
| 文件权限 | 现状 | 与 `db.env` 同级（仅当前用户可读） |
| 轮换周期 | 环境重建时 | **独立**，可与 SRC-2 不同步 |
| 消费者 | `01-create-test-role-db.sh` → `gcos_test_app` | `02-provision-app-credential.sh` → `gcos_app`；`test-db.config.ts` → `appPool` |
| 生产者 | 环境准备任务 | 独立的凭证生成任务（D-4 依赖） |

**为什么必须换文件名而不只是换键名**：如果 `gcos_app` 的口令仍放在 `db.env` 里，那么"一个文件泄露 = 两个角色沦陷"的耦合依然成立，只是从代码层移到了文件层。文件名分离使得**访问控制可以分离**（可对 `app-db.env` 单独设 ACL、单独审计、单独分发）。这是拆分的实质。

**为什么键名用 `APP_DB_PASSWORD` 而不是新造**：`test-db.config.ts:67` 的 `TEST_DB_ENV_KEYS` 已把 `APP_DB_PASSWORD` 定义为 canonical 键，`database.module.ts:13` 也读同名键。沿用它，D-2 的代码改动面最小（只需删别名 + 删回退），不引入新键名与新解析分支。

#### 设计副产品：`db.env` 的键集合被固定

拆分后，`db.env` 的键集合被**契约化**为 `{POSTGRES_PASSWORD, APP_PASSWORD}` 两个，且**禁止**出现 `APP_DB_PASSWORD`。反之 `app-db.env` **禁止**出现 `APP_PASSWORD` 与 `POSTGRES_PASSWORD`。这条双向禁令是 §4.5 防线的基础。

### 4.4 Q3：如何修改加载器、测试配置和 Harness 设计，避免两个角色重新共用？

#### 变更清单（设计，不实施）

| 文件 | 变更 | 目的 | 破坏性 |
|---|---|---|---|
| `test-db.config.ts:71-75` | **删除** `APP_PASSWORD: 'APP_DB_PASSWORD'` 一行 | 断开 CP-1 | 低（canonical 优先语义不变） |
| `test-db.config.ts:90-119` | 增加**键名拒绝表**：遇到 `APP_PASSWORD` / `POSTGRES_PASSWORD` / `POSTGRES_USER` 一律 `continue` 且记录"已忽略的禁用键"（不记值） | 让混用文件**静默失效**而非静默生效 | 中（需新增返回值字段） |
| `test-db.config.ts`（新增错误码） | `TEST_DB_ENV_FILE_FORBIDDEN_KEY` | 显式 fail-closed，而非静默忽略 | 低 |
| `test-db.config.ts:126-150` | 增加**文件路径白名单**：`loadTestDbEnvFile` 拒绝路径 basename 为 `db.env` | 阻断"直接把 db.env 当测试 env"的路径 | 低 |
| `database.module.ts:11-18` | `APP_DB_PASSWORD` 缺失 → 抛错（fail-closed），删除 SRC-6 默认值 | 断开 CP-3，消除第二处字面量 | 中（生产行为变化，需发布说明） |
| `harness.ts:191-198` | **无需变更** | 已只读 `config.appConnectionString` | 无 |
| `test.ts:103-113` | **无需变更** | 已只读 `TEST_DB_ENV_FILE` | 无 |

**关键判断（STATICALLY SUPPORTED）**：Harness 与 test 层**不需要改动**。耦合完全发生在 Loader 与 `database.module` 两个上游点。这降低了 D-2 的改造风险——不触碰测试编排逻辑，就不会影响 CART-T1/T1–T12 的既有 PASS 基线。

#### 为什么用"拒绝表"而不是"值不相等断言"

一个直观想法是：加载后断言 `APP_DB_PASSWORD !== APP_PASSWORD`。本设计**不采用**，理由有三：

1. 该断言需要同时把两个值读入内存并比较，属"比较明文凭证"的动作，与 `CREDENTIAL_SOURCE_SYNC_MAP` 不变式 I-3 及本任务"不得比较明文"的精神冲突。
2. 比较结果是布尔值，会泄露"两值是否相同"这一比特信息。
3. 它把安全性寄托在"值恰好不同"上；而**结构隔离**（不同文件 + 不同键 + 路径白名单）不依赖值，即使两值偶然相同也不会耦合。

因此设计选择**结构隔离优先，值比较列为 NOT AUTHORIZED**。

### 4.5 Q4：如何防止环境变量回退到错误凭证？

三层，逐层对应一类失败模式：

| 层 | 机制 | 阻断的失败模式 |
|---|---|---|
| **L-A 文件层** | `db.env` / `app-db.env` 键集合双向禁令；`app-db.env` 独立 ACL | 运维把两个角色的口令写进同一个文件 |
| **L-B 代码层** | 删除别名（CP-1）；键名拒绝表；路径白名单拒绝 `db.env`；删除运行时回退（CP-3） | 代码路径把 A 的口令送给 B；漏配时静默降级 |
| **L-C 门禁层** | AUTH GATE 启动前断言：`basename(TEST_DB_ENV_FILE) !== 'db.env'`，且 `APP_DB_PASSWORD` 已由 `loadTestDbEnvFile` 的 `loaded` 数组确认来自该文件 | 运行态 `process.env` 中残留的旧值被误用 |

**L-C 的补充说明**：`loadTestDbEnvFile` 已返回 `{loaded: TestDbEnvKey[]}`（`test-db.config.ts:141-149`），门禁可据此断言"`APP_DB_PASSWORD` 确实来自本次文件加载"，而不是断言"存在某个值"。这是**来源证明**而非**值证明**，可在不接触值的前提下实现。这是一个可以在既有 API 上直接落地的设计，不需要新接口。

**仍无法覆盖的残留**：若 shell 环境在进程启动前已导出同名变量，且 env 文件也提供了该键，Loader 会覆盖（`test-db.config.ts:145` 的 `env[key] = value`）。若 env 文件**未**提供该键，则旧值被沿用。后者由 L-C 的 `loaded` 断言拦截（`loaded` 不含该键即失败）。前者由"文件优先"语义保证正确。故 L-C 的断言是充分的——**但仅在门禁确实执行时成立**，这一点必须写入门禁的强制项。

### 4.6 新旧凭证来源映射图

完整图见独立交付物 `CREDENTIAL_SOURCE_MAP_V2.txt`。要点对照：

```
【现状 — 单源双角色】
  db.env:APP_PASSWORD ──┬──> gcos_test_app (库 owner，应用不用)
                        └──[CP-1 别名]──> APP_DB_PASSWORD ──> appPool ──> gcos_app  ← 28P01
  0001 字面量 ─────────────────────────> gcos_app (仅首次创建)
  database.module 默认值 ─[CP-3 回退]──> 生产连接串

【目标 — 双源单角色】
  db.env:APP_PASSWORD ─────> gcos_test_app        （不变）
  app-db.env:APP_DB_PASSWORD ─> gcos_app          （新，独立）
                              ├─> 02-provision-app-credential.sh（迁移前创建）
                              └─> loadTestDbEnvFile → appPool
  0001 字面量 ─[守卫被前置创建绕开]─> 永不求值
  database.module ─[fail-closed]─> 无回退路径
```

---

## 5. D-3：日志抑制与审计

### 5.1 允许抑制的 GUC（逐条，含**实际有效性**）

前置事实（VERIFIED，Phase -1 只读核验）：本库**未安装** `pg_stat_statements`，`track_utility` **不存在于** `pg_settings`。因此任何关于 `pg_stat_statements` 的抑制**都是无效的**——且 `SET LOCAL` 对不存在的占位 GUC 会**静默成功**（`current_setting()` 甚至返回 `off`），制造假阳性。这是本设计的第一个硬约束。

| GUC | 当前值 / source | 抑制目标值 | **实际是否有效** | 依据 | 等级 |
|---|---|---|---|---|---|
| `track_activities` | `on` / default | `off` | **有效** | 关闭后 `pg_stat_activity` 不采集语句文本，`state='disabled'` | VERIFIED（Phase -1） |
| `log_min_error_statement` | `error` / default | `panic` | **有效** | 阈值高于 `ERROR`，故 ERROR 级语句不写 `STATEMENT:` 行 | VERIFIED（Phase -1 记录 source=default） |
| `log_statement` | `none` / default | `'none'` | **幂等无操作** | 已是默认最小值，抑制无额外收益 | VERIFIED |
| `log_min_duration_statement` | `-1` / default | `-1` | **幂等无操作** | 已关闭，抑制无额外收益 | VERIFIED |
| `pg_stat_statements.track_utility` | **不存在** | — | **不可用** | 扩展未安装；设置会静默成功但零效果 | VERIFIED |
| `track_activity_query_size` | 1024 / default | — | **不列入允许集** | 修改 context 未核验，且不改变"是否采集"只改变"采集多长" | UNKNOWN → 不授权 |

**D-3 允许抑制集（最终版）**：仅 `track_activities`、`log_statement`、`log_min_error_statement`、`log_min_duration_statement` 四项。其中**只有两项有实际效果**，另两项为幂等声明（保留是为了让"意图"与"现状"一致，便于审计比对）。

**必须写进 Phase 1 执行模板的一句话**：不得在报告或证据中声称"已关闭 `pg_stat_statements`"，因为该扩展不存在；声称即为虚假陈述。

**`SET LOCAL` 的语义约束（VERIFIED）**：必须在显式事务块内执行。若在事务块外执行，PostgreSQL 只发 `WARNING`（`guc_funcs.c:58-61`）但**继续执行**（`:62-66`），即"看似成功、实为会话级"。故 Phase 1 的模板必须以 `BEGIN;` 开头、以 `COMMIT;`/`ROLLBACK;` 结尾，且四个 `SET LOCAL` 全部位于两者之间。

### 5.2 明确不可抑制的通道（必须逐条披露）

| 通道 | 为什么不可消除 | 等级 |
|---|---|---|
| **WAL** | `ALTER ROLE` 修改 `pg_authid` 会写入 catalog WAL 记录；该记录含新验证器（SCRAM 串）。任何能读 WAL 的角色（superuser、`pg_waldump`、物理备份）可见 | VERIFIED（PostgreSQL catalog 写入语义） |
| **共享缓冲区 / 页面缓存** | 修改后的 `pg_authid` 页面驻留内存；内存转储可提取 | INFERRED |
| **客户端库日志** | libpq 在 `PGDEBUG`/`PGCONNDEBUG` 级别可输出连接与语句信息；Docker 侧 `stderr` 可能捕获 | INFERRED |
| **`pg_stat_activity` 抑制前窗口** | `SET LOCAL track_activities=off` 之前的语句（含 `BEGIN`、前置快照查询）仍可能被采集 | VERIFIED（时序必然） |
| **网络** | 本地 socket 或 `127.0.0.1` TCP 上的明文口令（若走"服务端派生"路径） | VERIFIED |
| **`pg_authid` 本身** | 验证器永久存储，本任务禁止读取，但它客观存在 | VERIFIED |
| **备份** | 数据库 dump 若含 globals 会带验证器（`pg_dumpall` 语义）；本次设计的 `.dump` 为 `pg_dump` 自定义格式，不含角色口令 | STATICALLY SUPPORTED |

### 5.3 审计空白清单（抑制的代价，逐条列明）

| 编号 | 空白 | 持续范围 | 影响 |
|---|---|---|---|
| AG-1 | 该事务内语句不出现在 `pg_stat_activity` | 事务生命周期 | 无法事后从活动视图重建"谁在何时改了什么" |
| AG-2 | 若 `ALTER ROLE` 失败，日志中**有错误文本但无语句文本** | 单次错误事件 | 事后无法从日志确认失败的是哪条语句 |
| AG-3 | `pg_stat_statements` 归一化统计**不存在** | 永久（扩展未装） | 无"utility 语句计数"可作为旁证 |
| AG-4 | 该事务的 `state='disabled'` 痕迹保留在活动视图中 | 至连接结束 | 反向暴露"有人刻意关闭了采集" |
| AG-5 | 若 `log_statement` 未来被改为 `all` 再改回，抑制窗口会造成缺口 | 该窗口 | 需比对 GUC 变更历史才知道缺口存在 |

**AG-4 值得单独强调**：抑制动作本身会留下"采集被关闭"的痕迹。也就是说，**抑制留下的是"有人在隐藏"的信号，而不是"什么都没发生"的信号**。这一点必须写进报告，避免把"抑制成功"误读为"不可见"。

### 5.4 补偿审计设计（必须与 Phase 1 同批产出）

| 编号 | 补偿手段 | 覆盖的空白 | 是否需 DB 连接 | 是否含秘密 |
|---|---|---|---|---|
| CA-1 | **执行语句模板留档**：把将要执行的完整 SQL（含 `:'变量'` 占位符，不含值）作为证据文件保存 | AG-1、AG-2 | 否 | 否 |
| CA-2 | 事务外 pre/post `pg_roles` 快照（10 列，**不含口令列**）逐字段 diff | AG-1 | 是（只读） | 否 |
| CA-3 | 元组计数器 diff（`tup_inserted/updated/deleted`）证明无业务 DML | AG-1 | 是（只读） | 否 |
| CA-4 | `pg_auth_members` 快照 diff = 0（证明无 `GRANT gcos_app TO gcos_test_app`） | AG-1 | 是（只读） | 否 |
| CA-5 | 515 行 Catalog 快照 diff = 0（证明无 schema/policy/trigger 漂移） | AG-1 | 是（只读） | 否 |
| CA-6 | **文件型轮换记录**：时间、执行者、目标角色、方法、退出码、备份 ID | AG-1、AG-3 | 否 | 否 |
| CA-7 | **独立认证门**作为"验证器已生效"的唯一证明 | AG-2（正面替代） | 是（一次认证） | 否（仅输出布尔与 SQLSTATE 类） |
| CA-8 | 事务外 `SHOW` 四 GUC 的实际值，记录"抑制确已生效" | AG-5 | 是（只读） | 否 |
| CA-9 | GUC 变更前后的 `pg_settings.source` 比对（确认是 session 级而非常久修改） | AG-5 | 是（只读） | 否 |

**CA-1 是本设计新增的关键补偿**：日志被抑制时，"执行了什么"的权威记录改由**执行前留档的 SQL 模板**承担。模板中只有 `:'app_db_password'` 占位符，无值。这使得"事后可复现"不再依赖日志。这是把"日志"从"唯一证据"降级为"冗余证据"的正解。

### 5.5 明确不得宣称"零暴露"

**本设计明确声明：不存在零暴露方案。** 任何报告、证据、结论中都不得出现以下表述：

- "验证器未暴露"
- "日志已完全抑制"
- "无痕迹"
- "零泄露"

允许的最强表述是：**"在 `<列举的通道>` 上未观测到暴露；在 `<列举的通道>` 上暴露不可消除。"** 本报告 §5.2 即为该表述的完整版。

---

## 6. D-4：依赖安装

### 6.1 固定版本与可信 Wheel 哈希

| 项目 | 值 | 等级 |
|---|---|---|
| 包名 | `psycopg2-binary` | 指定 |
| 版本 | **`2.9.13`**（精确固定，禁止 `>=`、`~=`、`^`） | 指定 |
| 目标 Wheel 文件名 | `psycopg2_binary-2.9.13-cp313-cp313-win_amd64.whl` | STATICALLY SUPPORTED |
| Wheel 字节数 | **2,767,914** | STATICALLY SUPPORTED |
| **Wheel SHA-256** | **`691da68ae5dd7c3ac77514357d35ece7b1ba8b5f3e6c92735198aa6159c355c8`** | STATICALLY SUPPORTED |
| 来源 | 本地 PyPI 元数据快照 `C:/Users/Administrator/AppData/Local/Temp/s2b_bind/psycopg2-binary.json`（`info.version=2.9.13`，`urls[].digests.sha256`），文件 SHA `b82539cc…`，mtime 2026-11-29 22:13 | VERIFIED（元数据文件存在且内容可解析，共 67 个文件条目） |
| 本机 Python | **3.13.14**，`win-amd64`（`sysconfig.get_platform()`） | VERIFIED |
| 兼容性 | wheel tag `cp313-cp313-win_amd64` 与本机解释器/平台**精确匹配**；`requires_python >=3.10` 满足 | STATICALLY SUPPORTED |

**备选（不推荐）**：sdist `psycopg2_binary-2.9.13.tar.gz`（378,112 B，`e324ecf60f952d21dd11413b8bbed0951bbd99579a06fd06f28bfc37737cd373`）。本机无 C 编译器（此前已核实），**编译路径不可用**，仅作为"wheel 不可得"时的最后手段。

**等级说明**：上述哈希来自 PyPI 官方元数据的本地快照，**不等于**已对真实 wheel 字节做过校验（本任务禁止下载/安装）。故等级为 STATICALLY SUPPORTED，而非 VERIFIED。**实施阶段必须用 `--require-hashes` 让 pip 强制校验，校验失败即中止**——这才是把该哈希从"声明"升级为"证明"的动作。

### 6.2 独立 venv

| 项目 | 设计要求 |
|---|---|
| 路径 | `C:/Users/Administrator/.gcos_pg16_env/.venv-credgen`（与凭证目录同级，便于整体隔离与删除） |
| 创建方式 | `python -m venv <path>`（使用本机 3.13.14，不下载其他解释器） |
| 隔离要求 | 不修改系统 Python 的 `site-packages`；不设置全局 `PYTHONPATH`；所有调用显式使用 `<path>/Scripts/python.exe` |
| 依赖闭包 | **仅** `psycopg2-binary==2.9.13`。`--no-deps` 强制，因为 psycopg2-binary 无必需运行时依赖 |
| 回滚 | 删除该目录即完全回退（无注册表、无系统路径变更） |

### 6.3 安装流程（hash-pinned、离线优先）

设计流程（**本任务不执行任何一步**）：

1. 建 venv，升级 pip 到锁定版本（或使用 venv 自带 pip，不升级——更保守，建议后者）。
2. 准备 `requirements-credgen.lock`，内容仅一行：
   ```
   psycopg2-binary==2.9.13 --hash=sha256:691da68ae5dd7c3ac77514357d35ece7b1ba8b5f3e6c92735198aa6159c355c8
   ```
3. 将 wheel 置于受控目录（如 `.gcos_pg16_env/wheels/`）。
4. **离线安装**：
   ```
   <venv>/Scripts/python.exe -m pip install \
     --no-index --find-links <wheel_dir> \
     --require-hashes --no-deps \
     -r requirements-credgen.lock
   ```
5. `--no-index` 使 pip 不访问网络；`--require-hashes` 使哈希不匹配即失败；`--no-deps` 阻止任何隐式依赖。

**为什么 `--no-index` 是必须的而非可选的**：`--require-hashes` 只保证"装的东西哈希对"，不保证"装的东西是最初想要的那个版本"。若不加 `--no-index`，pip 仍可能解析到其他来源。离线 + 哈希 + 无依赖三者叠加，才构成"装的一定是这一个字节序列"。

### 6.4 安装前后验证

| 阶段 | 检查 | 通过判据 |
|---|---|---|
| 安装前 | wheel 文件 SHA-256 | 等于 `691da68a…c355c8` |
| 安装前 | wheel 文件名与 tag | 含 `cp313-cp313-win_amd64` |
| 安装后 | `psycopg2.__version__` | 以 `2.9.13` 开头 |
| 安装后 | `psycopg2.extensions.libpq_version()` | 返回可解析的整数版本，且 ≥ 160000（PG16 客户端库） |
| 安装后 | `pip freeze` | **恰好一行** `psycopg2-binary==2.9.13` |
| 安装后 | `pip check` | 无 broken requirement |
| 安装后 | 能力探测（关键） | 断言 `PQencryptPasswordConn` 的绑定**存在且可调用**（用一个明确的无效参数触发 `TypeError`/`ValueError`，证明符号可达；**不生成任何真实验证器**） |
| 安装后 | venv 隔离性 | 系统 `python -c "import psycopg2"` 仍失败（证明未污染系统环境） |

**最后一项"能力探测"是本设计的关键验收点**：安装成功不等于所需 API 可用。必须证明 `PQencryptPasswordConn` 这条路径真实存在，否则 D-2 的"客户端生成验证器"方案在实施期才发现不可用，会导致整个 Phase 1 返工。

### 6.5 禁止事项（D-4 红线）

- 禁止 `pip install psycopg2-binary`（无版本）
- 禁止 `pip install --upgrade`
- 禁止 `>=`、`~=`、`^`、`*` 等任何非精确约束
- 禁止省略 `--require-hashes`
- 禁止省略 `--no-deps`
- 禁止在有网络的情况下不加 `--no-index`
- 禁止安装到系统 Python（不用 `--user`，不用全局）
- 禁止因"装不上"而降级为"服务端派生"而不重新申请授权（见 §6.6）
- 禁止在安装过程中把任何凭证写入命令、日志或证据

### 6.6 若不批准 D-4 的降级路径

| 路径 | 传输物进入 SQL 文本 | 泄露后果 | 依赖 | 评估 |
|---|---|---|---|---|
| (b) 客户端生成验证器（本设计推荐） | **SCRAM 验证器**（非明文） | 攻击者获得验证器；验证器不能直接用于登录（需 SCRAM 交互或离线攻击） | psycopg2 |
| (a) 服务端派生（`PASSWORD :'var'`） | **明文口令**（psql 客户端替换后送服务器） | 攻击者获得明文；**可复用于其他系统**（若复用口令） | 无 |

**结论**：(b) 严格优于 (a)，**前提是 D-4 获批**。若 D-4 不获批，(a) 成为唯一路径，此时必须：
- 在裁决表中明确接受"明文进入 SQL 文本"的风险
- 抑制集必须完整生效（否则明文进日志）
- 该口令在使用后**必须立即再次轮换**（使泄露的明文失效）
- 补偿审计需额外覆盖"明文是否进入 Docker stderr"

> 注意：此处的 "(a)/(b)" 与 2026-11-29 任务 I 的 §3.3 编号一致，便于交叉引用。

---

## 7. 后续实施任务拆分与依赖关系

完整表格见 `IMPLEMENTATION_TASK_BREAKDOWN.csv`。依赖拓扑如下：

```
                    ┌─────────────────────────────────────────┐
                    │ 本任务（设计）PARTIAL，等待 D-1..D-7 裁决 │
                    └───────────────────┬─────────────────────┘
                                        │
        ┌───────────────┬───────────────┼───────────────┬──────────────┐
        v               v               v               v              v
   T-01 CI 门禁     T-02 移除默认    T-03 app-db.env  T-04 加载器    T-05 依赖
   (D-1/防线B)      回退(SRC-6)      独立凭证文件      解耦           安装(D-4)
        │               │               │               │              │
        │               │               └───────┬───────┘              │
        │               │                       v                      │
        │               │              T-06 初始化脚本扩展              │
        │               │              (迁移前创建 gcos_app)            │
        │               │                       │                      │
        └───────────────┴───────────────────────┴──────────┬───────────┘
                                                           v
                                            T-07 Phase 1 凭证同步
                                            （唯一写语句，需 D-3 裁决）
                                                           │
                                                           v
                                            T-08 独立认证门（AUTH GATE）
                                                           │
                                              ┌────────────┴────────────┐
                                              v                         v
                                     T-09 轮换记录归档        T-10 CART-T1/T1-T12 重跑
                                                              （需单独授权）
```

| 任务 | 内容 | 前置依赖 | 需创始人新授权 | 触及生产风险 |
|---|---|---|---|---|
| T-01 | CI 追加 R-CI-1/R-CI-2 + `0001` 单点白名单 | D-1 裁决 | 是（改 CI 文件） | 无 |
| T-02 | `database.module.ts` 移除 SRC-6 默认回退，fail-closed | D-1/D-5 裁决 | 是（改源码） | **有**（生产连接行为变化） |
| T-03 | 新建 `app-db.env`（单键，独立 ACL） | D-2 裁决 | 是（新建凭证文件） | 无 |
| T-04 | `test-db.config.ts` 删别名 + 键拒绝表 + 路径白名单 | D-2 裁决 | 是（改源码） | 无（仅测试路径） |
| T-05 | venv + hash-pinned 安装 psycopg2-binary | D-4 裁决 | 是（装软件） | 无 |
| T-06 | `02-provision-app-credential.sh` 新建 | T-03 | 是（新增初始化步骤） | 无（仅新环境） |
| T-07 | Phase 1：`ALTER ROLE gcos_app WITH PASSWORD <verifier>` | T-03,T-04,T-05,T-06,D-3 裁决 | 是（DB 写） | **有** |
| T-08 | 独立认证门 | T-07 | 是（一次认证） | **有** |
| T-09 | 文件型轮换记录 + 归档 | T-07 | 否（沿用既有备份制度） | 无 |
| T-10 | CART-T1 / T1–T12 重跑 | T-08 通过 | 是（独立任务书） | **有** |
| T-11 | 角色标识核验 + 目录派生解析（禁止硬编码拥有者角色名） | D-7 裁决 | 是（改门禁 SQL / 新增说明文件） | 无 |

**关键路径**：T-03 → T-06 → T-07 → T-08。T-01/T-02/T-05 可并行且不阻塞关键路径，其中 T-05 最耗时，应最早启动。

**T-11 的处置原则**：不追求"统一某个拼写"，而追求**不依赖拼写**。做法三条：① 门禁与 Phase 1 中该角色名一律从系统目录派生（`pg_get_userbyid(datdba)`、`pg_roles.oid` 关联），不出现字面量；② 历史证据文件**不原地修改**（会破坏其 SHA 记录），以新增说明文件记录该可观测性缺陷；③ 任何人工执行的 SQL 在运行前必须先查询 `pg_roles` 确认实际名称，并把查询结果作为证据留存。这与项目既有的 `26I-A1_ERRATA_AND_EVIDENCE_VERIFICATION` 惯例一致。

---

## 8. 风险矩阵

| ID | 风险 | 可能性 | 影响 | 现有控制 | 残余 | 建议新增控制 |
|---|---|---|---|---|---|---|
| R-01 | 新环境仍用 SRC-3 创建 `gcos_app` | 中 | 高 | 无 | **高** | T-06 前置创建 + CI R-CI-1 |
| R-02 | 生产漏配 `APP_DB_PASSWORD` → 静默用 SRC-6 | **高** | **高** | 无 | **高** | T-02 fail-closed |
| R-03 | 别名 CP-1 使 `gcos_app` 复用 SRC-2 | 中 | 高 | canonical 优先（仅降低而非消除） | 中 | T-04 删别名 + 键拒绝表 |
| R-04 | 运维把两角色口令写进同一文件 | 中 | 高 | 无 | 中 | L-A 双向禁令 + ACL 分离 |
| R-05 | 抑制日志造成审计空白 | 高（必然） | 中 | D-3 允许集限制 | 中 | §5.4 CA-1..CA-9 |
| R-06 | 抑制动作本身留痕（`state='disabled'`） | 高（必然） | 低 | 无 | 低 | 报告中如实披露，不掩饰 |
| R-07 | `pg_stat_statements` 假阳性（以为关了其实没有） | **高** | 中 | Phase -1 已查明不存在 | 低 | 报告中禁止声称已关闭 |
| R-08 | `ALTER ROLE` 失败后日志无语句文本 | 中 | 中 | — | 中 | CA-1 语句模板留档 |
| R-09 | 装错轮子（错版本/错平台） | 中 | 中 | 无 | 中 | hash-pinned + `--no-index` + tag 断言 |
| R-10 | 装上了但没有 `PQencryptPasswordConn` | 中 | **高**（Phase 1 返工） | 无 | 中 | §6.4 能力探测 |
| R-11 | 人工键入的拥有者角色标识与实际不符 → `ALTER` 失败，或误改其他角色 | 中 | 高 | 无 | 中 | T-11 目录派生 + 执行前 `pg_roles` 确认留痕 |
| R-12 | down→up 循环使字面量重新生效 | **低** | 高 | `0001.down` 不 DROP ROLE（VERIFIED） | **低** | 保持现状，不加 DROP ROLE |
| R-13 | 备份介质外流带走两个字面量 | 中 | 高 | 备份盘物理控制 | 中 | 轮换使其失效（唯一有效手段） |
| R-14 | 远端 Git 历史含 SRC-3 | UNKNOWN | 高 | 无 | UNKNOWN | 轮换使其失效；不建议改历史 |
| R-15 | 拆分后被误判为"安全已达成"而跳过轮换 | 中 | 高 | 无 | 中 | 裁决表明确"拆分 ≠ 轮换完成" |

**R-12 的说明（VERIFIED）**：我原本预期"migrate down 会 DROP ROLE，导致再 up 时字面量重新生效"。实测 `0001_auth_tenant.down.sql` 与 `0015_...down.sql` 均**不含** `DROP ROLE`；全部 down 脚本中只有 `0013_quote_fee.down.sql:46` 的 `DROP ROLE IF EXISTS gcos_s1_owner`。因此 down→up 不会重置 `gcos_app` 的凭证。这是一个**消除了的风险**，值得记录（避免后续有人"顺手"在 down 里加 DROP ROLE 而引入该风险）。

---

## 9. 回滚边界

| 变更类别 | 回滚方式 | 是否可完全回退 | 边界说明 |
|---|---|---|---|
| T-01 CI 文件 | 文件级还原（SHA 复位） | **可** | 无外部状态 |
| T-02 / T-04 源码 | 文件级还原（SHA 复位） | **可** | 项目无 `.git`，故依赖文件级备份而非版本控制。**必须先做 pre-edit 备份** |
| T-03 `app-db.env` | 删除该文件 | **可** | 不影响 DB |
| T-05 venv | 删除 `.venv-credgen` 目录 | **可** | 无系统级残留 |
| T-06 初始化脚本 | 文件级还原 | **可**（仅影响未来新环境） | 已创建的角色不自动删除 |
| **T-07 凭证同步** | **COMMIT 前**：事务内断言失败 → 自动 ROLLBACK，验证器不变<br>**COMMIT 后**：**不可回退到旧验证器** | **部分** | 见下 |
| T-08 认证门 | 无需回滚（只读 + 一次认证） | 不适用 | — |
| T-09 记录 | 删除记录文件 | **可** | — |

### 9.1 T-07 回滚边界的严格定义

**为什么"COMMIT 后不可回退"**：回退到旧验证器需要旧验证器的字节。而任务书禁止读取/保存验证器。因此**不存在**"恢复旧口令"这条路径，无论技术上还是合规上。

**因此回滚语义被定义为两级**：

1. **事务级回滚**（首选）：`BEGIN` 内的前置守卫、`ALTER ROLE`、属性不变式断言三者同事务。任一断言失败 → `RAISE EXCEPTION` → 隐式 `ROLLBACK` → 验证器保持原值。**全程无需读取旧验证器**。这是唯一的"真正回退"。
2. **重放级回滚**（COMMIT 后发现问题的唯一手段）：用**同一新值**重新执行 `ALTER ROLE`。对认证而言幂等（同一口令仍能认证），但 SCRAM salt 会变，故验证器字节不同。**这只能修复"部分失败"，不能修复"选错了值"**。

**若发现选错了值**（例如 `app-db.env` 里填的是别的系统的口令）：唯一出路是**用正确的值再执行一次 `ALTER ROLE`**，即"向前修复"。旧值就此永久失效，不会有残留风险——这反而是好事。

**必须写入 Phase 1 执行模板的约束**：`ALTER ROLE` 必须与前置守卫、属性不变式断言处于**同一个 `BEGIN/COMMIT` 块**。任何把断言拆到事务外的写法都会摧毁唯一的真回退路径。

### 9.2 不得使用的回滚手段

- `ALTER ROLE ... PASSWORD NULL`（禁用登录，属权限变更，超出"只改验证器"范围）
- `ALTER ROLE ... NOLOGIN`（同上）
- 任何 `DROP ROLE` / `CREATE ROLE` 重建（会改变 OID，破坏 `pg_authid` 引用与 0015 的 owner 断言）
- `pg_dumpall --globals-only` 导出后再恢复（导出即验证器外泄，明令禁止）
- 从 `pre_*.dump` 恢复（`pg_dump` 自定义格式**不含角色**，无法恢复 `pg_authid`；且恢复会覆盖业务数据）

---

## 10. 验收标准

| 编号 | 验收项 | 判据 | 适用任务 |
|---|---|---|---|
| AC-1 | `0001_auth_tenant.sql` 未被修改 | SHA = `fd4dbfb2…a87d` | 全部 |
| AC-2 | `infrastructure/db/` 内字面量数仍为 1 且仅白名单内 | grep 计数 = 1 且路径命中白名单 | T-01 |
| AC-3 | `database.module.ts` 无凭证回退默认 | 静态检查无 `?? '<长串>'` 模式 | T-02 |
| AC-4 | `test-db.config.ts` 无 `APP_PASSWORD` 别名 | 静态检查 `TEST_DB_ENV_ALIASES` 不含该键 | T-04 |
| AC-5 | `app-db.env` 仅 1 个键且为 `APP_DB_PASSWORD` | 键名枚举 | T-03 |
| AC-6 | `db.env` 键集合未变（2 键） | 键名枚举 | T-03 |
| AC-7 | 迁移前 `gcos_app` 已存在 | `002` 脚本执行后 `pg_roles` 命中 1 行 | T-06 |
| AC-8 | `gcos_app` 属性五项不变 | `rolcanlogin=t`、`rolsuper/rolbypassrls/rolcreatedb/rolcreaterole=f` | T-07 |
| AC-9 | `gcos_app` 的 `oid` 未变 | post == pre | T-07 |
| AC-10 | `gcos_test_app` 属性完全未变 | pre/post 逐字段相等 | T-07 |
| AC-11 | `pg_auth_members` diff = 0 | 无新成员关系 | T-07 |
| AC-12 | 515 行 Catalog diff = 0 | 无 schema/policy/trigger 漂移 | T-07 |
| AC-13 | 元组计数器零增量 | `tup_inserted/updated/deleted` diff = 0/0/0 | T-07 |
| AC-14 | 认证门 PASS | `current_user='gcos_app'` 且 `transaction_read_only='on'` | T-08 |
| AC-15 | 秘密扫描 0 命中 | 全目录扫描 `TOTAL_HITS=0` | 全部 |
| AC-16 | 轮换记录落盘 | 含时间/执行者/角色/方法/退出码/备份 ID | T-09 |
| AC-17 | 未声称零暴露 | 报告检索无"零暴露/无痕迹/已完全抑制" | 全部 |
| AC-18 | 依赖版本精确 | `pip freeze` 恰为 `psycopg2-binary==2.9.13` | T-05 |
| AC-19 | 能力探测通过 | `PQencryptPasswordConn` 绑定可达 | T-05 |
| AC-20 | 相关 SQL 不含硬编码的拥有者角色名 | 静态检索：涉及该角色的语句均为目录派生（`pg_get_userbyid` / `oid` 关联） | T-07 / T-11 |

---

## 11. 创始人裁决表 D-1 至 D-4（+ 新增 D-5 至 D-7）

完整结构化版本见 `FOUNDER_DECISION_TABLE_D1_D4.csv`。

### D-1 历史硬编码凭证治理

| 项 | 内容 |
|---|---|
| 问题 | `0001_auth_tenant.sql:14`（SRC-3）与 `database.module.ts:13`（SRC-6）各含一个明文口令字面量 |
| 建议 | **不改 `0001`**；以"迁移前创建 + CI 门禁 + 一次性轮换"三层治理；治理目标是**使值失效**而非删除字面量 |
| 需要你决定 | ① 是否接受"不删字面量、只使其失效"这一治理语义？② 是否批准 T-01（改 CI）？③ 是否接受 `0001` 在 CI 中被单点白名单（意味着 CI 永久容忍一处已知字面量）？ |
| 若不裁决 | 无法进入 T-01/T-02；`gcos_app` 凭证同步仍可在旧语义下进行，但新环境继续继承该缺陷 |
| 风险提示 | 备份与远端历史中的字面量**无法清理**；唯一有效手段是轮换 |

### D-2 凭证来源拆分

| 项 | 内容 |
|---|---|
| 问题 | `APP_PASSWORD`（SRC-2）同时是 `gcos_test_app` 的口令与 `gcos_app` 的目标口令；耦合点 `test-db.config.ts:74` |
| 建议 | 新增 `app-db.env:APP_DB_PASSWORD`（SRC-5）作为 `gcos_app` 独立来源；`gcos_test_app` 完全不变；删除别名；**不做任何 GRANT 成员关系** |
| 需要你决定 | ① 是否批准新增 `app-db.env`？② 是否批准删除 `APP_PASSWORD → APP_DB_PASSWORD` 别名（会使"用 db.env 当测试 env"彻底不可用）？③ 是否批准 `database.module.ts` 改为 fail-closed（**生产行为变化**）？ |
| 若不裁决 | 可走旧路径（单源双角色），但需明确接受"一个口令解锁两个角色"，且 D-5/R-03 残留保持为高 |
| 风险提示 | 改名/合并角色会被 `0015` 前置条件阻断，**故仅拆分凭证是唯一可行方向** |

### D-3 日志抑制与审计

| 项 | 内容 |
|---|---|
| 问题 | 抑制日志可降低验证器暴露，但造成审计空白 |
| 建议 | **允许集仅 4 项**：`track_activities`、`log_statement`、`log_min_error_statement`、`log_min_duration_statement`。其中仅前两项有效，后两项为幂等声明。`pg_stat_statements` **不可用**（不存在），不得声称已关闭 |
| 需要你决定 | ① 是否批准该 4 项允许集？② 是否接受"审计空白 AG-1..AG-5 + 补偿审计 CA-1..CA-9"？③ 是否接受报告中**不得**出现"零暴露"表述？ |
| 若不裁决 | T-07 无法执行（抑制是 Phase 1 的前置） |
| 风险提示 | 抑制本身留痕（`state='disabled'`）；WAL/内存/网络通道不可消除 |

### D-4 依赖安装

| 项 | 内容 |
|---|---|
| 问题 | 客户端生成 SCRAM 验证器需要 libpq 绑定，本机缺 |
| 建议 | `psycopg2-binary==2.9.13`，wheel `cp313-cp313-win_amd64`，SHA-256 `691da68a…c355c8`，独立 venv，`--no-index --require-hashes --no-deps` |
| 需要你决定 | ① 是否批准安装？② 是否接受该哈希（来源为本机 PyPI 元数据快照，需在安装时由 `--require-hashes` 实际校验）？③ 是否接受 `--no-index` 离线安装（需先把 wheel 放入受控目录）？ |
| 若不批准 | 只能走"服务端派生"（明文进 SQL 文本），暴露面更大；届时需另行批准该风险并追加"用完立即再轮换" |
| 风险提示 | 安装成功 ≠ API 可用；必须执行能力探测（AC-19） |

### D-5（新）第二处硬编码字面量 SRC-6 的处置

| 项 | 内容 |
|---|---|
| 发现 | `apps/api/src/db/database.module.ts:13` 存在运行时回退默认口令，此前 D-1 认定未覆盖 |
| 建议 | 与 D-1 合并处置：改为 fail-closed（T-02），并在同一变更中补充生产发布说明 |
| 需要你决定 | 是否将其纳入 D-1 的批准范围，还是单独立项？ |
| 风险提示 | 该变更会让"漏配环境变量"从"静默可用"变为"启动失败"。这是**期望行为**，但需运维知晓 |

### D-6（新）CI 门禁规则的具体形式

| 项 | 内容 |
|---|---|
| 发现 | 现有 secret scan 不覆盖 SQL 口令字面量与凭证回退默认 |
| 建议 | 追加 R-CI-1（SQL 字面量）与 R-CI-2（JS 凭证回退），并对 `0001_auth_tenant.sql` 单点白名单 |
| 需要你决定 | 是否接受"CI 中永久存在一处白名单"？替代方案是接受 CI 永久红或放弃该规则 |
| 风险提示 | 规则过宽会产生误报（如 `PASSWORD :'var'`），已在设计中排除；但未来新写法可能误报，需保留调整权 |

### D-7（新）拥有者角色标识的解析方式

| 项 | 内容 |
|---|---|
| 发现 | 该"库拥有者角色"的标识在**磁盘冻结 SQL** 与**工具回显**之间存在两种字符序列，指向同一角色。经逐字节核验，磁盘侧在 `0015`、初始化脚本与历史报告中彼此一致，**不存在笔误**；不一致发生在"人眼所见"与"文件所存"之间 |
| 影响 | 若 Phase 0 / Phase 1 的门禁 SQL 硬编码该名称而拼写与实际不符，`pg_roles` 将查无此行 → 门禁**误失败**；更危险的是操作者可能据此尝试"创建"一个本不该存在的角色，从而改变角色拓扑（违反"不改变角色权限/拓扑"原则） |
| 建议 | 所有涉及该角色的 SQL 一律从系统目录派生：`SELECT pg_get_userbyid(datdba) FROM pg_database WHERE datname = '%s'`（`'%s'` 为冻结库名）。`0015` 的前置断言保持不变（它是冻结文件，且其断言使用的是磁盘侧一致序列） |
| 需要你决定 | 是否批准 T-11（目录派生 + 执行前确认 + 新增可观测性说明文件）？ |
| 风险提示 | 不采用目录派生则 R-11 保持为**中/高**；目录派生本身**不改变任何权限、Owner、ACL 或角色拓扑** |

---

## 12. 未决与未知清单

| ID | 内容 | 为何未决 | 等级 |
|---|---|---|---|
| U-1 | 远端 Git 是否存在、是否含 SRC-3 | 工作区无 `.git`，无法判定远端 | UNKNOWN |
| U-2 | `Downloads/` 10 组交付包与 `I:/` 三套网站包是否含 SRC-3/SRC-6 | 未逐包解压（超出本任务只读范围） | UNKNOWN |
| U-3 | SRC-3 与 SRC-6 是否同值 | **禁止比较**（属比较明文） | NOT AUTHORIZED |
| U-4 | `track_activity_query_size` 的 GUC context | 未核验 `guc_tables.c` 对应条目 | UNKNOWN |
| U-5 | 本机是否存在 C 编译器（sdist 备选路径可行性） | 沿用此前结论"缺编译器"，未复检 | STATICALLY SUPPORTED |
| U-6 | `gcos_test_app` 当前是否仍为库 owner | 沿用 23/24 号报告，本任务未连库复检 | STATICALLY SUPPORTED |
| U-7 | `db.env` 两键长度是否仍为 43 | 沿用诊断报告元数据，本任务仅验键名 | STATICALLY SUPPORTED |

---

## 13. 最终状态与停止声明

### 13.1 最终状态

**PARTIAL — DESIGN COMPLETE WITH OPEN DECISIONS**

判定理由：

- **设计已完成**：D-1 至 D-4 全部问题已逐条回答，并给出了可执行的任务拆分（11 项）、依赖拓扑、风险矩阵（15 项）、回滚边界（含 T-07 的两级回滚语义）与验收标准（20 项）。
- **为何不是 PASS**：D-1 至 D-4 均为待裁决项，设计对象本身尚未获批；且本任务在审查过程中**新发现三项需裁决的事实**（D-5 第二处字面量、D-6 CI 缺口、D-7 角色标识解析）。把"设计完成"报告为 PASS 会掩盖"设计对象尚未获批"这一事实。
- **为何不是 BLOCKED**：未遇到需要"修改冻结 Migration、读取秘密、连接数据库、执行写入"才能继续的情形。全部设计问题均在静态范围内解决，未触发任何停止条件。

### 13.2 三项新发现对本设计的影响

| 发现 | 对设计的影响 |
|---|---|
| D-5：`database.module.ts:13` 第二处字面量 | D-1 的处置对象从 1 处扩为 2 处；治理面扩大但不改变方法论 |
| D-6：CI 无 SQL 字面量规则 | D-1 防线 B 从"可选加固"升级为"必需控制"，否则 R-01 无法从"高"降级 |
| D-7：拥有者角色标识存在两种字符序列 | 不影响设计本体，但要求所有相关 SQL 改为目录派生；否则门禁可能误失败 |

### 13.3 停止声明

- 本任务**已完成静态审查与设计**，现立即停止。
- 未连接 PostgreSQL、未执行任何 SQL/Migration/写入、未安装任何软件、未修改任何源码/配置/环境文件/Migration/冻结文件、未生成验证器、未尝试认证、未执行 Phase 0/Phase 1/AUTH Gate/CART-T1/T1–T12。
- **本报告不授予任何实施权限。** §7 的 11 项任务全部需要创始人就 D-1..D-7 逐项裁决后，以**独立任务书**授权执行。
- 取证事件 E-1 已按 §1.2 完整披露，建议将 `database.module.ts:13` 的字面量视为已泄露。
- 完成后按 `GCOS-PERMANENT-BACKUP-POLICY-001` 执行非破坏性收尾备份（不改动任何业务文件）。

---

*本报告为设计产物。设计结论不等于实施授权；"拆分凭证来源"不等于"轮换已完成"；"凭证拆分完成"不等于"系统已安全"。*
