# GCOS MVP-04.2A-B2-B1 · 日期结束边界精度专项核验报告

## 一、结论

**确认存在遗漏风险，已实施最小前端修复。**

- 原实现结束边界为 `23:59:59.999`（毫秒），而 `customer_order.created_at TIMESTAMPTZ DEFAULT now()` 在 PostgreSQL 中为**微秒精度**。
- 后端谓词为 `created_at <= $to::timestamptz`（闭区间），因此 `.999500` / `.999999` 的订单会被静默漏掉。
- 修复后结束边界改为当日最后一微秒 `23:59:59.999999`，**后端 SQL、DTO、契约、迁移、冻结基线均未改动**。

## 二、缺陷确认（真实 PostgreSQL 16.6 探针）

以 `2026-11-23` 为结束日期，在真实 `gcos_test` 库临时表中插入 5 个 `timestamptz` 时间点，比较结果：

| 时间点 | 原边界 `.999Z` + `<=` | 修复后 `.999999Z` + `<=` | 反例：次日 `00:00Z` + `<=` |
|---|---|---|---|
| 当日 `00:00:00.000000` | 纳入 ✅ | 纳入 ✅ | 纳入 ✅ |
| 当日 `23:59:59.999000` | 纳入 ✅ | 纳入 ✅ | 纳入 ✅ |
| 当日 `23:59:59.999500` | **遗漏 ❌** | 纳入 ✅ | 纳入 ✅ |
| 当日 `23:59:59.999999` | **遗漏 ❌** | 纳入 ✅ | 纳入 ✅ |
| 次日 `00:00:00.000000` | 排除 ✅ | 排除 ✅ | **错误纳入 ❌** |

第三条反例印证了任务书中的警告：不能把结束时间改成次日零点后继续用 `<=`。`.999999` 是 `timestamptz` 在次日零点之前可表示的最后一个瞬间，语义明确且无需改后端。

## 三、最小修复

### 修改文件 1：`apps/web/src/lib/order-filters.ts`

```diff
+/** Last representable microsecond of a civil day, as a fractional-second token. */
+const END_OF_DAY_FRACTION = '.999999';
+
 function localBoundary(date: string, endOfDay: boolean): string | null {
   if (!DATE_RE.test(date)) return null;
-  const d = new Date(`${date}${endOfDay ? 'T23:59:59.999' : 'T00:00:00.000'}`);
+  const d = new Date(`${date}${endOfDay ? 'T23:59:59.000' : 'T00:00:00.000'}`);
   if (Number.isNaN(d.getTime())) return null;
-  return d.toISOString();
+  const iso = d.toISOString();
+  if (!endOfDay) return iso;
+  return iso.replace(/\.\d{3}Z$/, `${END_OF_DAY_FRACTION}Z`);
 }
```

说明：

- `new Date('YYYY-MM-DDT23:59:59.000')`（无 `Z`）按浏览器本地时区解析，`getTime()` 已是正确 UTC 时刻；`toISOString()` 已含该时区偏移。因此只需把被 JS `Date` 截断的毫秒分数替换为 6 位微秒，不需要也不应另加 `getTimezoneOffset()`。
- 只改结束边界；`from` 仍为本地 `00:00:00.000`。
- 后端 `apps/api/src/order/order.service.ts` 的 `>=` / `<=` 原样保留；`@Query('from'|'to')` 无 DTO 校验，6 位小数字符串可直达 `$n::timestamptz`。
- `URLSearchParams` 原样透传 `.`/`Z`，刷新时 URL 只保存民事日期 `fromDate`/`toDate` 并重新计算，无一致性风险。
- 未新增依赖、未改其他页面、未改冻结契约与迁移。

### 修改文件 2：`apps/web/src/lib/order-filters.test.ts`

- 4 处既有断言由 `.999Z` 更新为 `.999999Z`。
- 新增「日期结束边界微秒精度专项核验」：3 时区 × 5 时间点矩阵 + 2 条回归证据（旧边界确实漏数据、反例确实误含次日零点）。
- 为避免 JS `Date` 的毫秒截断掩盖差异，测试用**整数微秒**模拟 `timestamptz` 比较，并手工保留本地时间的 6 位微秒后再换算 UTC。

## 四、专项测试结果

### 4.1 自动化测试

`pnpm --filter @gcos/web test`：**2 文件 / 20 项全部通过**（其中 `order-filters.test.ts` 19 项）。

### 4.2 真实 PostgreSQL 三时区核验

调用**真实的 `parseDateRange()` 编译产物**生成 `from/to`，在同一事务临时表上执行与 `listMerchantOrders` 完全相同的谓词：

```
WHERE ts >= $1::timestamptz AND ts <= $2::timestamptz
```

| 时区 | from | to | 5 个时间点结果 |
|---|---|---|---|
| UTC | `2026-11-23T00:00:00.000Z` | `2026-11-23T23:59:59.999999Z` | ALL PASS |
| UTC+8 (Asia/Shanghai) | `2026-11-22T16:00:00.000Z` | `2026-11-23T15:59:59.999999Z` | ALL PASS |
| UTC-8 (America/Los_Angeles) | `2026-11-23T08:00:00.000Z` | `2026-11-24T07:59:59.999999Z` | ALL PASS |

每个时区内：当日 4 个时间点全部纳入，次日零点排除。本地次日零点恰好比 `to` 晚 1 微秒。

原始输出保存在 `screenshots/b2b1/08-date-precision-evidence.txt`。

## 五、工程门禁（修复后重跑）

| 门禁 | 结果 |
|---|---|
| `pnpm typecheck` | PASS |
| `pnpm lint` | PASS |
| `pnpm build` | PASS |
| `pnpm verify:baseline` | PASS，**21 个冻结文件未变化** |
| `RUN_DB_TESTS=1 pnpm -r --if-present test --passWithNoTests` | **EXIT 0**；shared 5 / contracts 40 / web 20 / worker 1 / api 34 通过 |

说明：`platform.service` / `order.service` / `files` / `clamav-timeout` 共 75 项按门禁跳过——这些套件要求 DB+S3+SCAN 三闸门全开，而本沙箱仍无法获取 MinIO 镜像（与上一轮 B2-B1 验收时的环境限制与跳过范围一致，非本轮回归）。

## 六、真实浏览器复验（修复后）

重启 Next 生产服务加载新构建后，使用真实 Chromium 重跑完整订单页验收：

- 默认 4 条本租户订单；不含其他租户订单。
- 起止同日筛选命中 4 条；日期+已支付命中 2 条；再叠加订单号命中 1 条。
- 起晚于止不发起查询并提示错误；清除日期后恢复（保留状态筛选）。
- CSV 下载并读取内容：字段、金额 `188.00`、币种 `TWD`、中文/逗号/双引号/换行转义、租户隔离均正确。
- 暗色主题生效；刷新后控件与查询条件一致。
- 商户 B 仅见自身订单。
- **BROWSER_ALL_OK=YES**

截图已重新生成于 `screenshots/b2b1/`（01 默认、02 日期筛选、03 日期+状态、04 CSV 证据/截图、05 暗色、06 刷新、07 租户 B、browser-evidence.log）。

## 七、Git 与最终状态

- **HEAD**：`a9a9a5da6d488a4d508d9b7766bd1237b695d313`（未变）
- **六个历史 Tag**：全部存在且指向未变；`v0.5.1-mvp042a-b1-merchant-ui` 仍指向 HEAD。
- **未提交、未创建 Tag、未 Push、未改历史、未清理前序 untracked 文件。**
- 本轮源码改动仅限：
  - `apps/web/src/lib/order-filters.ts`（已跟踪？否——该文件自上轮起为 untracked；本轮内容被修改）
  - `apps/web/src/lib/order-filters.test.ts`（untracked；本轮内容被修改）
  - 新增本报告 `docs/GCOS_MVP042A_B2_B1_DATE_PRECISION_REPORT.md`
- 因两个精度文件自上轮起即为 untracked，`git diff` 不显示其内容；上述第三节给出了与修复前版本的真实逐行 diff。工作区其余已跟踪修改（`orders/page.tsx`、`globals.css`、`export-csv.ts`）均为上一轮 B2-B1 交付内容，本轮未触碰。

完成后停止，等待创始人验收。
