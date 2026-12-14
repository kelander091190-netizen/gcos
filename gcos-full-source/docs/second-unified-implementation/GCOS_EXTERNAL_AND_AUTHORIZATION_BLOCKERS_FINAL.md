# GCOS 外部与授权阻塞项最终清单

分类原则：`BLOCKED_EXTERNAL`（依赖外部主体/合规/合同）、`BLOCKED_AUTH`（依赖创始人授权或未定义权限）、
`BLOCKED_ENV`（依赖本环境不具备的运行条件）。

---

## 一、BLOCKED_EXTERNAL（外部主体）

| 项 | 阻塞内容 | 本轮是否变化 |
| --- | --- | --- |
| 真实支付 Provider（Airwallex 等） | 需 Sandbox 合同 + 能力确认 + 官方密钥；不得虚构 Airwallex 能力 | 无变化 |
| Corridor（首发走廊） | 需实际可用走廊与清算路径确认 | 无变化 |
| KYC / KYB | 需真实身份资料与合规审核主体 | 无变化 |
| 法律与税务 | 需司法辖区结论（税率、发票、消费者保护） | 无变化 |
| 真实退款/结算执行 | 需真实资金账户与 Provider 退款能力 | 无变化 |
| 真实邮件/短信 | 需 SMTP/短信服务商与发送主体；当前 outbox 为 NOOP | 无变化 |
| 真实文件扫描（ClamAV） | 需可用扫描服务 | 无变化 |
| 真实 Webhook 与对账 | 需 Provider 回调与银行对账数据 | 无变化 |

## 二、BLOCKED_AUTH（授权/权限）

| 项 | 阻塞内容 | 本轮是否变化 |
| --- | --- | --- |
| Migration 0028 / 0042 / 0043 Up/Down | 任务书明确禁止；0043 未执行，服务履约与实体绑定缺表 | 无变化（**0044 已新增并执行，但不含 0043 对象**） |
| 生产数据库操作 | 未授权 | 无变化 |
| 生产 MFA enforce | 未授权（`MFA_ENFORCEMENT_MODE` 未设 enforce） | 无变化 |
| 在线 Repository cutover | 未授权；`SUBSCRIPTION_PERSISTENCE_MODE` 默认仍 `memory` | 无变化 |
| 平台代商户变更订阅 | 无经批准的权限字符串 | 新增缺口，已登记 |
| `ALLOWED_TEST_DB_NAMES` 扩展 | 属测试安全配置变更，需审批 | 新增缺口，已登记 |
| 0044 登记 V2 迁移账本 | 会修改冻结控制文件 `postgres_migration_ledger_control_v2.sql`，未授权 | 新增治理缺口，已登记 |

## 三、BLOCKED_ENV（本环境条件）

| 项 | 阻塞内容 |
| --- | --- |
| Web 默认 `.next` 构建 | safe-delete 批量删除门禁（已用 `.next_verify` 绕过完成构建验证） |
| 浏览器 E2E / W3 D2 截图 | 本轮未启动浏览器会话 |
| MinIO / ClamAV 真实环境 | 未提供，`RUN_S3_TESTS`/`RUN_SCAN_TESTS` 无法开闸 |
| 隔离 Redis 被 API 使用 | API 内 ioredis 指向默认 6379，未接 16379（既有行为） |

---

## 四、本轮**已解除**的阻塞（相对上一轮）

| 项 | 解除方式 | 证据 |
| --- | --- | --- |
| "订阅/用量/事故只有领域函数、零引用" | 新增 Service/Controller/Repository/DTO/Module 并注册进 `app.module.ts` | 运行时 289 条路由映射含 13 条新路由 |
| "无 PG 表支撑订阅/用量/SLA" | Migration 0044（5 张表，FORCE RLS） | 结构核验 + 8 项 PG16 集成 + HTTP E2E |
| "事故 SLA 只有模型无法持久" | `PostgresIncidentRepository` + 重启复核 | `RESTART_PERSISTENCE_PASS` |
| "SLA 未确认即判响应超时" | 修复 `sla.ts` 判定顺序 | 5 项领域断言 + 运行态 `WITHIN_TARGET` |

---

## 五、重要提醒

上述"已解除"仅限**本轮三域**。任何把本文件读作"授权已放开"的解释都是错误的：
生产库、0043、真实资金、真实身份、真实通知、MFA enforce 全部仍是 `NOT AUTHORIZED`。
