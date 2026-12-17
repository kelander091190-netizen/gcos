# HTTP_E2E_REPORT — 真实进程 HTTP 验证（本轮实际执行）

- 任务书：`GCOS-NEXT-SECURITY-BOUNDARY-AND-COMMERCE-FINAL-CLOSURE-001` §8
- 执行者：team-lead（亲自执行；qa-lead 本轮两次中断未产出）
- 日期：2026-12-17（+08）
- 服务：`apps/api` 当前源码 `pnpm --filter @gcos/api build`（exit 0，约 2m）→ `node dist/main.js`
- 数据库：隔离容器 `gcos-phaseE-remediation-pg16` 内 scratch 库 `gcos_lead_0066b`，按序应用 0001..0066（含 db-lead 最终版 0066；68 UP，fail=0）
- 关键 env：`GCOS_DB_PROFILE=development`、`APP_DB_USER=gcos_app`、`POSTGRES_HOST=127.0.0.1`、`POSTGRES_PORT=55435`、`POSTGRES_DB=gcos_lead_0066b`、`REDIS_HOST=127.0.0.1`、`REDIS_PORT=16381`、`API_PORT=3103`、`RATE_LIMIT_KEY_SECRET=<临时串>`、**`PLATFORM_DATABASE_URL=postgresql://gcos_platform_app:<pw>@127.0.0.1:55435/gcos_lead_0066b`**
- 说明：本轮第一次启动失败的真正原因是缺 `RATE_LIMIT_KEY_SECRET`（`RATE_LIMIT_KEY_SECRET_REQUIRED`），不是"挂住无输出"。

## 1. 已执行的真实 HTTP 断言

| # | 请求 | 期望 | 实测 |
|---|---|---|---|
| H1 | `GET /api/v1/health/live` | 200 live | **200** `{"ok":true,"status":"live","version":"0.1.0-m1a1",...}` |
| H2 | `GET /api/v1/platform/media/overview`（无 Cookie） | 401 | **401** `PLATFORM_UNAUTHENTICATED` |
| H3 | `GET /api/v1/platform/ops/outbox`（无 Cookie） | 401 | **401** `PLATFORM_UNAUTHENTICATED` |
| H4 | `GET /api/v1/t/abcdefghij`（不存在，合法格式） | 404 | **404** `SLUG_NOT_FOUND`，message `Link not found` |
| H5 | `GET /api/v1/t/ZZZZ`（非法格式） | 404（不区分） | **404** `SLUG_NOT_FOUND`（同 message） |
| H6 | `GET /api/v1/t/abcd123456`（夹具：tenant + tracking link，`destination_path=/p/demo-product`） | 200，仅 slug/destination_path/deduplicated | **200** `{"ok":true,"data":{"slug":"abcd123456","destination_path":"/p/demo-product","deduplicated":false},"request_id":"…"}` —— 无 tenant_id / 内部 id |
| H7 | 将 link `is_active=false` 后 `GET /api/v1/t/abcd123456` | 410 | **410** `LINK_GONE`，message `Link is no longer available` |
| H8 | 恢复 `is_active=true` 后连续 70 次 `GET /api/v1/t/abcd123456` | 命中限流 | **56×200 + 14×429**（进程内滑动窗口限流生效） |
| H9 | **不设** `PLATFORM_DATABASE_URL` 启动 API | 启动失败（fail-closed） | 进程以 `PLATFORM_DATABASE_URL_REQUIRED`（Nest ExceptionHandler，`resolvePlatformPool`）退出，**不回退共享池** |
| H10 | `POST /api/v1/platform/auth/login`（隔离库 bootstrap 的 `platform-owner@example.test`） | 200 + 平台会话 Cookie | **200**，返回 `user_id`/`role: PLATFORM_OWNER`/permissions（含 `platform:...` 权限位列表） |
| H11 | `GET /api/v1/platform/auth/me`（带平台 Cookie） | 200 | **200**，返回同一平台身份与 permissions |
| H12 | `GET /api/v1/platform/media/overview`（带平台 Cookie，真平台池） | 200 | **200** `{"ok":true,"data":{"subdomain":"overview","read_only":true,"cross_tenant":true,"tenant_scoped":true,"items":[],"not_implemented":true},"request_id":"…"}` |
| H13 | `GET /api/v1/platform/ops/outbox`（带平台 Cookie） | 200 | **200** `{"ok":true,"data":[],"request_id":"…"}`（当前库无 outbox 行） |

> 注：H1–H8 在第一次启动（库 `gcos_lead_e2e`，0001..0065）时同样跑通；H9–H13 在 0066 库（`gcos_lead_0066b`）+ 平台池 fail-closed 代码重编译后执行。

## 2. 与 DB 层联合验证（D-001，详见 `MIGRATION_0066_REPORT.md` 与 `evidence/db/next_0066_db_verify.log`）
- 0066 后 `gcos_app` 伪造 GUC 读 `ops_task`/`ops_outbox_entry` = 0 行；`SET ROLE gcos_platform_app` 被拒；`gcos_ops_outbox_replay_v3` EXECUTE = false；
- `gcos_app` 插入 `actor_scope='PLATFORM'` 审计被 RLS 拒；
- `gcos_platform_app` 授权范围内可读/可调；HTTP 平台接口 200 证明应用层走平台池可在 0066 下正常工作；
- 缺 `PLATFORM_DATABASE_URL` 启动即失败证明**不会**回退共享池。

## 3. 未执行（NOT_RUN，不计 PASS）
| 项 | 状态 | 原因 |
|---|---|---|
| 商户/买家会话 403 矩阵（场景 9：普通商户 API 调同一平台操作被拒） | NOT_RUN | 未创建商户/买家会话（仅有 401 无会话证据 + DB 层角色拒绝证据） |
| 平台 Outbox/SLA 写操作（replay reason 校验、health 四计数、delivery_attempts 详情） | NOT_RUN | 库内无 DEAD_LETTER/SLA 夹具，未构造 |
| 文件下载 9 类拒绝的真实 HTTP + `file_security_event` 落库 | NOT_RUN | 未构造文件/扫描夹具与真实上传链路 |
| `DRAFT → queue → 409` / `UNKNOWN_RESULT` / reconcile 的 HTTP | NOT_RUN | 需商户会话与 channel/asset 夹具 |
| 浏览器 E2E（真实 Web 进程 + 登录 + 截图） | NOT_RUN | Web 服务未启动（仅 `next build` exit 0 已由上轮验证） |
| Commerce A–M | NOT_RUN | 依赖商户/买家会话与完整商品/订单夹具 |
| Outbox v3 真 PG16 并发 8 场景 | NOT_RUN | 脚本未产出（backend-lead 未交付） |
| Media 故障注入真 PG16 3 场景 | NOT_RUN | media-backend 未执行（缺 DB 口令；我已有口令可后续跑） |

## 4. 结论口径
- 已把"上一轮完全无法启动 API"推进到"API 真实启动 + 13 条 HTTP 断言真实通过（含 0066 后的平台角色链路）"，并给出可复现启动配方（含 `RATE_LIMIT_KEY_SECRET`、`PLATFORM_DATABASE_URL`、隔离角色口令设置）。
- 但 §8 要求的**完整** HTTP E2E（角色矩阵/下载 9 类/写路径）与浏览器 E2E、Commerce A–M **仍未执行** → 相应项目在本轮验收矩阵中保持 **NOT_RUN**，不写 PASS。
