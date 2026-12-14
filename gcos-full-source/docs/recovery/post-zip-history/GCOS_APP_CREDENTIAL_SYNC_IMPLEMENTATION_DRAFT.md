# `gcos_app` 凭证同步 · 实施草案（Implementation Draft）

- 归属任务：`GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-SYNC-S2A-TECHNICAL-VERIFICATION-001`
- 文档性质：**草案（DRAFT）**——不是授权书，不是任务书，不可直接执行
- 依据：`GCOS_MVP05_S2_S2A_TECHNICAL_VERIFICATION_REPORT.md`、`S2A_COMMAND_FLOW_SPEC.md`、`S2A_SECURITY_RISK_MATRIX.md`
- **状态：`BLOCKED — S2-A NOT SAFE TO AUTHORIZE`**
- **授权状态：`PENDING — AWAITING FOUNDER APPROVAL`**

> 本草案定义"若阻塞解除后，实施任务应如何分阶段执行、在哪停、如何证明没写坏"。
> **本轮未执行任何一步。**

---

## 0. 草案的约束前提

| 编号 | 前提 | 当前状态 |
|---|---|---|
| E-1 | 创始人已批准 `GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-SYNC-001` 作为独立书面授权 | **未批准** |
| E-2 | 创始人已就 BLK-1 选择 L1-A（追认 `ALTER USER` 文本）或 L1-B（改 S2-b） | **未选择** |
| E-3 | 探针 P-1、P-2 均通过（BLK-3 解除） | **未执行** |
| E-4 | R-07/R-08/R-09/R-10 已逐项决定（ACCEPT/MITIGATE/DEFER） | **未决定** |
| E-5 | CART-T1 / T1–T12 的单独授权**尚未**给出 | **未给出**（且不因本草案自动获得） |

**E-1 ~ E-4 任一未满足 → 实施不得启动。**

---

## 1. 目标与不变量

**目标**：把隔离测试库 `gcos_app` 的验证器与应用侧 `APP_DB_PASSWORD` 同步到同一权威来源 `SRC-2 = db.env:APP_PASSWORD`。

| 不变量 | 内容 | 违反即停止 |
|---|---|---|
| I-1 | 唯一真源 `SRC-2` | 是 |
| I-2 | DB 验证器与 app 侧由**同一值**派生 | 是 |
| I-3 | 相等性由"单源派生 + 独立认证门禁"证明，**绝不由明文比较** | 是 |
| I-4 | 明文不进入 argv / stdout / stderr / 日志 / 报告 / 证据 / 备份 | 是 |
| I-5 | 角色属性、权限、Owner、RLS、Policy 保持不变 | 是 |

---

## 2. P0：执行前只读前置（**全部只读，任一 FAIL 即停**）

| 编号 | 检查 | 判据 | 失败码 |
|---|---|---|---|
| P0-1 | 容器身份 | 容器名/ID/镜像 `postgres:16.6` 与冻结记录一致；`State.Running=true` | F-01 |
| P0-2 | 连接身份 | `current_user = gcos_test_admin`、`current_database()` 与冻结一致、库 OID 一致 | F-02 |
| P0-3 | 冻结 SHA | 0014/0014a/0015/0012/0013 等冻结 Migration 与 G12-003 SQL 的 SHA 与账本一致 | F-10 |
| P0-4 | pre G12-003 | 只读事务内执行，结果 **PASS** | F-11 |
| P0-5 | 515 行 Catalog 快照 | 行数与内容指纹与冻结基线一致 | F-12 |
| P0-6 | 残留检查 | Fixture 残留 = 0、`public_store_index` 残留 = 0、遗留会话 = 0 | F-20 |
| P0-7 | **`password_encryption`** | 返回 `scram-sha-256`（**若为 `md5` → 停止**，否则将产生弱验证器，S2A-R-07） | F-12 |
| P0-8 | 逻辑备份 | `pg_dump -Fc` 成功 + `pg_restore -l` EXIT 0；记录 dump SHA | F-10 |
| P0-9 | 角色属性快照 | 记录 `oid, rolcanlogin, rolsuper, rolbypassrls, rolcreatedb, rolcreaterole, rolreplication, rolinherit, rolconnlimit, rolvaliduntil`（供 P2c 断言与 P4 比对） | F-12 |
| P0-10 | 捕获面只读排查 | 查 `pg_extension` 是否存在 `pgaudit`/`pg_stat_statements`；查 `log_statement`/`log_min_error_statement`/采样 GUC 当前值。**仅记录，不改全局** | — |

> **P0-8 的关键不对称（必须写入报告）**：`pg_dump -Fc` 覆盖 schema/数据/ACL/RLS/trigger/Owner 名，**不含 `pg_authid` 验证器**，**不能回滚口令**。`pg_dumpall --globals-only` 仍在禁止清单内。

---

## 3. P1：探针（BLK-3 解除点，零写入）

| 编号 | 探针 | 期望 | 失败码 |
|---|---|---|---|
| P1-1 | `/dev/tty` 可用性（`docker exec -i ... sh -c`，见规格 §8.1） | `TTY_UNAVAILABLE` | F-03 |
| P1-2 | 不匹配探针（两行不同占位串 + `-1 -c '\password gcos_app'`） | `Passwords didn't match.` + 退出码 1 + 无 ALTER | F-04/F-05/F-06 |
| P1-3 | 超时保护 | 任一探针 < 120s | F-07 |

**P1-2 的零写入性**：`strcmp` 不等分支在 `PQencryptPasswordConn` 之前返回（`command.c:2139-2143`），**不发出任何 ALTER**。

**P1 未通过 → 立即 `BLOCKED`，不进入 P2。**

---

## 4. P2：唯一写操作（单事务）

### 4.1 允许的语句文本（**取决于 E-2**）

| 方案 | 逐字文本 | 状态 |
|---|---|---|
| 冻结契约（REVIEW-003 §4） | `ALTER ROLE gcos_app WITH PASSWORD '<加密验证器>';` | 现行授权文本 |
| **S2-a 实发** | `ALTER USER gcos_app PASSWORD '<加密验证器>';` | **BLK-1：与上表不逐字一致** |
| S2-a + L1-A 追认后 | 上表两行同时有效（声明 `ALTER USER ≡ ALTER ROLE`） | 待创始人批准 |
| S2-b | `ALTER ROLE gcos_app WITH PASSWORD '<加密验证器>';` | 逐字合规，需脚本审查 |

> **未取得 E-2 之前，P2 不得执行。**

### 4.2 事务编排

```
psql -1  →  BEGIN（psql 自开，startup.c:363）
   ├─ SET LOCAL ×N（日志抑制）
   ├─ 事务性自检 DO 块
   ├─ P2a 角色守卫 DO 块
   ├─ \password gcos_app            ← 唯一写操作
   └─ P2c 属性不变性断言 DO 块
psql 退出 → (失败 && ON_ERROR_STOP) ? ROLLBACK : COMMIT（startup.c:434）
```

### 4.3 断言清单

| 编号 | 断言 | 失败码 | 只读 |
|---|---|---|---|
| G-TXN | `current_setting('log_statement') = 'none'`（证明 `SET LOCAL` 生效且处于事务块） | `S2A_GUARD_FAIL_NOT_IN_TRANSACTION` | 是 |
| P2a | `rolname='gcos_app' AND rolcanlogin IS TRUE AND rolsuper IS FALSE AND rolbypassrls IS FALSE AND rolcreatedb IS FALSE AND rolcreaterole IS FALSE AND rolreplication IS FALSE` | `S2A_GUARD_FAIL_P2A` | 是 |
| P2c | `oid`、`rolinherit`、`rolconnlimit`、`rolvaliduntil` 与 P0-9 快照 `IS NOT DISTINCT FROM` | `S2A_ASSERT_FAIL_<字段>` | 是 |
| （可选） | `left(rolpassword,14)='SCRAM-SHA-256$'` —— **建议不启用**（对验证器施加谓词，从严口径避免） | `S2A_ASSERT_FAIL_FMT` | 是（但触碰验证器列） |

> **断言的能力边界（必须写入实施报告）**：上述断言**全部与"口令值是否正确"无关**。口令被置空或置错，属性断言**必然通过**。唯一检测点是 P4 的独立认证门禁，而那时**已经 COMMIT**。

---

## 5. P3：提交/回滚结果判定

| 观察 | 判定 |
|---|---|
| 退出码 0 且 stderr 无错误 | 已 `COMMIT` → 进入 P4 |
| 退出码 3（`-f` 路径）/ 1（`-c` 路径） | 已 `ROLLBACK`（`startup.c:434`）→ 记录 F-17/F-15，停止 |
| 退出码 124 | 超时（`timeout` 杀掉 psql）→ 连接断开 → 事务**必然回滚**；仍按 F-07 停止并核查 |
| 退出码 2 | 连接坏 → 停止（F-02/F-16） |
| 其他非 0 | 停止（F-18） |

> **不得**在"退出码良好但输出异常"时推定成功；stdout 非空亦视为异常（可能是 `-E` 误用，F-13）。

---

## 6. P4：后验门禁（全部只读）

| 编号 | 检查 | 判据 | 失败码 |
|---|---|---|---|
| P4-1 | 角色属性快照对比 | 与 P0-9 **逐字段一致** | F-20 |
| P4-2 | post G12-003 | **PASS** | F-20 |
| P4-3 | 515 行 Catalog diff | **= 0** | F-20 |
| P4-4 | 残留 | Fixture 0、索引残留 0、遗留会话 0 | F-20 |
| P4-5 | 其他角色变化 | `gcos_test_app` / `gcos_test_admin` / 5 个 DEFINER Owner 验证器未变（比对 `rolpassword` 的**哈希**而非值？→ 不可行；改为比对 `xmin`/属性不变 + 仅记录"未对其执行任何语句"） | F-20 |
| P4-6 | 秘密扫描 | 新交付物 0 新命中 | F-21 |

> P4-5 说明：**无法**在不读取验证器的前提下证明其他角色验证器未变。故采用**过程性保证**（本流程不对任何其他角色发出语句）+ G12-003 结构与 ACL 断言 + Catalog diff。此为**已知的证据缺口**，须在实施报告显式声明为局限，不得声称"已证明"。

---

## 7. P5：独立认证门禁（独立步骤，**不是** CART-T1 授权）

### 7.1 方法

复用与 Harness **完全相同**的凭证链：
`db.env` → 003 版 loader（CRLF/LF 安全） → `loadTestDbConfig()` → `new Pool({ connectionString: config.appConnectionString })`。

### 7.2 只读约束

连接后**仅**执行：

```sql
SELECT current_user, current_database(), current_setting('transaction_read_only');
```

- 以 `gcos_app` 身份连接，事务只读强制为 `on`（由角色/默认设置保证；若为 `off` → FAIL）。
- **不执行**任何 DDL/DML/函数调用。

### 7.3 判定

| 条件 | 结果 |
|---|---|
| 连接成功 且 `current_user='gcos_app'` 且 `transaction_read_only='on'` | **GATE_PASS** |
| 连接失败，SQLSTATE `28P01` | **GATE_FAIL_AUTH** |
| 连接失败，其他 SQLSTATE | **GATE_FAIL_OTHER:<5位码>** |
| 连接成功但 `current_user` 不符 | **GATE_FAIL_IDENTITY** |
| 连接成功但 `transaction_read_only='off'` | **GATE_FAIL_READONLY** |

### 7.4 输出脱敏

只输出：`GATE_RESULT`、退出码、SQLSTATE 五字符类别、脱敏布尔。
**禁止**输出：连接串、主机、用户名之外的凭证信息、任何异常堆栈中的配置对象。

### 7.5 失败处理

**GATE_FAIL_* → 立即停止，不重试，不执行 CART-T1/T1–T12。**

**禁止**将 `28P01` 直接归因为"`gcos_app` 角色密码错误"——可能来源包括：
`db.env` 解析（CRLF/引号/空白）、`APP_DB_PASSWORD` 与实际不一致、连接串构造、`pg_hba` 规则、角色 `rolvaliduntil` 过期、门禁自身只读设置错误。须另行诊断。

---

## 8. P6：收尾

| 步骤 | 内容 |
|---|---|
| P6-1 | `unset APP_PASSWORD`（宿主） |
| P6-2 | 删除容器内 `/tmp/gcos_s2a_step.sql`、`/tmp/s2a_probe.sql` 并校验不存在 |
| P6-3 | 确认无遗留会话（`pg_stat_activity` 计数 = 0 除本机管理连接） |
| P6-4 | 生成实施报告 + SHA-256 清单 + 证据（脱敏后） |
| P6-5 | 执行**非破坏性**收尾备份：`python gcos_backup.py backup --config config.json --no-prune`（`deleted=[]`、`PRUNE_SKIPPED`） |
| P6-6 | 核验入备（逐文件 SHA 复核） |

---

## 9. 停止条件映射

实施任务须完整继承 `S2A_COMMAND_FLOW_SPEC.md` §9 的 **F-01 … F-21**，并叠加：

| 编号 | 条件 | 动作 |
|---|---|---|
| F-22 | E-1~E-4 任一未满足 | 不启动 |
| F-23 | P0-7 `password_encryption ≠ scram-sha-256` | 停止（避免 MD5 验证器） |
| F-24 | 出现任何"看起来成功但无法解释"的现象（如 psql 无输出、退出码 0 却无 COMMIT 记录） | 停止，按未遂事件登记 |

---

## 10. 授权边界（本草案**不**改变任何边界）

| 边界 | 状态 |
|---|---|
| 唯一写语句 | 一条（形态待 E-2 确定） |
| 其余语句 | 全部只读 |
| `PASSWORD NULL` | **禁止** |
| 非 PASSWORD 属性修改 | **禁止** |
| `pgaudit`/`auto_explain` 用于规避 | **禁止** |
| `pg_dumpall --globals-only` | **禁止** |
| `ALTER SYSTEM` / 全局 GUC / 重启 | **禁止** |
| 修改 `gcos_test_app`/`gcos_test_admin`/definer owners | **禁止** |
| `GRANT gcos_app TO gcos_test_app` | **禁止** |
| **CART-T1 / T1–T12** | **须单独书面授权**（S-24）；本门禁 PASS 不推导测试授权 |
| 「恢复旧开发口令」作为回滚 | **禁止**（不是恢复机制） |

---

## 11. 进入条件检查表（执行前必须逐项签字）

```
[ ] E-1 独立任务书已批准（授权编号：____________）
[ ] E-2 BLK-1 已决：L1-A 追认 / L1-B S2-b   （选择：______）
[ ] E-3 探针 P-1/P-2 通过（记录：____________）
[ ] E-4 R-07/R-08/R-09/R-10 已逐项决定
[ ] P0-1 … P0-10 全部 PASS（尤其 P0-7 password_encryption）
[ ] 已确认本流程不包含 CART-T1/T1–T12
[ ] 已确认失败不重试、不回退 S1、不单因归因
创始人签字：________________  日期：__________
```

---

## 12. 本草案的已知局限（诚实声明）

1. **无法证明口令正确性**：所有事务内断言与口令值无关；唯一检测点是提交后的认证门禁。
2. **无法回滚口令**：`pg_dump` 不含 `pg_authid`；COMMIT 后的错误只能以同源值幂等重放（须新授权）。
3. **无法证明其他角色验证器未变**：只能以"过程未触碰"+ G12-003 + Catalog diff 间接支撑。
4. **无法静态证明捕获面为空**：C2/C3/C4/C9 存在性未知。
5. **BLK-2 不可消除**：EOF fail-open 只能以守卫 + 探针 + 门禁纵深约束。

---

## 13. 停止声明

本草案为**技术方案文档**，不构成授权、不构成任务书、不产生任何执行许可。

本轮**未**连接 PostgreSQL/Docker，**未**执行 `\password`/SQL/`ALTER ROLE`/Migration，**未**读取或输出任何口令或验证器，**未**修改源码/环境/角色，**未**执行 CART-T1/T1–T12。

**最终状态：`BLOCKED — S2-A NOT SAFE TO AUTHORIZE`。**
