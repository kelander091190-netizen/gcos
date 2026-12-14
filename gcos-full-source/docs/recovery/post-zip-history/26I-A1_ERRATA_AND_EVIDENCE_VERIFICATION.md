# 26I-A1 — 26I 执行准备方案勘误与证据清单复核

- 文件：`26I-A1_ERRATA_AND_EVIDENCE_VERIFICATION.md`
- 任务：`GCOS-MVP05-S2-26I-ERRATA-AND-EVIDENCE-VERIFICATION-001`
- 日期：2026-11-28
- 前置任务：26I
- 类型：DOCUMENTATION ONLY / APPEND-ONLY ERRATA
- 目标：修正 26I 执行准备方案中的两处表述问题，并独立复核 26I SHA 清单。
- 最终状态：**PASS — ERRATA AND SHA VERIFICATION COMPLETE**

> 本文件是追加式勘误，不替代、不覆盖、不修改 `26I_POSTGRES_STAGED_EXECUTION_READINESS_PLAN.md`。26I 原报告继续作为历史执行准备文件保留；本文件仅补充两处准确表述与独立证据复核结果。

---

## 一、授权范围与实际遵守情况

### 1.1 授权允许

- 只读读取 26I 原报告及其 SHA 清单；
- 只读读取 21、23、24 号历史报告；
- 新增勘误文件和 SHA 复核报告；
- 对本轮新增文件计算 SHA-256。

### 1.2 授权禁止

- 覆盖、修改或删除 26I 原报告；
- 修改 26A–26H 历史报告；
- 修改任何 SQL、Migration、账本或应用源码；
- 连接 PostgreSQL；
- 执行 SQL、Migration、G12、T1–T12；
- 启动、停止、清理容器或数据卷；
- 修改密码、环境变量或应用连接配置；
- 修改、删除或清理任何备份。

### 1.3 实际遵守

| 禁止事项 | 本轮状态 |
|---|---|
| 修改 26I 原报告 | 未执行 |
| 修改 26A–26H 历史报告 | 未执行 |
| 修改 SQL/Migration/账本/应用源码 | 未执行 |
| 连接 PostgreSQL | 未执行 |
| 执行 SQL/Migration/G12/T1–T12 | 未执行 |
| 操作容器、数据卷、数据库 | 未执行 |
| 修改密码、环境变量、应用连接配置 | 未执行 |
| 修改、删除、清理备份 | 未执行 |
| 新增文件 | 仅本勘误报告与 `26I-A1_SHA256.csv` |

---

## 二、26I 原报告基线与未变性确认

本轮直接读取真实文件并重新计算 SHA-256。

| 文件 | 大小(bytes) | 行数 | 本轮重算 SHA-256 | 26I 清单记录 SHA-256 | 结论 |
|---|---:|---:|---|---|---|
| `docs/recovery/post-zip-history/26I_POSTGRES_STAGED_EXECUTION_READINESS_PLAN.md` | 43,331 | 747 | `1b253409f12b1ce4c6419a199cfaca571b0b3db331bfd991046a385790c1d491` | `1b253409f12b1ce4c6419a199cfaca571b0b3db331bfd991046a385790c1d491` | SAME / 未变 |
| `GCOS_BACKUP_SYSTEM/26I_READINESS_SHA256.csv` | 11,270 | 46 | `187b8781f85efe74737479e71d5008d5eb95cb264492d31899fa4832d716c283` | 自引用按规则留空 | 可访问 / 可解析 |

结论：26I 原报告 SHA 与其自身清单中记录的计划文件 SHA 一致；本轮未覆盖、未修改、未删除原报告。

本勘误文件明确引用 26I 原报告 SHA：`1b253409f12b1ce4c6419a199cfaca571b0b3db331bfd991046a385790c1d491`。

---

## 三、勘误 1：21 号与 24 号任务归属

### 3.1 原报告中的表述问题

26I 原报告第 2.5 节已分别记录 21、23、24 号证据，但第 217 行第四节标题为：

> `## 四、21 号任务失败经验必须纳入`

该标题容易把后续 24 号任务的 `Migration 0014 Up` 执行失败误归到 21 号任务。由于本任务为 APPEND-ONLY ERRATA，不直接覆盖 26I 原文，本节仅追加准确表述。

### 3.2 正确归属

#### 21 号任务

- 任务：`GCOS-MVP05-S2-CART-POSTGRES-INTEGRATION-VERIFICATION-001`；
- 历史报告最终状态：`BLOCKED — ISOLATED POSTGRESQL ENVIRONMENT UNAVAILABLE`；
- 当时没有可用 PostgreSQL 服务、进程或监听端口；
- Docker daemon 不可用，Docker 服务处于 Stopped，启动尝试因权限不足失败；
- 环境变量中无可用隔离数据库连接配置；
- 未连接任何数据库；
- 未执行 Migration 0014 Up 或 Down；
- 未执行任何 SQL；
- 未运行 T1–T12 或回归测试；
- **不能将 21 号任务描述为 0014 Migration 执行失败。**

#### 23 号任务

- 任务：`GCOS-LOCAL-POSTGRES-16-6-ISOLATED-ENVIRONMENT-PROVISIONING-001`；
- 历史报告最终状态：`PASS — POSTGRESQL 16.6 ISOLATED TEST ENVIRONMENT READY`；
- 容器 `gcos-mvp05-s2-pg16-test` 历史记录为 `running|healthy`；
- 端口仅绑定 `127.0.0.1:55432 -> 5432/tcp`；
- 测试库 `gcos_mvp05_s2_test`、测试账户 `gcos_test_app`、独立卷均已建立；
- 23 号 PASS 仅代表环境准备完成；
- 不代表业务 Migration 已获授权；
- 不代表 0014 已通过；
- 不代表 T1–T12 已通过。

#### 24 号任务

- 任务：`GCOS-MVP05-S2-CART-POSTGRES-MIGRATION-AND-INTEGRATION-VERIFICATION-001`；
- 实际执行 `infrastructure/db/0014_cart.sql` 一次；
- 退出码：`EXIT=3`；
- stdout：`BEGIN`；
- stderr：`ERROR: relation "public.product" does not exist`；
- 错误位置：0014 §0 的 DO 块，第 5 行 `conrelid = 'public.product'::regclass`；
- 事务结果：已回滚，执行后 `public` schema 仍为空；
- 未执行 Down、未自动重试、未补跑 0001–0013；
- T1–T12 与回归测试均为 NOT RUN；
- **该失败属于 24 号任务，不得归属到 21 号任务。**

### 3.3 建议替代标题

26I 原报告第四节标题应按以下准确表述理解：

> **21 号环境不可用与 24 号 Migration 失败经验**

本勘误不直接覆盖 26I 原文；后续引用 26I 第四节时，应以本节标题和归属说明为准。

### 3.4 结论

勘误 1 已完成。

---

## 四、勘误 2：0014a 与 0014 前置依赖的关系

### 4.1 必须区分的对象

#### 0014a

- `infrastructure/db/0014a_cart_guard_fix.sql`；
- 是独立的 Cart Guard Fix Migration；
- 账本 step_order 为 15；
- 负责安全添加 `product_id_store_tenant_uq` 等 Cart Guard 修复；
- 使用 `to_regclass()` 与 catalog 变量，避免冻结 0014 中 `'public.product'::regclass` 的解析期缺陷；
- 前提仍是 tenant/store/product/quote/`gcos_tenant_id()`/`gcos_app` 等基础对象已经存在。

#### 0014

- `infrastructure/db/0014_cart.sql`；
- 账本 step_order 为 16；
- 创建 cart/cart_item、RLS、策略、索引、复合 FK、BIGINT/quantity/version CHECK；
- 依赖 0001–0013 创建的基础对象；
- 其中 `public.product` 由 0004 相关迁移提供；
- 不能脱离 0001–0013 在空白库单独执行。

### 4.2 准确表述

应采用以下准确表述：

> **0014a 负责 Cart Guard 修复；0014 的基础对象依赖由前序 Migration 提供。完整执行 0001–0013 是执行 0014 的必要前提。0014a 不替代前序 Migration，也不能单独解决空白数据库缺少 `public.product` 的问题。**

### 4.3 顺序约束

- 0014a 与 0014 的先后顺序必须继续遵循账本 step_order；
- 0014a = step 15；
- 0014 = step 16；
- 不得按文件名自行排序；
- 不得因引入 0014a 而跳过 0001–0013；
- 不得声称 0014a 已修复空白数据库缺少 `public.product` 的根本问题；
- 0014a 的价值在于：在前序对象齐备的前提下，修复 Cart Guard 的 regclass 解析脆弱性。

### 4.4 结论

勘误 2 已完成。

---

## 五、26I SHA 清单逐项复核

### 5.1 复核对象

直接读取：

- `docs/recovery/post-zip-history/26I_POSTGRES_STAGED_EXECUTION_READINESS_PLAN.md`
- `GCOS_BACKUP_SYSTEM/26I_READINESS_SHA256.csv`

不因 26I 原报告声称“SHA 已复核”而直接认定通过。本轮重新解析 CSV、重新计算每个可访问文件 SHA-256。

### 5.2 CSV 解析结果

| 检查项 | 结果 |
|---|---:|
| CSV 文件存在 | PASS |
| CSV 可正常解析 | PASS |
| CSV 表头 | `path,role,status,size_bytes,lines,sha256,expected_sha256,check,note` |
| CSV 记录数 | 45 |
| 可计算 SHA/SIZE 的记录数 | 44 |
| 自引用留空记录数 | 1 |

### 5.3 逐项异常清单

| 异常类型 | 结果 |
|---|---|
| 缺失文件 | 无 |
| SHA-256 不匹配 | 无 |
| size_bytes 不匹配 | 无 |
| lines 不匹配 | 无 |
| 路径错误 | 无 |
| 重复记录 | 无 |
| 无法访问文件 | 无 |
| NOT VERIFIED 项 | 无 |

### 5.4 计划文件自引用检查

| 检查项 | 结果 |
|---|---|
| 计划文件在 CSV 中的记录数 | 1 |
| CSV 中计划文件 SHA | `1b253409f12b1ce4c6419a199cfaca571b0b3db331bfd991046a385790c1d491` |
| 本轮重算计划文件 SHA | `1b253409f12b1ce4c6419a199cfaca571b0b3db331bfd991046a385790c1d491` |
| 结论 | SAME |

### 5.5 CSV 自引用规则

| 检查项 | 结果 |
|---|---|
| CSV 自引用记录数 | 1 |
| 自引用 SHA 字段 | 空 |
| 自引用 check 字段 | `SELF_REF_OMITTED` |
| 结论 | 符合既有自引用规则，未计为缺失或不一致 |

### 5.6 复核结论

26I SHA 清单逐项复核通过。未发现缺失文件、SHA 不匹配、路径错误、重复记录、行数/大小不符或 NOT VERIFIED 项。

---

## 六、本轮新增文件 SHA-256

本轮新增：

1. `docs/recovery/post-zip-history/26I-A1_ERRATA_AND_EVIDENCE_VERIFICATION.md`
2. `GCOS_BACKUP_SYSTEM/26I-A1_SHA256.csv`

SHA 清单规则：

- `26I-A1_SHA256.csv` 记录本勘误报告 SHA-256、大小与行数；
- CSV 自引用行按既有规则留空，避免循环引用；
- 本勘误报告正文不循环写入自身 SHA，以 SHA 清单为准；
- 本轮新增文件 SHA 以 `26I-A1_SHA256.csv` 与最终交付摘要为准。

---

## 七、其他影响 G1/A 授权判断的问题

未发现新的、会影响 G1/A 授权判断的文件级或证据级阻断问题。

仍需保留的边界：

- 26I-A1 不包含 PostgreSQL 环境只读检查授权 A；
- 本轮未检查当前容器、卷、数据库、schema、账本或迁移状态；
- 24 号失败后的测试库当前状态不能由历史报告推导，必须在 G1/A 中重新只读确认；
- 26I 的执行顺序、账本门禁、G12 门禁和凭证门禁仍须创始人逐项授权；
- 本勘误只修正表述归属和依赖关系，不改变 26I 的 G0–G8 阶段结构或 A–J 授权提案。

---

## 八、最终状态

**PASS — ERRATA AND SHA VERIFICATION COMPLETE**

该状态表示：

1. 两处勘误均已完成；
2. 26I 原报告保持不变；
3. 26I SHA 清单逐项复核通过；
4. 未发现缺失文件、SHA 不匹配、路径错误、重复记录或 NOT VERIFIED 项；
5. 本轮未发现其他影响 G1/A 授权判断的文件级阻断问题。

该状态不表示：

- PostgreSQL 环境只读检查授权 A 已批准或已执行；
- 任何 Migration、G12、T1–T12 已执行；
- 当前数据库运行态已验证；
- 任何源码、密码、容器、数据卷或备份已被修改。

---

## 九、最终停止条件

本任务完成后立即停止。

- 不连接数据库；
- 不执行 SQL、Migration、G12、T1–T12；
- 不修改应用源码；
- 不修改密码、环境变量或连接配置；
- 不操作容器、数据卷或备份；
- 不把本勘误解释为授权 A 或任何数据库执行授权。

最终边界：

**DOCUMENTATION ONLY — AWAITING FOUNDER REVIEW**
