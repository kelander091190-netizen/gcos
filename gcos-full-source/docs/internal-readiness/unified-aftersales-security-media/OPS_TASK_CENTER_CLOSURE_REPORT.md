# OPS TASK CENTER CLOSURE REPORT

## 1. 范围

平台任务中心：`GET /platform/ops/tasks`、`GET /platform/ops/tasks/:id`、`POST /platform/ops/tasks/:id/{assign,start,complete,cancel}`，真实表 `public.ops_task` / `public.ops_task_event`（0048）。

涉及文件：
- `apps/api/src/ops/dto/ops-task.dto.ts`（重写）
- `apps/api/src/ops/platform-ops.controller.ts:731-822`（任务路由，未改权限位）
- `apps/api/src/ops/ops-task.service.ts`（列表校验 + 状态转换事务）
- `apps/api/src/ops/ops-task.service.test.ts`（20 项）
- `apps/api/src/ops/dto/ops-task.dto.test.ts`（新增 39 项）
- `apps/api/src/ops/ops-task.permissions.test.ts`（新增 6 项）

## 2. 分页参数严格校验（OPS-TASK-01）

### 基线缺陷
`OpsTaskListQueryDto`：`limit?: string @IsString @MaxLength(10)`、`offset?` 同；Controller `Number(query.limit)`；Service `Math.min(200, Math.max(1, Math.trunc(query.limit ?? 50)))` 与 `Math.max(0, Math.trunc(offset ?? 0))` —— 非法输入（`abc`/`-5`/`1.5`/`Infinity`/`1e2`）被静默截断为边界值或 `NaN→0`，且空串被转换后放行。

### 修复
1. `parseStrictQueryInt(value)`：仅接受字符串且匹配 `^(0|[1-9][0-9]{0,8})$`；其余（空串、前导零、正负号、小数、科学计数、十六进制、空白、NaN、Infinity、非字符串）一律映射为 `NaN`。
2. DTO 使用 `@Transform(parseStrictQueryInt)` + `@IsInt()` + 范围：
   - `limit`：默认 `50`（`OPS_TASK_DEFAULT_LIMIT`），`1..200`（`OPS_TASK_MAX_LIMIT`）
   - `offset`：默认 `0`，`0..100000`（`OPS_TASK_MAX_OFFSET`，上限明确）
   - `state` / `priority`：`@IsIn` 枚举；`assigneeRef`：26 字符
   - 全局 `ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true })`（`apps/api/src/main.ts:26`）→ 非法输入返回 400。
3. Controller 不再做 `Number()` 强制转换，直接传递已校验数值。
4. Service `list()` 二次防御（非 Controller 调用同样生效）：非整数/越界/非法枚举/非法 ULID 抛 `OpsInvalidInput`（`OPS_INVALID_INPUT`），**不执行任何 SQL**。

### 测试证据
- `ops-task.dto.test.ts`：39 项通过（`parseStrictQueryInt` 合法/非法用例、DTO 默认值、有效转换、16 组非法输入均产生校验错误）。
- `ops-task.service.test.ts`：11 组非法查询全部 `OPS_INVALID_INPUT` 且 `sql.length===0`；边界 `limit=1/200`、`offset=0/100000` 正常入参。

## 3. 任务中心角色权限

| 路由 | 权限位 | OWNER | ADMIN | SUPPORT | VIEWER | SRE |
| --- | --- | --- | --- | --- | --- | --- |
| GET tasks / tasks/:id | `platform:order:read`（`DISPUTE_READ`） | ✅ | ✅ | ✅ | ✅ | ❌ |
| POST tasks/:id/assign·start·complete·cancel | `platform:refund:resolve`（`PLATFORM_DECIDE`） | ✅ | ✅ | ❌ | ❌ | ❌ |

- 权限位由 `@RequirePlatform(...)` 元数据声明，`PlatformGuard` 从 DB 会话解析权限集后校验，越权返回 403。
- `ops-task.permissions.test.ts` 通过反射元数据 + 解析 `0057` SQL 验证上表在代码与数据库权限矩阵两侧一致（6/6 PASS）。
- 未修改 `platform.guard.ts` / `session.guard.ts`。

## 4. 状态机与并发

- `TRANSITIONS`：OPEN→{ASSIGNED,CANCELLED}；ASSIGNED→{IN_PROGRESS,OPEN,CANCELLED}；IN_PROGRESS→{DONE,ASSIGNED,CANCELLED}；DONE/CANCELLED 终态。
- `SELECT ... FOR UPDATE` 加行锁；`UPDATE ... WHERE id=$1 AND state=$2` 增加 `rowCount===1` 守卫，竞争失败抛 `OPS_STATE_CONFLICT` 且不写事件/审计（新增单测覆盖）。
- `withPlatform` 事务设置 `app.platform_ops_scope='1'` + `app.platform_actor_id=actor.id`；`actor.id` 必须为 ULID。

## 5. 与三端契约

- Web 契约键 `platform_ops_tasks_get` / `platform_ops_tasks_id_get`（`apps/web/src/lib/api-endpoints.ts:240-241`）路径未变；错误码沿用 `OPS_INVALID_INPUT`（400 映射由 `ops.http.ts` 处理）。
- 未新增/变更 OpenAPI operationId（`platformOpsTasks` 等保持原值）。

## 6. 结论

PASS。分页严格化、角色权限一致性与并发守卫均已落地，API 全量单测 1351 通过（见 `evidence/api_vitest_full.log`）。
