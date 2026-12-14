# `gcos_app` 凭证同步 · 实施草案（S2-b 形态）

- 归属任务：`GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-SYNC-S2B-TECHNICAL-VERIFICATION-001`
- 文档性质：**草案（DRAFT）**——不是授权书、不是任务书、不可直接执行
- 依据：`GCOS_MVP05_S2_S2B_TECHNICAL_VERIFICATION_REPORT.md`、`S2B_LIBPQ_VERIFIER_DESIGN.md`、`S2B_SECRET_TRANSPORT_SPEC.md`、`S2B_SECURITY_RISK_MATRIX.md`
- **状态：`BLOCKED — S2-B NOT SAFE TO AUTHORIZE`**
- **授权状态：`PENDING — AWAITING FOUNDER APPROVAL`**

---

## 0. 进入条件（任一未满足即不得启动）

| 编号 | 条件 | 当前 |
|---|---|---|
| E-1 | 创始人批准独立实施任务书（S2-b 形态） | **未批准** |
| E-2 | 创始人就 **S2B-BLK-1** 作出决定：授权安装指定版本 libpq 绑定，或授权编译 C 助手 | **未决定** |
| E-3 | 创始人显式 **ACCEPT** S2B-BLK-2（验证器必入 SQL 文本） | **未接受** |
| E-4 | 创始人确认 S2B-BLK-3 的处置（客户端双校验列为安全关键代码） | **未确认** |
| E-5 | R-07/R-08/R-09/R-10 与 S2B-R-01..R-12 逐项决定 | **未决定** |
| E-6 | 明确 **CART-T1 / T1–T12 不在本授权内** | **未给出** |

---

## 1. 目标与不变量

**目标**：使隔离测试库 `gcos_app` 的验证器与应用侧 `APP_DB_PASSWORD` 同源于 `SRC-2 = db.env:APP_PASSWORD`。

| 不变量 | 内容 |
|---|---|
| I-1 | 唯一真源 `SRC-2` |
| I-2 | DB 验证器与 app 侧由同一值派生 |
| I-3 | 相等性只由"单源派生 + 独立认证门禁"证明，**绝不由明文比较** |
| I-4 | 明文不进 argv/stdout/stderr/临时文件/报告/证据/备份 |
| I-5 | 角色属性/权限/Owner/RLS/Policy 不变 |
| **I-6** | 写语句**逐字**为 `ALTER ROLE gcos_app WITH PASSWORD '<验证器>'`；**禁止** `ALTER USER`、禁止加引号标识符 |

---

## 2. P0 · 执行前只读前置

| 编号 | 检查 | 判据 | 失败码 |
|---|---|---|---|
| P0-1 | 容器 | 名/ID/镜像 `postgres:16.6` 与冻结一致；`Running=true` | F-01 |
| P0-2 | 连接身份 | `current_user=gcos_test_admin`、库名与库 OID 与冻结一致 | F-02 |
| P0-3 | 冻结 SHA | 0014/0014a/0015/0012/0013 与 G12-003 SQL 的 SHA 与账本一致 | F-03 |
| P0-4 | pre G12-003 | 只读事务内 **PASS** | F-03 |
| P0-5 | 515 行 Catalog | 行数与指纹一致 | F-03 |
| P0-6 | 残留 | Fixture 0、`public_store_index` 0、遗留会话 0 | F-03 |
| P0-7 | 角色属性快照 | `oid/rolcanlogin/rolsuper/rolbypassrls/rolcreatedb/rolcreaterole/rolreplication/rolinherit/rolconnlimit/rolvaliduntil` | F-03 |
| P0-8 | 逻辑备份 | `pg_dump -Fc` OK + `pg_restore -l` EXIT 0；记录 SHA | F-04 |
| P0-9 | 依赖 | libpq 绑定可导入、版本与批准一致；打印 `PQlibVersion` | **F-05（S2B-BLK-1）** |
| P0-10 | 捕获面记录 | `pg_extension` 中 `pgaudit`/`pg_stat_statements` 是否存在；`log_statement`/`log_min_error_statement`/采样 GUC 当前值（**只记录，不改全局**） | — |

> **P0-7 说明**：`password_encryption` **不再是门禁项**——S2-b 传显式算法且服务端逐字存储（`crypt.c:123-130`），GUC 不影响结果。这与 S2-a 的 P0-7 相反，是本方案的改善点。

---

## 3. P1 · 探针（零写入）

| 编号 | 探针 | 期望 | 失败码 |
|---|---|---|---|
| P1-1 | 依赖探针（P-1） | 绑定可导入、版本匹配 | F-05 |
| P1-2 | 只读连接探针（P-2） | `current_user`/库名 正确 | F-02 |
| P1-3 | 生成探针（P-3，**显式哑串**） | 生成成功 + 格式校验通过 + **零 SQL** | F-06 |
| P1-4 | 事务探针（P-4，`BEGIN…ROLLBACK`） | `SET LOCAL` 生效 + 自检通过 | F-07 |
| P1-5（可选） | 演练（P-5，完整 ALTER 后 `ROLLBACK`） | 断言全通过 | 须**单独批准**（写 WAL 但回滚） |

---

## 4. P2 · 唯一写操作

### 4.1 顺序

```
读取两行明文（fail-closed，见 TRANSPORT §1）
  → PQencryptPasswordConn(conn, pw, "gcos_app", "scram-sha-256")
  → 校验验证器（正则 + Base64 长度）
  → sql = "ALTER ROLE gcos_app WITH PASSWORD " + quote_literal(v)
  → BEGIN
  → SET LOCAL ×7 + 条件化扩展抑制
  → 事务性自检
  → P2a 守卫
  → EXECUTE sql                     ← 唯一写
  → P2c 断言
  → COMMIT
```

### 4.2 断言

| 编号 | 断言 | 失败码 |
|---|---|---|
| G-TXN | `current_setting('log_statement')='none'` | `S2B_GUARD_FAIL_NOT_IN_TRANSACTION` |
| P2a | `rolname='gcos_app' AND rolcanlogin IS TRUE AND rolsuper IS FALSE AND rolbypassrls IS FALSE AND rolcreatedb IS FALSE AND rolcreaterole IS FALSE AND rolreplication IS FALSE` | `S2B_GUARD_FAIL_P2A` |
| P2c | `oid/rolinherit/rolconnlimit/rolvaliduntil` 与 P0-7 快照 `IS NOT DISTINCT FROM` | `S2B_ASSERT_FAIL_<field>` |

> **断言的能力边界（必须写入实施报告）**：以上断言与"验证器是否正确"**无关**。验证器为空、错误或格式非法（被二次哈希）时，属性断言**全部通过**。唯一事实判定是 P4 的独立认证门禁——而那时**已 COMMIT**。

---

## 5. P3 · 结果判定

| 观察 | 判定 |
|---|---|
| 退出码 0 且仅有 `S2B_RESULT=OK` | 已 COMMIT → P4 |
| 15/16/17 | 已 ROLLBACK → 停止，记录 SQLSTATE |
| 18 | **不确定** → 只读核验后再定，**禁止重试** |
| 20 | 连接/认证失败 → 停止（28P01 **不得**单因归因） |
| 其他非 0 | 停止 |

---

## 6. P4 · 后验门禁（只读）

| 编号 | 检查 | 判据 |
|---|---|---|
| P4-1 | 角色属性 | 与 P0-7 逐字段一致 |
| P4-2 | post G12-003 | PASS |
| P4-3 | 515 行 Catalog | diff = 0 |
| P4-4 | 残留 | 全 0 |
| P4-5 | 其他角色 | 过程未对其发出任何语句；G12-003 结构+ACL 断言通过（**无法证明验证器未变**，见 §10） |
| P4-6 | 秘密扫描 | 新产物 0 新命中 |

---

## 7. P5 · 独立认证门禁（独立步骤，**不是** CART-T1 授权）

- 复用 Harness 同源凭证链：`db.env` → loader → `loadTestDbConfig()` → `new Pool({connectionString: config.appConnectionString})`。
- 仅执行：`SELECT current_user, current_database(), current_setting('transaction_read_only')`。
- PASS ⟺ 连接成功 ∧ `current_user='gcos_app'` ∧ `transaction_read_only='on'`。
- 输出：`GATE_RESULT`、退出码、SQLSTATE 五字符、脱敏布尔。**禁止**输出连接串/DSN。
- **FAIL → 立即停止，不重试，不执行 CART-T1/T1–T12。**

---

## 8. P6 · 收尾

| 步 | 内容 |
|---|---|
| P6-1 | `unset` 明文相关环境变量；`ulimit -c 0` 维持 |
| P6-2 | 关闭连接；确认无遗留会话 |
| P6-3 | 生成脱敏证据 + SHA-256 清单 |
| P6-4 | 非破坏性备份：`python gcos_backup.py backup --config config.json --no-prune` |
| P6-5 | 核验入备（逐文件 SHA） |

---

## 9. 停止条件（继承 + 叠加）

继承 `S2B_SECRET_TRANSPORT_SPEC.md` §8 的 **F-01 … F-14**，叠加：

| 编号 | 条件 | 动作 |
|---|---|---|
| F-15 | E-1~E-6 任一未满足 | 不启动 |
| F-16 | 依赖版本与批准版本不一致 | 停止（不"就地升级"） |
| F-17 | 出现任何"成功但无法解释"的现象 | 停止，按未遂登记 |

---

## 10. 授权边界（不因本草案改变）

| 边界 | 状态 |
|---|---|
| 唯一写语句 | 一条，逐字 `ALTER ROLE gcos_app WITH PASSWORD '<验证器>'` |
| `ALTER USER` | **禁止**（不作为契约等价形式） |
| 标识符加引号 | **禁止**（保持逐字一致） |
| `PASSWORD NULL` | **禁止** |
| 非 PASSWORD 属性修改 | **禁止** |
| `ALTER SYSTEM` / 全局 GUC / 重启 | **禁止** |
| `pg_dumpall --globals-only` | **禁止** |
| 改 `gcos_test_app`/`gcos_test_admin`/definer owners | **禁止** |
| `GRANT gcos_app TO gcos_test_app` | **禁止** |
| 自行实现/拼装 SCRAM | **禁止** |
| CART-T1 / T1–T12 | **须单独书面授权** |
| 「恢复旧开发口令」 | **不是**恢复机制 |

---

## 11. 已知局限（诚实声明）

1. **无法证明口令正确性**：事务内断言与口令值无关；唯一判定在提交后。
2. **无法回滚口令**：`pg_dump` 不含 `pg_authid`；COMMIT 后只能以同源值幂等重放（须新授权）。
3. **无法证明其他角色验证器未变**：只能靠"过程未触碰"+ G12-003 + Catalog diff 间接支撑。
4. **无法擦除内存**：libpq 与本方案均无 zeroization。
5. **验证器必入 SQL 文本**（结构性）。
6. **依赖外部 libpq 绑定**：其语义本环境不可核验，须实施前核验并锁版本。

---

## 12. 停止声明

本草案为技术方案文档，**不构成授权、不构成任务书、不产生任何执行许可**。

本轮未连接 PostgreSQL/Docker，未执行 SQL/`ALTER ROLE`/Migration，未生成任何真实验证器，未读取或输出任何口令，未修改源码/环境/角色，未执行 CART-T1/T1–T12。

**最终状态：`BLOCKED — S2-B NOT SAFE TO AUTHORIZE`。**
