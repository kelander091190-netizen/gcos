# 07 — PG16 并发与迁移证据

## 1. 环境

- Docker 容器：`gcos-r1-pg16`
- 数据库：`gcos_r1_pg16_test`
- 端口：`55434`
- 测试 URL：`postgresql://migadmin:migadmin_dev_only@127.0.0.1:55434/gcos_r1_pg16_test`
- 迁移初始化：应用所有 `[0-9][0-9][0-9][0-9]*.sql`，包含新增 `0072`
- 最终迁移数量：74

PG16 setup 日志：`evidence/pg16_setup.log`

## 2. 迁移问题与修复

首次 setup 失败：

```text
invalid byte sequence for encoding "UTF8": 0x00
```

原因：advisory lock key 使用 `E'\x00'`，PL/pgSQL 中产生非法 NUL 字节。

修复过程：

1. 先尝试 `chr(0)`，PostgreSQL text 仍不能包含 NUL。
2. 最终改为确定性分隔符：

```sql
hashtextextended(
  p_tenant_id || '|' || p_metric || '|' || p_billing_period,
  0
)
```

修复后 setup EXIT 0，迁移总数 74。

## 3. 并发测试

测试文件：`apps/api/src/unified/phase38-r1-1-db-quota.integration.test.ts`

使用三个独立 Pool：

- `admin`
- `instanceA`
- `instanceB`

模拟多连接、多 Pool、多实例并发。10 项断言包括：

| # | 场景 | 期望 |
|---|---|---|
| 1 | 多连接争抢最后一个配额 | 恰好一个成功 |
| 2 | 两个独立实例同时 reserve | 不能同时赢 |
| 3 | 同幂等键重放 | 不重复计量 |
| 4 | 重复 confirm | CAS 拒绝 |
| 5 | release 后再 reserve | 容量恢复；重复 release 幂等 |
| 6 | confirmed 后 release | 拒绝 |
| 7 | 事务 rollback | 不留 reservation |
| 8 | 不同租户 | 不相互争用 |
| 9 | 不同计费周期 | 不相互争用 |
| 10 | live reservation | 参与 limit 判断 |

首轮结果：`10 passed`。  
格式化后重跑结果见 `evidence/db_quota_concurrency_after_format.log`，汇总在 `09_ENGINEERING_REGRESSION.md`。

## 4. 测试污染修复

首轮曾因前一测试留下的 RESERVED 行占用后续测试额度，导致 release 返回 `NOT_FOUND`、后续 reserve 返回 false。已在 `beforeEach` 中清理：

```ts
await admin.query('DELETE FROM public.quota_reservation WHERE tenant_id IN ($1,$2)', [TENANT, TENANT_B]);
await admin.query('DELETE FROM public.usage_event WHERE tenant_id IN ($1,$2)', [TENANT, TENANT_B]);
```

同时补入 `app_user` fixture，修复 tenant owner FK 约束问题。

## 5. 全套 PG16 回归

`evidence/pg16_all.log` 中 5 个测试文件、45 项测试全部通过：

- `phase38-r1-1-real-module.integration.test.ts`：12
- `phase38-r1-1-db-quota.integration.test.ts`：10
- `phase38-r1-pg16.integration.test.ts`：2
- `subscription-renewal-pg16.integration.test.ts`：1
- `unified-persistence.test.ts`：20

格式化后全套重跑见 `evidence/pg16_all_after_format.log`。
