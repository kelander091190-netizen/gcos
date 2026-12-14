# 第 2 阶段（续）— A/B/C 三包执行报告

任务：`GCOS-SECOND-UNIFIED-REMAINING-IMPLEMENTATION-001`（连续执行，非新项目）
时间：2026-12-10（GMT+8）
本文件只记录**本轮新增**工作；阶段 2 早前成果见 `GCOS_STAGE2_PROGRESS_REPORT.md`。

---

## 一、A 包：15 项失败全量归因 —— 已完成

交付：`GCOS_FAILURE_ATTRIBUTION_15.md`

```text
TOTAL 1227  PASS 1141  FAIL 0  SKIP 86
```

15 项逐项给出类别（PRODUCT_DEFECT 4 / ENVIRONMENT 5 / TEST_CONTRACT 5 / TEST_INFRASTRUCTURE 1）、
失败堆栈首行、源码位置、影响范围与处理结论。86 项跳过按 6 组给出可复核理由。

**口径更正**（重要）：阶段 2 报的"76 项真实 PASS"是把 MFA 专用库那次运行重复计入，正确数字是 **70**。
85 项净减少 = 70 转通过 + 15 转失败。错误数字在此作废。

---

## 二、B 包：DEF-OWNER-REVOKE-GRANT —— 已修复并运行态验证

交付：`GCOS_DEF_OWNER_REVOKE_GRANT_REPORT.md` + `infrastructure/db/0045_*.sql`

### 缺陷本质

`gcos_platform_owner_revoke` 是 SECURITY DEFINER，属主 `gcos_ops_definer`。
函数体 `UPDATE platform_session SET revoked_at=now() WHERE user_id=... AND revoked_at IS NULL`
需要 WHERE 列的 **SELECT** 权限，而 `0015:203` 只授予了表级 UPDATE。
于是：**撤销任何真实的 active owner 都会 permission denied**。
传一个不存在的 user id 时，函数在更早的 `RAISE PLATFORM_OWNER_NOT_FOUND` 处退出，看起来"正常"——
这正是它长期未被发现的原因。

### 修复

```sql
GRANT SELECT (user_id, revoked_at) ON public.platform_session TO gcos_ops_definer;
```

列级最小授权，与 `0015:211-214` 对 `gcos_public_index_definer` 的既有写法一致。
迁移内置 fail-closed 自检：未生效则 `RAISE 0045 NOT_APPLIED`；意外获得 INSERT/DELETE 则 `RAISE 0045 OVER_GRANTED`。

### 证据（同一克隆库、同一命令）

```text
不打 0045：Tests 4 failed | 7 passed        （E1/G1/G3/G4 全为 permission denied for table platform_session）
打   0045：Tests 11 passed (11)
```

修复后边界：重复撤销 → `PLATFORM_OWNER_NOT_FOUND`（不幂等是设计，且不写审计）；
普通用户 → 同错误；reason 过短 → `PLATFORM_REASON_REQUIRED`；另一 owner 保持 active；失败步骤零审计。

### 横向排查

`scripts/audit_definer_table_privileges_v1.py`（只读）：95 个 definer-table 组合，命中 3 条，
其中 2 条为列级授权的误报（工具未识别列级），**真缺陷仅 1 例**，无第二处同类缺口。

### 附带修复

- `gcos_mvp05_s2_test` 存在 2 个孤儿重载（owner=`gcos_test_admin`，`0010:58,118` 明确会 DROP 掉它们，
  说明是遗留脚本直连创建）。已清理，4 参调用仍可由 5 参默认值解析。
- `G4` 审计计数改为按 `target_id` 收敛（原为全表 `LIKE 'PLATFORM_OWNER_%'`，隐含"库必须为空"的顺序依赖）。

---

## 三、C 包：DEF-BUYER-RT-FIXTURE —— 部分解除，剩余为测试基础设施缺口

### 已解除

Redis 实际映射在宿主 `127.0.0.1:16379`，测试默认 6379：

```text
docker port gcos-rt-redis → 6379/tcp -> 127.0.0.1:16379
```

`rate-limit.module.ts` 支持 `REDIS_PORT`，故只需 `REDIS_HOST=127.0.0.1 REDIS_PORT=16379`，无需改代码。

### 未解除（技术定性，非产品缺陷）

```text
TypeError: Cannot read properties of undefined (reading 'providerId')
  at new ProviderRegistry src/providers/provider-registry.ts:35:70
```

元数据探测（探针文件已删除）：

```text
ProviderRegistry params: []      ← 应为 [AirwallexAdapter, Object]
AirwallexAdapter  params: []     ← 应为 [Object]
```

`vitest.config.ts` 未启用 SWC，esbuild 不支持 `emitDecoratorMetadata`，
所有依赖类型注入的 Nest 类在本 harness 下构造参数均为 `undefined`。
生产构建走 `tsc`，元数据正常，因此这是**测试侧能力缺口（TEST_INFRASTRUCTURE）**，不是产品缺陷。

三条解开路径（均未执行，理由写明）：
引入 `unplugin-swc`+`@swc/core`（本机无该包，需联网）；为全图补显式 `@Inject(TOKEN)`（改造面过大）；
该套件改手工装配（会丧失"真实 AppModule 引导"的证据价值）。→ 保持阻塞并披露，不伪造 PASS。

### 附带加固（**不计入 C 转 PASS**）

`AirwallexAdapter` 原本缺 `@Injectable()`，生产环境靠 `design:paramtypes=[Object]` 注入 `undefined`
再命中默认参数才没崩。现补 `@Injectable()` + `@Optional() @Inject(AIRWALLEX_ADAPTER_ENV)`，行为不变、去掉了巧合。
同时把 `gcos_owner_revoke_audit_003` 加入测试库白名单（与 `PHASE7_MFA_TEST_DB_NAME` 同一加法模式）。

---

## 四、为什么其余 8 条工作流本轮不能直接开工（需要决策，不是懒惰）

我在完整 schema 库（53 表）上核查了各模块的落地底座：

```text
customer_order / order_item / order_access / quote_order_binding   存在
refund_request / ops_dispute / ops_ticket / notification_preference  不存在（任何库都没有）
merchant subscription / usage / incident / sla（0044）             存在且已接线
```

由此得出三条硬边界：

1. **B（退款/售后）、E（Dispute/Ticket）**：目标表从未存在，必须先写新迁移。
   而"退款语义"属冻结范围（禁改 0006/0013/0014/refund 语义），
   新建争议/退款子系统必须先给出与 PRD 的映射与冻结边界分析，否则就是绕开冻结改语义。
2. **A 的 `notification-preferences`**：其主体是 **buyer principal**，而现有 unified 表一律按 `tenant_id` 做 RLS。
   按租户建表在语义上是错的；按 `app.principal_id` 建表则是**引入新 RLS 约定**，属于架构决策，不该由我单方面决定。
3. **B 的数字交付/下载授权**：依赖 0043（未授权执行），表不存在 → `BLOCKED_MIGRATION_0043`。

因此本轮把"能验证到运行态的"做到底（A/B/C），把"需要新架构决策或新冻结边界分析"的如实挂起，
而不是先写一堆跑不起来的代码充数。

---

## 五、本轮判定

```text
FAIL_ATTRIBUTION          DONE (15/15，含堆栈与位置)
OWNER_REVOKE_DEFECT       FIXED + RUNTIME VERIFIED（隔离库 A/B 对照）
BUYER_RT                  PARTIAL（Redis 已解，DI harness 阻塞）
NEW_TEST_PASS             1141（1223 基线之上 +4 项回归锁定；口径更正见报告一）
SUPPRESSED_FOR_PASS       0
COMMERCIAL_RELEASE        NOT_READY
```

下一步（需要你一句话授权即可开工，不是技术未知）：

- 新建 `0046_ops_dispute_ticket`（争议/工单表 + RLS + 状态机）→ E 包落地；
- 决定 `notification_preference` 的隔离键（`tenant_id` vs `principal_id`）→ A 包落地；
- 批准 0043 执行 → B 包数字交付闭环。
