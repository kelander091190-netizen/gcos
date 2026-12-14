# 0014A `oidvector`/`oid[]` 类型兼容性缺陷分析与最小修复设计报告

- 文件：`0014A_OIDVECTOR_DEFECT_ANALYSIS_REPORT.md`
- 任务：`GCOS-MVP05-S2-0014A-OIDVECTOR-TYPE-COMPATIBILITY-REMEDIATION-DESIGN-001`
- 日期：2026-11-28
- 类型：READ-ONLY SOURCE AUDIT + REMEDIATION DESIGN
- 目标数据库：`gcos_mvp05_s2_test`（本任务未连接）
- 当前数据库状态依据：B 阶段 `B_FINAL_STATE_VERIFICATION.log`（step 14 状态）
- 最终状态：**DESIGN COMPLETE — AWAITING FOUNDER APPROVAL**

> 本任务未连接 PostgreSQL，未执行任何 SQL/Migration，未修改任何正式 Migration 文件、冻结账本、应用源码、CartModule、备份或数据库。所有结论来自静态文件核验与 B 阶段已保存日志。

---

## 一、范围与边界遵守

| 要求 | 本任务状态 |
|---|---|
| 只读检查 0014a 完整 SQL | 已完成 |
| 只读检查相关 Migration、函数定义与冻结账本 | 已完成 |
| 分析 `oidvector` 与 `oid[]` 比较错误 | 已完成 |
| 提出最小修复补丁草案 | 已完成，见 `0014A_MINIMAL_PATCH_DRAFT.diff` |
| 分析函数匹配、幂等性、权限、事务边界影响 | 已完成，见第六、七节 |
| 编写 Decision Request 与 ADR 草案 | 已完成，见独立文件 |
| 记录原文件 SHA、建议补丁内容与预期新 SHA 计算方法 | 已完成，见第八节 |
| 修改正式 Migration 文件 | 未执行 |
| 更新冻结账本 | 未执行 |
| 连接数据库 / 执行 SQL / Migration / Down / 清理 | 未执行 |
| step 16、17 / G12 / T1–T12 / CartModule 切换 | 未执行 |
| 修改备份策略或删除旧备份 | 未执行 |

---

## 二、证据基线与原始 SHA-256

| 文件 | 大小(bytes) | SHA-256 | 用途 |
|---|---:|---|---|
| `infrastructure/db/0014a_cart_guard_fix.sql` | 7,457 | `d53008555c4407aace9dc221ed6486bee95be19ee32877aad3d4004b75d8d4a9` | 缺陷所在正式 Up Migration |
| `infrastructure/db/0014a_cart_guard_fix.down.sql` | 4,978 | `101d71f3e476ed7561280288ff877b170ed1057c9a7a823a014b9c45e71b8107` | 只读复查，排除同类谓词 |
| `infrastructure/db/0001_auth_tenant.sql` | 6,239 | `fd4dbfb266618d08f238768fd93e2a5a3085a9daccd44870766d54763ddaa87d` | `gcos_tenant_id()` 定义来源 |
| `infrastructure/db/0014_cart.sql` | 7,602 | `5c8291cb0306d136f3ed08c6e4f344edf120cf3309663e13a487b0b4732bcf97` | 下游依赖 0014a 约束的冻结 Migration |
| `infrastructure/db/postgres_migration_ledger_control.sql` | 26,706 | `1e9f4409a743c5f77eb888338056f6e39c69d96c086cb8904d66bc32958aff2d` | 冻结账本；本任务未更新 |
| `GCOS_BACKUP_SYSTEM/B_STEP_15_0014a_cart_guard_fix.log` | — | 见专项 SHA 清单 | B 阶段真实失败原始日志 |
| `GCOS_BACKUP_SYSTEM/B_FINAL_STATE_VERIFICATION.log` | — | 见专项 SHA 清单 | step 14 状态保持证据 |

冻结账本中 0014a 注册项为：

```text
('0014a_cart_guard_fix:UP',   '0014a_cart_guard_fix', 'UP',
 'infrastructure/db/0014a_cart_guard_fix.sql',
 'd53008555c4407aace9dc221ed6486bee95be19ee32877aad3d4004b75d8d4a9', 15)
```

本任务未修改该条目。

---

## 三、失败现场复述

B 阶段 step 15 使用正确文件、正确 SHA、正确数据库、正确角色执行，事务开始后立即失败：

```text
BEGIN
ERROR:  operator does not exist: oidvector = oid[]
LINE 6:      AND p.proargtypes = '{}'::oid[]
HINT:  No operator matches the given name and argument types.
QUERY:  SELECT p.oid
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.proname = 'gcos_tenant_id'
          AND p.proargtypes = '{}'::oid[]
CONTEXT:  PL/pgSQL function inline_code_block line 34 at SQL statement
MIGRATION_EXIT=3
```

失败后只读核验显示：表 31、索引 92、约束 168、函数 33、触发器 9、RLS 19、Policy 19，与 step 14 后完全相同；`product_id_store_tenant_uq=0`。因此 0014a 的事务已回滚，当前数据库仍为 step 14 状态。

---

## 四、根因分析

### 4.1 直接原因

`0014a_cart_guard_fix.sql` 第 62 行：

```sql
AND p.proargtypes = '{}'::oid[];
```

`pg_catalog.pg_proc.proargtypes` 的系统目录类型是 **`oidvector`**，而右侧 `'{}'::oid[]` 是 **`oid[]`**。PostgreSQL 没有 `oidvector = oid[]` 操作符，也没有可用于该比较的隐式转换，因此在 SQL 解析/规划阶段即报：

```text
operator does not exist: oidvector = oid[]
```

这不是运行时数据问题，也不是前置角色/对象缺失；错误发生在谓词类型解析阶段，早于任何行匹配判断。

### 4.2 为什么原意图不能被忽略

该谓词服务于 0014a 的 fail-closed 前置门禁：确认 `public.gcos_tenant_id()` 零参数函数存在。下游 `0014_cart.sql` 的 RLS 策略直接调用 `public.gcos_tenant_id()`；若函数缺失，0014 会以更隐蔽的方式失败或产生错误策略边界。因此必须保留“零参数函数存在”的检查，不能简单删除。

### 4.3 为什么 0014a 之前未被发现

- 0014a 是 26C 阶段新增的补丁文件，仅做过静态审查，未在真实 PostgreSQL 执行；
- 24 号真实执行的是冻结 `0014_cart.sql`，失败点不同（空白库缺 `public.product` 与 `regclass` 解析问题）；
- 26C/26E/26G/26H 审计聚焦 SQL 与账本一致性、ACL、Owner、列权限，未做 PostgreSQL 系统目录类型级执行验证；
- B 阶段是该文件首次真实执行，因此首次暴露类型不兼容。

### 4.4 影响范围

全量只读检索 `infrastructure/db/` 后：

- `p.proargtypes` 仅出现在 `0014a_cart_guard_fix.sql` 第 62 行；
- `0014a_cart_guard_fix.down.sql` 不含同类谓词；
- `gcos_tenant_id()` 在 `0001_auth_tenant.sql` 第 82 行定义为 `CREATE OR REPLACE FUNCTION gcos_tenant_id() RETURNS CHAR(26)`，即零参数函数；
- 其他 Migration 只调用函数，不查询 `proargtypes`。

结论：缺陷是单文件、单行、单谓词问题，不具备扩散性。

---

## 五、最小补丁草案

建议将唯一一行：

```sql
     AND p.proargtypes = '{}'::oid[];
```

替换为：

```sql
     AND p.pronargs = 0;
```

完整统一差异见：

`docs/recovery/post-zip-history/0014A_MINIMAL_PATCH_DRAFT.diff`

该草案：

- 不修改正式 Migration 文件；
- 不更新冻结账本；
- 不改变 `BEGIN/COMMIT` 边界；
- 不改变 0014a 的约束创建/校验逻辑；
- 不改变权限、角色、Owner、ACL 或 RLS；
- 不改变下游 0014/0015 文件。

### 5.1 采用 `pronargs = 0` 的理由

- `pg_proc.pronargs` 直接表示函数声明的输入参数个数，是 `integer`，不存在 `oidvector`/`oid[]` 类型冲突；
- 0001 中 `gcos_tenant_id()` 明确是零参数函数，`pronargs = 0` 与冻结定义一致；
- PostgreSQL 不允许同一 schema 下同名、同输入参数个数的两个函数共存，因此该谓词仍保持唯一匹配；
- 抽取出的 `v_tenant_fn_oid` 后续仅做 `IS NULL` 存在性判断，不进行函数体或 OID 固定绑定，因此替换不改变后续控制流；
- 相比强制转换，改动更小、对系统目录内部表示依赖更低。

### 5.2 未采纳的替代方案

| 方案 | 未采纳原因 |
|---|---|
| `p.proargtypes = '{}'::oidvector` | 依赖 `oidvector` 字面量输入格式；该格式不直观，静态设计阶段不宜引入新的表示法风险。 |
| `p.proargtypes::oid[] = '{}'::oid[]` | 依赖显式 `oidvector -> oid[]` 转换；虽然可行，但比 `pronargs = 0` 多一层类型耦合。 |
| 删除函数存在性检查 | 削弱 fail-closed 门禁，可能让 0014 在缺失 `gcos_tenant_id()` 时产生更难定位的失败。 |
| 修改 `gcos_tenant_id()` 定义 | 超范围，且问题不在函数定义；会影响 0001 冻结基线与大量 RLS 策略。 |
| 修改 `0014_cart.sql` | 超范围；下游冻结文件无缺陷。 |

---

## 六、修复前后逻辑对比

| 维度 | 修复前 | 修复后（草案） | 影响 |
|---|---|---|---|
| 前置条件 SQL | `p.proargtypes = '{}'::oid[]` | `p.pronargs = 0` | 消除不存在的跨类型比较操作符 |
| 匹配 schema | `public` | `public` | 不变 |
| 匹配函数名 | `gcos_tenant_id` | `gcos_tenant_id` | 不变 |
| 匹配参数语义 | 声明零参数 | 声明零参数 | 语义等价 |
| 是否匹配带默认参数但实际可零参调用的函数 | 否 | 否 | 语义等价；保持 fail-closed |
| 抽取 OID 后续用途 | 仅判空 | 仅判空 | 不变 |
| 缺失函数行为 | 报 `55000` | 报 `55000` | 不变 |
| 约束已存在且定义正确 | NOTICE，无 DDL | NOTICE，无 DDL | 不变 |
| 约束不存在 | `ALTER TABLE ... ADD CONSTRAINT` | 同左 | 不变 |
| 约束定义不符 | 报 `55000` | 报 `55000` | 不变 |
| 事务边界 | `BEGIN` → `DO` → `COMMIT` | 同左 | 不变 |
| 失败回滚 | 整块回滚 | 整块回滚 | 不变 |
| 文件 SHA | `d5300855...` | `adf51a93...` | 必须更新账本与冻结基线（需另行授权） |

---

## 七、安全影响分析

### 7.1 函数匹配安全

- 修复后仍要求 schema 为 `public`、函数名为 `gcos_tenant_id`、参数个数为 0。
- 不会匹配其他 schema 的同名函数；不会匹配需要参数的函数。
- 不会匹配仅有默认参数的可零参调用形式；这与原 `proargtypes` 为空的意图一致，属于更严格的 fail-closed。
- 由于同 schema 同名同参数个数不可重复，不存在多义匹配。

### 7.2 幂等性

- 0014a 的幂等性来自约束存在性分支，而不是该函数查询。
- 修复不触碰第 133–209 行的约束校验与创建逻辑。
- 补丁后重复执行仍会：约束存在且定义正确 → NOTICE、无 DDL；约束不存在 → 创建并后置校验。
- 但冻结账本仍禁止重复执行已 APPLIED 的 migration_key；文件级幂等不等于允许账本重放。

### 7.3 权限与角色

- 变更只读取 `pg_proc`、`pg_namespace` 系统目录；不执行 `GRANT`/`REVOKE`；
- 不改变 `gcos_app`、五个专用 Owner 或 `gcos_test_admin` 的属性；
- 不改变 0015 的 27 函数 Owner/ACL 矩阵；
- 执行身份仍应为 `gcos_test_admin`，不得改用 `gcos_test_app` 或运行时应用身份。

### 7.4 事务边界

- 替换行位于 `BEGIN;` 与 `COMMIT;` 之间的 `DO $$ ... $$` 块；
- 不新增、删除或移动事务控制语句；
- 前置条件失败仍由 `RAISE EXCEPTION ... ERRCODE = '55000'` 触发整块回滚；
- B 阶段已证明当前失败未留下部分对象；补丁后仍保持同一原子性模型。

### 7.5 下游依赖

- `0014_cart.sql` 依赖 `product_id_store_tenant_uq` 与 `public.gcos_tenant_id()`；补丁只修复对后者的检查方式，不改变依赖内容；
- `0015_security_definer_owner_hardening.sql` 的函数 Owner/ACL 矩阵不受影响；
- G12 尚未执行，也不因本设计获得执行授权。

### 7.6 风险残余

- 本设计未连接数据库，无法在真实 PostgreSQL 上验证补丁执行结果；必须由后续独立授权任务执行；
- 预期新 SHA 是基于当前原文件在内存中做唯一替换计算所得；若正式文件在授权前发生任何变化，必须重新计算；
- 账本更新必须作为独立受控变更处理，不能在本设计任务中完成。

---

## 八、原文件 SHA、补丁内容与预期新 SHA 计算方法

### 8.1 已记录值

| 项目 | 值 |
|---|---|
| 原文件 SHA-256 | `d53008555c4407aace9dc221ed6486bee95be19ee32877aad3d4004b75d8d4a9` |
| 原文件大小 | 7,457 bytes |
| 原文件行数 | 213 |
| 匹配到的旧谓词次数 | 1 |
| 建议替换文本 | `     AND p.pronargs = 0;` |
| 预期新文件大小 | 7,444 bytes |
| 预期新文件行数 | 213 |
| 预期新 SHA-256 | `adf51a9315632572a972bc9117f046600fa8ec76905522a17c694d9c597bafed` |

### 8.2 预期新 SHA 计算方法

在工作区根目录执行以下只读计算（不写回正式文件）：

```bash
python - <<'PY'
import hashlib
p = "infrastructure/db/0014a_cart_guard_fix.sql"
data = open(p, "rb").read()
old = b"     AND p.proargtypes = '{}'::oid[];"
new = b"     AND p.pronargs = 0;"
assert data.count(old) == 1
patched = data.replace(old, new, 1)
print(hashlib.sha256(patched).hexdigest())
PY
```

预期输出：

```text
adf51a9315632572a972bc9117f046600fa8ec76905522a17c694d9c597bafed
```

若正式补丁实施时输出不同，必须停止并检查：原文件是否已变化、替换次数是否仍为 1、换行符是否被改变、是否存在额外空白差异。

---

## 九、后续受控变更建议（本次未执行）

若创始人批准，后续应另开任务，并按以下顺序处理：

1. 以 `0014A_MINIMAL_PATCH_DRAFT.diff` 为唯一补丁来源，修改正式 `0014a_cart_guard_fix.sql`；
2. 验证文件大小 7,444 bytes、SHA-256 `adf51a93...`；
3. 独立复核补丁前后逐字差异，确认仅 1 行变化；
4. 在独立授权任务中更新冻结账本 0014a:UP 的 expected_sha256，并重新冻结相关 SHA 清单；
5. 重新做静态审查与独立审计；
6. 再单独申请执行授权，从当前 step 14 状态续跑 step 15–17；
7. 未经上述授权，不得执行 Migration、G12、T1–T12、Down 或 CartModule 切换。

---

## 十、Decision Request 与 ADR

- `docs/recovery/post-zip-history/0014A_DECISION_REQUEST.md`
- `docs/recovery/post-zip-history/0014A_ADR_DRAFT.md`

两者均为草案；本任务不代表创始人已批准任何补丁实施或后续执行。

---

## 十一、最终状态

**DESIGN COMPLETE — AWAITING FOUNDER APPROVAL**

本状态仅表示：缺陷分析、最小补丁草案、影响分析、DR 与 ADR 草案已完成。它不表示补丁已应用、账本已更新、数据库已变更、Migration 已续跑或任何测试已通过。
