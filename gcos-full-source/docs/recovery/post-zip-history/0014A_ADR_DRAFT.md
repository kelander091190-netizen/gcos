# ADR 草案 — 0014a 零参数函数谓词类型兼容修复

- ADR 编号：ADR-0014A-OIDVECTOR（草案）
- 文件：`0014A_ADR_DRAFT.md`
- 状态：**PROPOSED — AWAITING FOUNDER APPROVAL**
- 日期：2026-11-28
- 关联任务：`GCOS-MVP05-S2-0014A-OIDVECTOR-TYPE-COMPATIBILITY-REMEDIATION-DESIGN-001`
- 关联决策请求：`0014A_DECISION_REQUEST.md`

---

## 一、上下文

B 阶段完整 17 步 UP Migration 在 step 15 真实失败。失败文件为 `infrastructure/db/0014a_cart_guard_fix.sql`，失败原因为系统目录类型不兼容：

```sql
AND p.proargtypes = '{}'::oid[];
```

`pg_proc.proargtypes` 的类型为 `oidvector`，`'{}'::oid[]` 的类型为 `oid[]`，两者之间没有可用的比较操作符。错误在 SQL 解析/规划阶段触发，导致 `RAISE`-free 的前置查询直接失败，事务回滚。

该检查的意图是确认 `public.gcos_tenant_id()` 零参数函数存在。该函数在 `0001_auth_tenant.sql` 中定义为：

```sql
CREATE OR REPLACE FUNCTION gcos_tenant_id() RETURNS CHAR(26)
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.tenant_id', true), '')::character(26);
$$;
```

当前数据库保持 step 14 状态，B 阶段最终只读核验已证明 0014a 未留下对象变更。

---

## 二、决策（草案）

若创始人批准，采用以下最小修复：

```diff
-     AND p.proargtypes = '{}'::oid[];
+     AND p.pronargs = 0;
```

补丁仅替换 1 行。预期正式文件 SHA-256：

```text
adf51a9315632572a972bc9117f046600fa8ec76905522a17c694d9c597bafed
```

---

## 三、理由

1. `pronargs` 是整数类型，直接表达函数声明的输入参数个数，避免 `oidvector` 与 `oid[]` 的跨类型比较。
2. 0001 中冻结的 `gcos_tenant_id()` 是零参数函数，`pronargs = 0` 与该定义一致。
3. PostgreSQL 不允许同一 schema 下同名、同输入参数个数的两个函数共存，替换后仍保持唯一匹配。
4. 抽取的 `v_tenant_fn_oid` 只用于 `IS NULL` 判断，没有依赖原谓词内部表示的后续逻辑。
5. 修复不触碰 0014a 的约束存在性分支、DDL、权限、事务控制或账本结构。
6. 相比 `oidvector` 字面量或显式数组转换，`pronargs = 0` 修改面最小、解释成本最低。

---

## 四、后果

### 4.1 正面后果

- 0014a 前置门禁可在 PostgreSQL 16.6 上通过类型解析；
- 0014a 可继续以 fail-closed 方式验证 `gcos_tenant_id()` 存在；
- 约束创建/校验逻辑完全不变；
- 事务原子性与回滚语义不变；
- 可在后续授权任务中从当前 step 14 状态续跑 step 15–17。

### 4.2 负面或受限后果

- 正式文件 SHA 将从 `d5300855...` 变为 `adf51a93...`；
- 冻结账本中 0014a:UP 的 `expected_sha256` 必须在独立受控任务中更新；
- 相关 SHA 清单、审计报告与冻结基线必须重做；
- 本 ADR 草案本身不授权任何文件修改或 Migration 执行；
- 未获独立执行授权前，数据库必须继续停留在 step 14 状态。

### 4.3 风险残余

- 本设计未连接数据库，未真实执行补丁；
- 预期新 SHA 基于当前原文件的唯一内存替换，若原文件后续变化必须重算；
- 补丁后仍需通过真实 PostgreSQL 执行验证，不能以静态分析替代。

---

## 五、替代方案

| 方案 | 结论 |
|---|---|
| `p.proargtypes = '{}'::oidvector` | 不推荐；依赖不直观的 `oidvector` 字面量输入格式。 |
| `p.proargtypes::oid[] = '{}'::oid[]` | 可作备选；依赖显式系统目录类型转换，改动面略大。 |
| 删除零参数函数检查 | 拒绝；削弱 fail-closed 前置门禁。 |
| 修改 `gcos_tenant_id()` 定义 | 拒绝；问题不在函数定义，且会波及 0001 冻结基线和 RLS 策略。 |
| 修改 `0014_cart.sql` | 拒绝；下游冻结文件无缺陷，超范围。 |

---

## 六、合规性与不变项

本 ADR 草案及设计任务遵守：

- 不修改正式 Migration 文件；
- 不更新冻结账本；
- 不连接 PostgreSQL；
- 不执行 SQL/Migration/Down；
- 不清理数据库；
- 不执行 step 16、17；
- 不执行 G12、T1–T12；
- 不修改应用源码或切换 CartModule；
- 不修改备份策略或删除旧备份；
- 数据库保持 step 14 状态。

---

## 七、生效条件

本 ADR 只在创始人明确批准 DR-0014A-OIDVECTOR 的相应选项后才可转为 Accepted。

即使 ADR 转为 Accepted，也仍需分别获得以下授权：

1. 正式文件修改与账本更新；
2. SHA 清单重冻结与独立审计；
3. 从 step 14 状态续跑 step 15–17；
4. 任何后续 G12、T1–T12、集成测试或 CartModule 切换。

---

## 八、当前状态

**PROPOSED — AWAITING FOUNDER APPROVAL**
