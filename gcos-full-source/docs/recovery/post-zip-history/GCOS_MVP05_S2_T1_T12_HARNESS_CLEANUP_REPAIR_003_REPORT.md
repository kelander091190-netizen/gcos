# GCOS MVP-05 S2 — Harness Cleanup Repair 003 静态修复与验证报告

- 任务编号：`GCOS-MVP05-S2-T1-T12-HARNESS-CLEANUP-REPAIR-003`
- 授权状态：创始人已正式批准，任务书授权范围为**静态修复与静态验证**
- 执行日期：2026-11-29
- 工作区根目录：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`
- 最终状态：**PASS — 静态修复与静态验收通过**

> 本报告的 PASS 仅表示 003 授权的静态修复、纯静态测试与差异/SHA 证据完成。  
> **不代表 T1–T12 集成测试通过，不代表数据库被连接或修改，不代表授权范围扩大。**

---

## 1. 执行边界与合规声明

本轮严格限定为源码静态修复与本地静态验证。执行过程中：

| 禁止事项 | 本轮状态 |
|---|---|
| 连接 PostgreSQL / Docker 数据库 | 未执行 |
| 执行 SQL、psql、Migration | 未执行 |
| 执行 CART-T1 或 T1–T12 集成测试 | 未执行 |
| 修改数据库数据、结构、Trigger、Policy、RLS、权限 | 未执行 |
| 修改真实支付 Provider 配置 | 未执行 |
| 清理其他历史残留 | 未执行 |
| 恢复历史快照或替换冻结账本 | 未执行 |
| 输出明文密码到 stdout / stderr / 报告 / 命令行 | 未执行 |

所有本地测试均在 `RUN_DB_TESTS=0` 下运行，数据库集成测试套件保持 `describe.skip`。新增 Harness 测试使用 fake `Pool`，不创建真实连接。

---

## 2. 修改前基线与原件保全

修改前副本目录：

`docs/recovery/post-zip-history/GCOS_MVP05_S2_T1_T12_HARNESS_CLEANUP_REPAIR_003_BEFORE/`

`BEFORE_SHA256.csv` 中四份原件 SHA 在修复后再次校验均一致：

| 文件 | 修改前 SHA-256 |
|---|---|
| `apps/api/src/cart/cart.postgres.integration.harness.ts` | `083873ff800745f44aa349b35d7590b6292607ef5cd1aa1fe0340e1360fcada0` |
| `apps/api/src/cart/cart.postgres.integration.test.ts` | `ded1ac760d399b3f6748c28a3dead01db159fb09bf21a56f24c4a27fcf54945d` |
| `apps/api/src/db/test-db.config.ts` | `b7951a319facbad52d8ea472ab2927f3aeff3b388ef77be373f2886c49bde42c` |
| `apps/api/src/db/test-db.config.test.ts` | `02bc72e6064900cba30d5667b11f559e92bd34393d28e3825744efa0854f91ac` |

工作区无 `.git` 元数据，因此本轮按既有惯例生成 Git 风格 unified diff，而非依赖 `git diff`。

---

## 3. 根因复核

### 3.1 `public_store_index` 残留根因

冻结定义 `infrastructure/db/0006_orders_delivery.sql` 中：

```sql
CREATE TRIGGER trg_store_public_index
  AFTER INSERT OR UPDATE ON store
  FOR EACH ROW EXECUTE FUNCTION gcos_sync_public_store_index();
```

该触发器：

1. 只覆盖 `AFTER INSERT OR UPDATE`，**不覆盖 DELETE**；
2. cleanup 使用 `SET LOCAL session_replication_role = 'replica'`，会抑制触发器；
3. 删除 `store` 后，索引表行不会自动消失。

因此必须在 cleanup 事务内显式、精确删除本轮 Fixture 对应的 `public_store_index` 行。

### 3.2 CRLF 凭证根因

第二轮 T1–T12 执行中，隔离环境凭证文件为 CRLF。作者直接 `source` 该文件，使 `APP_DB_PASSWORD` 带尾随 `\r`，导致 `gcos_app` 认证失败 SQLSTATE `28P01`。这是命令层错误，不是数据库角色密码错误，也不是源码错误。003 要求以静态 loader 仅规范化换行，不 trim 值内部或两端字符。

---

## 4. 已实施的源码修复

### 4.1 `cart.postgres.integration.harness.ts`

1. 新增权威三元组生成器：

   ```ts
   export function fixtureStoreIndexTargets(ids: FixtureIds): readonly PublicStoreIndexTarget[]
   ```

   - 从已通过 ULID 校验的 `ids.runId` 派生固定后缀；
   - 返回本轮三个精确 `(slug, tenant_id, store_id)`；
   - `seedFixtures()` 也改用该函数生成 slug，避免播种与清理口径漂移；
   - 不使用 `LIKE`、前缀、租户范围或全表匹配。

2. `cleanupFixtures()` 在删除 `store` **之前**新增：

   ```sql
   DELETE FROM public_store_index
   WHERE (slug=$1 AND tenant_id=$2 AND store_id=$3)
      OR (slug=$4 AND tenant_id=$5 AND store_id=$6)
      OR (slug=$7 AND tenant_id=$8 AND store_id=$9)
   ```

   - 与 `BEGIN` / `COMMIT` 同一事务；
   - 位于 `DELETE FROM store` 之前；
   - 重复执行只匹配同样三个精确三元组，第二次为 0 行，不会误删其他轮次数据。

3. `detectFixtureResidual()` 新增计数：

   ```ts
   public_store_index_by_this_run
   ```

   使用 `$8..$16` 的同样精确三元组，不使用宽范围条件。

### 4.2 `cart.postgres.integration.test.ts`

1. 当 `TEST_DB_ENV_FILE` 存在时，调用 `loadTestDbEnvFile(envFile)`，再 `createHarnessPools()`；未设置时仍可使用既有 `process.env`，保持 fail-closed 不变。
2. `afterEach()` 在 cleanup 后再次执行 `detectFixtureResidual()`，并以 `expect(nonzero).toEqual([])` 使任何预期外残留明确失败。
3. 文件头注释明确说明 003 的 CRLF/LF 与 `public_store_index` 语义。

### 4.3 `test-db.config.ts`

新增纯静态 env loader：

- `parseTestDbEnvFile(contents)`
- `loadTestDbEnvFile(filePath, env = process.env)`
- 错误码 `TEST_DB_ENV_FILE_UNREADABLE`

约束落实：

| 约束 | 实现 |
|---|---|
| 仅规范化 CRLF / CR | `.replace(/\r\n?/g, '\n')` |
| 不 trim 密码 | 值由 `line.slice(separator + 1)` 原样取得；`parseTestDbEnvFile()` 内无 `value.trim()` |
| 不输出秘密 | loader 内无 `console.*`；错误消息不含路径或文件内容 |
| 不扩大回退 | 只写 `TEST_DATABASE_URL` 与 `APP_DB_PASSWORD`；不读取 `POSTGRES_*` |
| 兼容历史 `db.env` | `APP_PASSWORD` 作为 `APP_DB_PASSWORD` 别名；canonical key 优先 |
| 文件不可读 | Fail-closed，抛 `TestDbConfigError`，不打印原因细节 |

### 4.4 新增纯静态单元测试文件

`apps/api/src/cart/cart.postgres.integration.harness.test.ts`

覆盖：

- `fixtureStoreIndexTargets()` 三个精确三元组；
- cleanup 精确 SQL、绑定值、事务内顺序、重复清理安全；
- cleanup 位于 store 删除之前；
- 无 `TRUNCATE` / `LIKE` / `ANY(` 宽匹配；
- `detectFixtureResidual()` 包含 `public_store_index_by_this_run` 与 `$8..$16` 精确绑定。

### 4.5 `test-db.config.test.ts`

新增 CRLF/LF 测试：

- LF 与 CRLF 文件解析结果完全一致；
- 密码中前导、尾随、内部空格及 `#` 均原样保留；
- `APP_PASSWORD` 别名与 canonical `APP_DB_PASSWORD` 优先级；
- 不可读文件错误码与 secret-free 错误消息。

---

## 5. 修改后 SHA-256

| 文件 | SHA-256 | 字节 |
|---|---|---:|
| `apps/api/src/cart/cart.postgres.integration.harness.ts` | `6d191d3f30f2813920a33d2d4cdee1b18aded31c63d96c19a83c11d0f714fb71` | 21461 |
| `apps/api/src/cart/cart.postgres.integration.test.ts` | `242f56d8db21af855fd7205714eb2df19fcb5c07dfe51b4f6424289cb0328877` | 16288 |
| `apps/api/src/db/test-db.config.ts` | `49128b3db2674c3a2afcf7e5e26f94603c82c0ab562e3e74d934a29aaac50fcd` | 10685 |
| `apps/api/src/db/test-db.config.test.ts` | `903e4c9efbc4ef4a38d99b5bada0c4b2e47f5f8b1d662bee26a0deff70498d01` | 14937 |
| `apps/api/src/cart/cart.postgres.integration.harness.test.ts`（新增） | `fb9e24425b44444b36bb1c92b76eca8a5fd430bf0ef5ce5a2e20633536bbc875` | 5471 |

完整交付清单（含本报告、源码、修改前基线 CSV 与全部证据文件）见：

`docs/recovery/post-zip-history/GCOS_MVP05_S2_T1_T12_HARNESS_CLEANUP_REPAIR_003_SHA256.csv`

---

## 6. 静态验证结果

证据目录：

`docs/recovery/post-zip-history/GCOS_MVP05_S2_T1_T12_HARNESS_CLEANUP_REPAIR_003_EVIDENCE/`

| 验证项 | 命令 / 方法 | 结果 | 证据 |
|---|---|---|---|
| TypeScript 类型检查 | `pnpm --filter @gcos/api typecheck` | PASS，exit 0 | `TYPECHECK.*` |
| 定向静态单测 | `vitest run src/db/test-db.config.test.ts src/cart/cart.postgres.integration.harness.test.ts` | PASS，35/35 | `UNIT_TESTS.*` |
| API 全量单测 | `vitest run --reporter=dot`，`RUN_DB_TESTS=0` | PASS，172 passed / 155 skipped | `API_FULL_TESTS.*` |
| 静态语义检查 | `RUN_STATIC_ACCEPTANCE.py` | PASS，26/26 | `STATIC_ACCEPTANCE.*` |
| 差异审查 | 修改前副本 vs 当前源码，Git 风格 unified diff | 完成，562 行 | `GIT_STYLE_DIFF.diff` |
| 修改后 SHA | Python `hashlib.sha256` | 完成 | `AFTER_SHA256.csv` |

### 作者错误与假阴性留痕

本轮出现并保留两次作者/检查脚本错误证据，均在修正后重跑通过：

1. `UNIT_TESTS_ATTEMPT1.*`  
   测试断言直接比较 `URL.password` 与含空格/`#` 的原值，Node URL 返回 percent-encoded 形式；修正为先 `decodeURIComponent()`。源码无缺陷。
2. `STATIC_ACCEPTANCE_ATTEMPT1.*`  
   三条静态检查因匹配范围过宽产生假阴性：邻域误纳后续 cleanup 的 `ANY(`、beforeEach 的 residual 调用先于 afterEach、`isNonEmptyString()` 中合法的 `value.trim()` 被误判为 loader trim。修正检查范围后 26/26 PASS。源码无缺陷。

原始失败证据未被覆盖，已单独保存为 `*_ATTEMPT1.*`。

---

## 7. 差异审查结论

`GIT_STYLE_DIFF.diff` 覆盖四份修改文件和一份新增文件。逐项确认：

- `public_store_index` 清理仅使用本轮精确三元组；
- 无 `TRUNCATE`、无 `LIKE`、无租户范围宽删除；
- 清理顺序为「索引表精确删除 → store 删除」；
- `session_replication_role='replica'` 仍仅存在于 cleanup 事务；
- residual 检测输出新增 `public_store_index_by_this_run`；
- 集成测试在 cleanup 后强制 residual 为零；
- env loader 仅归一化换行，不改变凭证字符；
- 未引入 `POSTGRES_*` 回退；
- 未出现任何 `console.*` 输出秘密的路径；
- 未触及 Migration、数据库对象、权限、RLS、Trigger 或支付配置。

---

## 8. 未完成 / 不在本轮范围

以下事项**未执行**，需另行授权：

- 重新执行 CART-T1 或 T1–T12；
- 连接 PostgreSQL 验证上述清理逻辑的真实运行结果；
- 对隔离环境执行任何 SQL、Migration、权限变更或残留清理；
- 启动 Docker 容器或操作数据库数据；
- 解密、导出、打印或复制真实 `db.env` 内容。

---

## 9. 最终状态

`GCOS-MVP05-S2-T1-T12-HARNESS-CLEANUP-REPAIR-003`

**PASS — STATIC REPAIR AND STATIC VERIFICATION COMPLETE.**

交付完成，按要求立即停止并等待创始人下一阶段授权。
