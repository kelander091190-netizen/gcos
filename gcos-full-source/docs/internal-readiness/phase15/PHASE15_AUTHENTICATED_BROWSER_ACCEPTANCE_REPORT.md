# Phase 15 登录后真实操作验收报告

任务编号：`GCOS-PHASE15-PRODUCT-COMPLETENESS-AND-USER-ACCEPTANCE-001`  
工作包：`P0-A`  
结论：`PASS_ISOLATED_FICTIONAL`

## 1. 范围与方法

- 使用隔离 PG16 数据库 `gcos_phase8_e2e_pg16_rt_001` 与隔离 Redis `gcos-rt-redis`。
- 账号全部为虚构测试账号，域名为 `@example.test` / `@example.invalid`；密码仅保存在本地 `.local.json`，未写入报告、日志或证据索引。
- 浏览器为真实 Microsoft Edge headless，通过 CDP 驱动；不是静态页面断言或纯 mock。
- 每个场景前重启隔离 API，并只清理隔离 Redis 中的 `rl:*` 限流桶，避免 5/15min 登录限流干扰。

## 2. 角色映射

| 场景 | 实际枚举 | 说明 |
| --- | --- | --- |
| owner | `MERCHANT_OWNER` | 商户所有者，可进入商品页 |
| staff | `MERCHANT_STAFF` | 映射任务书中的商户 VIEWER/SUPPORT 类只读能力 |
| finance | `MERCHANT_FINANCE` | 映射结算/财务只读能力 |
| platform | `PLATFORM_ADMIN` | 平台管理员 |
| platform_viewer | `PLATFORM_VIEWER` | 平台只读角色 |

未新增角色、未扩大权限，未把任务书文字映射为新的 DB 枚举。

## 3. 验收结果

| 场景 | 检查数 | 结果 | 关键路径 |
| --- | --- | --- | --- |
| owner | 4 | PASS | `/dashboard`、`/dashboard/products`、退出登录 |
| staff | 3 | PASS | `/dashboard`、只读仪表盘、退出登录 |
| finance | 3 | PASS | `/dashboard/settlement`、退出登录 |
| platform | 3 | PASS | `/platform`、平台首页、退出登录 |
| platform_viewer | 3 | PASS | `/platform`、平台首页、退出登录 |

汇总：5 场景 PASS，16 项检查 PASS，0 失败，0 console error，最终复跑清理 15 个限流桶。

## 4. 发现并修复的真实缺陷

平台登录后被错误重定向到商户 `/login`：

- 根因：`apps/web/src/middleware.ts` 只识别 `/platform/...`，未识别无尾斜杠的 `/platform`。
- 修复：`const isPlatform = pathname === '/platform' || pathname.startsWith('/platform/')`，并同步更新 matcher。
- 回归测试：`apps/web/src/middleware.test.ts` 覆盖未登录与已登录两种 `/platform` 情况。
- 修复后平台 ADMIN 与 VIEWER 均成功进入 `/platform` 并完成登出。

## 5. 最终构建后复跑

在 Phase 15 最终 monorepo build 与 Web 服务重启后重新执行验收：

```text
owner: PASS checks=4
staff: PASS checks=3
finance: PASS checks=3
platform: PASS checks=3
platform_viewer: PASS checks=3
{"status": "PASS", "failed": [], "console_errors": 0}
```

## 6. 边界与未声明事项

- 本结果只证明隔离环境下虚构账号的真实浏览器登录与页面可达性。
- 不代表真实 KYC/KYB、生产身份资料、生产 MFA enforce 或商业发布就绪。
- 不输出密码、token、Cookie 或连接串。

证据：`runtime/P15_AUTH_BROWSER.evidence.json`、`runtime/P15_RUN_AUTH_E2E.py`、`runtime/P15_AUTH_BROWSER.mjs`。
