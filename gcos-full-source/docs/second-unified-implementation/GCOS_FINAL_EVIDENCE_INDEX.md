# GCOS 本轮最终证据索引

交付目录：`docs/second-unified-implementation/`
源码基线：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`
所有哈希以 `GCOS_DELIVERY_SHA256.txt` 为准（本轮生成，见同目录）。

---

## 一、正式交付物（14 份）

| # | 文件 | 内容 | 判定影响 |
| --- | --- | --- | --- |
| 1 | `GCOS_SECOND_UNIFIED_IMPLEMENTATION_FINAL_REPORT.md` | 主报告、判定块、门禁与 E2E 摘要 | 决定三项完成度 |
| 2 | `GCOS_237_ITEM_FINAL_TRACEABILITY.csv` | 237 行 × 13 字段逐项追踪 | 决定 `NEW_VERIFIED_COMPLETE = 7` |
| 3 | `GCOS_FINAL_CODE_CHANGE_MANIFEST.md` | 22 新增 / 7 修改 + 未触碰哈希 | 变更范围证据 |
| 4 | `GCOS_API_AND_DTO_INTEGRATION_REPORT.md` | 13 条路由、DTO、错误码、HTTP 记录 | API 闭合证据 |
| 5 | `GCOS_POSTGRES_PERSISTENCE_AND_RLS_REPORT.md` | 0044 结构、RLS、42501 实证、重启 | 持久化闭合证据 |
| 6 | `GCOS_BUSINESS_E2E_FINAL_REPORT.md` | 六条链路状态 + 链路 #6 全记录 | E2E 证据 |
| 7 | `GCOS_FRONTEND_FIVE_SURFACES_FINAL_REPORT.md` | 五界面状态、2 新页、构建产物 | 前端证据 |
| 8 | `GCOS_W3_D2_BROWSER_MATRIX.md` | 状态 `NOT_RUN` + 原因 + 待办 | 明确未做 |
| 9 | `GCOS_SECURITY_AND_PERMISSION_FINAL_REPORT.md` | Guard 矩阵、负向验证、缺口 | 安全证据 |
| 10 | `GCOS_TEST_FAILURE_AND_SKIPPED_REGISTER.md` | 测试结果 + 179 Skip 门控分布 + 门禁失败 | 测试真实性 |
| 11 | `GCOS_EXTERNAL_AND_AUTHORIZATION_BLOCKERS_FINAL.md` | 三类阻塞 + 本轮已解除项 | 边界证据 |
| 12 | `GCOS_REMAINING_GAPS_FINAL.md` | 分工作包缺口 + 下轮优先级 | 剩余工作 |
| 13 | `GCOS_FINAL_EVIDENCE_INDEX.md` | 本文件 | 导航 |
| 14 | `GCOS_BACKUP_AND_RESTORE_VERIFICATION.md` | 备份执行与校验 | 备份证据 |

辅助：`GCOS_DELIVERY_SHA256.txt`（本目录全部文件哈希）。

---

## 二、源码证据（可直接打开复核）

### 2.1 数据库

```text
infrastructure/db/0044_subscription_usage_and_incident.sql
  a4424bc005335b14f471cdf8d8d03b359311ce320d016d7841f06188e8b97a24
infrastructure/db/0044_subscription_usage_and_incident.down.sql
  cf4d70c76ec854dea9a83db00afc891e2eb78994d97faf7be6bd8f04cf46e3eb
infrastructure/db/0043_phase20_core_persistence_and_buyer_commerce.sql（未改、未执行）
  fec919d2f43b8d409dcdd304412e72b2fa79d71cceb7f3ea8b6e024699f61fac
```

### 2.2 后端（`apps/api/src/unified/`）

```text
unified-persistence-mode.ts    单一 memory|postgres 开关，非法值 fail-closed
unified.errors.ts              错误 → HTTP 映射
subscription.repository.ts     端口 + 内存实现（乐观状态校验）
postgres-unified.repository.ts 三个 Postgres Repository（订阅/用量/事故）
subscription.dto.ts            订阅/权益/预览/用量 DTO
incident.dto.ts                事故 DTO
subscription.service.ts        订阅业务
usage.service.ts               用量业务
incident.service.ts            事故 + SLA
subscription.controller.ts     商户 6 路由
usage.controller.ts            商户 3 路由
incident.controller.ts         平台 4 路由
unified.module.ts              装配（每 token 唯一适配器）
unified-persistence.test.ts    20 项离线（含装配/迁移静态断言）
unified-postgres.integration.test.ts  8 项真实 PG16（门控）
```

关键静态断言（可复核）：

```text
apps/api/src/app.module.ts           含 import { UnifiedModule } 与 imports 列表中的 UnifiedModule
apps/api/src/unified/sla.ts          含 resolutionBreached / responseBreached 分离判定
apps/api/src/common/api-error.ts     含 10 个新增码（SUBSCRIPTION_* / USAGE_* / INCIDENT_*）
```

### 2.3 前端（`apps/web/`）

```text
src/lib/subscription-api.ts                                  订阅/用量客户端 + SubscriptionApiError
src/app/dashboard/settings/subscription/page.tsx              商户订阅与用量页
src/app/platform/incidents/page.tsx                           平台事故与 SLA 页
src/lib/platform-api.ts                                       + incidents 系列方法
src/components/merchant-shell.tsx                             + 导航"订阅与用量"
src/components/platform-shell.tsx                             + 导航"事故与 SLA"
next.config.mjs                                              + 可选 distDir（默认 .next 不变）
```

---

## 三、运行态证据（本轮实际执行）

| 证据 | 如何复现 | 结果 |
| --- | --- | --- |
| 0044 执行 | `docker exec … psql -v ON_ERROR_STOP=1 -f //tmp/0044_up.sql` | `COMMIT` |
| 结构/RLS/授权 | `pg_class` + `information_schema.role_table_grants` | 3 表 `force_rls=t`；12 条授权 |
| PG16 集成 | `UNIFIED_PG_RUNTIME=1 … vitest run src/unified/unified-postgres.integration.test.ts` | 8 passed |
| 跨租户写入被拒 | 同上（tenant B 上下文写 tenant A） | SQLSTATE `42501`，行未落库 |
| 路由注册 | API 启动日志 `RouterExplorer` | 289 条映射，含 13 条新路由 |
| 无认证拒绝 | `curl` 无 Cookie | 401（商户/平台各自） |
| 商户全链路 | `curl` + 注入 `app_session` + CSRF 双提交 | 404/201/200/409 如报告 |
| 平台事故链路 | `curl` + 注入 `platform_session` | 401/200/201/409 |
| 重启持久化 | kill PID 83256 → 重启 PID 82544 → 再查 | 状态与事件历史完整 |
| 清理无残留 | 5 张表 `count(*)` | 全部 0 |
| 冻结边界 | `sha256sum` 三文件 + 0043 | 全部 MATCH |

---

## 四、门禁证据

```text
API  tests    140 files passed / 15 skipped；1044 passed / 179 skipped / 0 failed
Web  tests     47 files passed；269 passed / 0 failed
API  typecheck PASS
Web  typecheck PASS
API  lint      PASS（pnpm --filter @gcos/api lint，exit 0）
Prettier       PASS（本轮新增/改动文件）
API  build     PASS（dist/app.module.js 含 UnifiedModule）
Web  build     PASS（NEXT_DIST_DIR=.next_verify；默认 .next 被 ENV-01 门禁阻断）
```

---

## 五、不可引用的"伪证据"（明确排除）

- 不得引用"文件存在"证明接口可用 → 已用 401/200/201/409 实测替代。
- 不得引用"测试文件存在"证明通过 → 已用 vitest 计数替代（0 failed）。
- 不得引用"页面存在"证明前端完成 → 已用构建产物 + 真实 API 调用替代；浏览器项标 `NOT_RUN`。
- 不得引用"179 skipped"证明能力缺失，也不得把 Skip 藏在 PASS 后 → 已单列门控分布。
- 不得把隔离虚构订单/身份当作真实业务 → 全文标注 `INTERNAL_SIMULATION` / 隔离库 / 虚构身份。
