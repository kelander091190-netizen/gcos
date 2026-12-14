# 02 双后台页面清单与 API 映射

## 1. 页面清单

```text
apps/web/src/app 总计 79 个 page.tsx
商户后台 /dashboard/**   27 页
平台后台 /platform/**    25 页
```

明细：`page_inventory.csv`（界面 / 路由 / 行数 / 引用的 API 客户端 / 组件 / button 数 / form 数 / 输入控件数）。
页面内**无直接 `fetch()`**，全部经 `apps/web/src/lib/*-api.ts` 客户端调用同源 `/api/v1` 代理。

## 2. 前端端点 ↔ 后端路由（结构性映射）

```text
前端客户端端点   203 条（apps/web/src/lib/*api*.ts）
后端路由         289 条（apps/api/src/**/*.controller.ts，按类切分，支持单文件多 Controller）
精确匹配 EXACT   169
方法不一致        32
未匹配             2
```

- **未匹配 2 条**：`/merchant/reports/overview${queryString(query)}`、`/platform/reports/overview${queryString(query)}`。后端 `reporting.controller.ts` 确实存在 `@Get('overview')`（`@Controller('merchant/reports')` / `@Controller('platform')`），未匹配是模板字符串拼接导致抽取不完整，**非真实缺失**。
- **方法不一致 32 条**：抽查 `identity-api.createPerson`（后端 `POST`）、`ops-api.replyTicket`（后端 `POST`）、`platform-api.stores`（后端 `GET`）后确认，前端实际方法与后端一致，差异来自静态方法推断（客户端把 method 作为参数传入）。**未发现真实的前后端方法冲突**，但该结论基于抽查而非全量人工复核。

明细：`api_mapping_raw.csv`（前端客户端/函数/方法/路径 ↔ 后端控制器/类/处理方法/类级 Guard/`@RequirePlatform` 权限）、`backend_routes.csv`（后端全量路由表）。

## 3. 状态判定原则（本轮严格执行）

任务书要求不得凭“API 文件存在”判定业务完成。本轮**没有任何一条链路取得运行态证据**（浏览器验收未跑、仓储级测试未写），因此：

- 结构性匹配且后端存在 → 只能记 `UNVERIFIED`（不得记 MATCHED）。
- 依赖 0043/0044 表的链路 → `BLOCKED`（验证库中 9 张表缺失）。
- 仅前端存在 → `FRONTEND_ONLY`；本轮**未发现**纯前端伪造接口（203 条端点全部能在后端找到对应路由）。
- 仅后端存在 → `BACKEND_ONLY`：后端 289 条路由中约 86 条无前端调用方（多为内部/历史路由），未逐一分类。

## 4. 已知 BLOCKED 链路（验证库实测）

| 前端页面 | 依赖 | 状态 |
|---|---|---|
| `/platform/incidents` | `ops_incident` / `ops_incident_event`（0044） | BLOCKED |
| `/dashboard/settings/subscription` | `merchant_subscription*` / `usage_event`（0044） | BLOCKED |
| `/dashboard/fulfillment*`、`/dashboard/orders` 部分能力 | `service_order` / `service_profile` / `merchant_entity_binding`（0043） | BLOCKED |
| 文件上传/下载/重扫 | MinIO + ClamAV（本机无镜像） | BLOCKED（环境） |
| 团队邀请投递 | 无真实邮件通道 | MOCK（`INTERNAL_SIMULATION`） |

## 5. 未完成

- 未对 52 个页面逐页做人工链路复核（自动抽取 + 抽查）。
- 未产生任何运行态 HTTP 证据（本轮未启动 API/Web）。
