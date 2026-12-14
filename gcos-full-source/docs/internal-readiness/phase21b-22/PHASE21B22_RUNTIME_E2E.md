# Phase 21B+22 运行态 E2E 报告

任务：`GCOS-PHASE21B22-CORE-COMMERCE-AND-PLATFORM-COMPLETION-001` · 日期：2026-12-09


## 环境
真实 NestJS API（`node apps/api/dist/main.js`）连接隔离 PG16 `gcos_phase8_e2e_pg16_rt_001` 与隔离 Redis；非 Mock DB。虚构账号 `@example.test`。

## 执行与结果
| 步骤 | 请求 | 结果 |
|---|---|---|
| 健康检查 | GET /api/v1/health/live | 200 |
| 团队路由挂载 | 启动日志 grep merchant/team | 9/9 mapped |
| 未授权团队访问 | GET /merchant/team/members（无 cookie） | 401 AUTH_UNAUTHENTICATED |
| 虚构商户注册 | POST /auth/register | 201, role=MERCHANT_OWNER |
| 成员列表 | GET /merchant/team/members（OWNER） | 200, 1 成员 + 11 权限 |
| 权限矩阵 | GET /merchant/team/permissions（OWNER） | 200, 三角色矩阵, can_manage_members=true |
| 邀请创建 | POST /merchant/team/invitations（OWNER） | 201, delivery=SUPPRESSED, token=null |
| 授予 OWNER 角色 | POST invitations role=MERCHANT_OWNER | 400 VALIDATION_ERROR |
| 平台审计路由 | 启动日志 grep platform/audit | mapped |
| 未授权审计访问 | GET /platform/audit（无平台 cookie） | 401 PLATFORM_UNAUTHENTICATED |
| 平台登录 | POST /platform/auth/login（demo 虚构账号） | 201, role=PLATFORM_ADMIN |
| 审计查询 | GET /platform/audit?actionType=…&limit=5 | 200（隔离库审计表为空，返回空集；过滤逻辑由单测覆盖） |
| 非法 result | GET /platform/audit?result=DROP%20TABLE | 200, 0 行（fail-closed） |

结论：`RUNTIME_INTEGRATION: PASS_ISOLATED_FICTIONAL`。所有账号为虚构、数据库为隔离库、未处理真实资金/身份。邀请接受完整浏览器 E2E 未执行（令牌默认 SUPPRESSED，正确的 fail-closed），逻辑由单测覆盖。
