# 02 — 商户侧配额确认与释放

## 1. 测试文件

`apps/api/src/unified/phase38-r1-3-1-merchant-quota.integration.test.ts`，15 项真实 PG16 集成测试。

所有业务逻辑均通过普通应用角色 `gcos_app` 连接执行（非 superuser、非平台角色），数据库隔离库为 PG16 容器 `gcos-r1-3-1-pg16` 中的 `gcos_r1_3_1_pg16_test`。

测试连接：

```ts
const BASE =
  process.env.R1_3_1_PG16_BASE_URL ??
  'postgresql://migadmin@127.0.0.1:55436/gcos_r1_3_1_pg16_test';
```

## 2. 15 项用例与结果

| # | 用例 | 结果 |
|---|---|---|
| 01 | 文件上传成功通过真实 `gcos_app` 角色确认 | PASS |
| 02 | 失败文件上传释放且不产生 usage event | PASS |
| 03 | 成功媒体发布按派生 metric 确认 | PASS |
| 04 | 媒体发布终态失败释放且不产生 usage event | PASS |
| 05 | 重复确认幂等，仅一条 usage event | PASS |
| 06 | 重复释放幂等 | PASS |
| 07 | 拒绝释放已确认的 reservation | PASS |
| 08 | 拒绝确认已释放的 reservation | PASS |
| 09 | 成功但无 reservation 时 fail closed | PASS |
| 10 | 拒绝跨租户确认他人 reservation | PASS |
| 11 | 拒绝跨租户释放他人 reservation | PASS |
| 12 | 缺失租户 context 在触碰 reservation 前即拒绝 | PASS |
| 13 | 拒绝直接表 UPDATE，但函数 EXECUTE 仍可用 | PASS |
| 14 | 平台角色通过角色授权（非 GUC 自证）确认 | PASS |
| 15 | `gcos_app` 未获全局过期函数 EXECUTE | PASS |

结果：`Test Files 1 passed (1)` / `Tests 15 passed (15)`

## 3. 每用例的数据库最终状态断言

按任务书要求，每个用例不仅检查返回值，还检查：

- `quota_reservation` 最终状态（RESERVED/CONFIRMED/RELEASED/EXPIRED）；
- `usage_event` 行数与 action metric（如 `ACTION_METRIC.FILE_STORED`）；
- 发布记录/业务记录状态。

示例（失败释放）：

```ts
expect(await fail(context('FILE_STORED', businessRef, 1024 * 1024))).toBe('RELEASED');
expect(await stateOf(reservation.reservationId)).toBe('RELEASED');
expect(await usageCount(ACTION_METRIC.FILE_STORED)).toBe(0);
```

## 4. 关键排障

- 用例 09 初版断言 `/USAGE_FORBIDDEN/`，实际错误为 `Quota reservation missing for business success`；断言改为 `/Quota reservation missing/`，符合 fail-closed 语义。

## 5. 证据

- `evidence/merchant_quota_confirm_release.log`：完整 15 项运行日志。
- `evidence/merchant_quota_confirm_release_focused.log`：聚焦重跑汇总 15/15。
