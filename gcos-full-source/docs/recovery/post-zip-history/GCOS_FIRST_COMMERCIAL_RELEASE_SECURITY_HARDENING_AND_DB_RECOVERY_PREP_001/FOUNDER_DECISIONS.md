# 需要创始人决策的架构问题

任务：`GCOS-FIRST-COMMERCIAL-RELEASE-SECURITY-HARDENING-AND-DB-RECOVERY-PREP-001`

> 本文件只列出待裁决事项。本轮未选择任何选项，未擅自扩大授权，未把设计建议写成已批准实施。

## 1. 订单幂等实现路径

| 选项 | 内容 | 影响 |
|---|---|---|
| A | 复用 Quote 幂等：下单前必须创建 Quote，用 `quote_idem_uq` / `quote_consumed_order_uq` 防重 | 不需新增 Migration；改变公开单商品下单契约，需接入 Cart/Quote/Checkout |
| B（建议） | 新增 `0016_order_idempotency`：订单表加 `idempotency_key` + `request_hash` + 唯一约束 | 商业级最稳；需要 Migration、DTO/Service 修改、冻结账本更新 |
| C | 仅 Redis 去重 | 不建议；Redis 非订单事实源，TTL/故障后仍可重复建单 |
| D | 进程内 Map 去重 | 不建议；多实例与重启均失效 |

待确认：

1. 是否批准选项 B 进入下一轮设计与实施？
2. 若选择 B，是否接受重放响应**不返回 `access_token`**？
3. 幂等键是否长期有效，还是设置业务窗口？
4. 历史订单是否回填？建议仅新订单生效。

状态：`PENDING FOUNDER DECISION`。

## 2. 下一阶段 `gcos_app` 认证验证

建议单独批准：

```text
GCOS-FIRST-COMMERCIAL-RELEASE-GCOS-APP-AUTH-VERIFICATION-001
```

必须明确：

- 只做真实 `gcos_app` 独立认证与五元组核验；
- 不执行 CART-T1～T12；
- 不执行 Credgen resume / T-08 / 正式凭证发布；
- 不改口令、不查 verifier、不写数据库、不执行 Migration；
- 失败即 STOP，同一 op 内重试 0。

待确认：`sslmode` 的唯一目标值（`prefer` 或 `disable`）。两种都可与服务器 `ssl=off` 共存，但必须两条链逐字一致。

状态：`PENDING FOUNDER DECISION`。

## 3. DB 配置独立复核三项非阻塞发现

是否另行授权最小硬化：

1. 进程 `APP_DB_PASSWORD` 与旧 `APP_PASSWORD` 冲突时抛错；
2. env-file 两键冲突时抛错；
3. env-file 格式错误行改为 fail closed。

本轮未修改，已通过下一阶段显式注入规范键规避。

状态：`PENDING FOUNDER DECISION`。

## 4. 商业发布阻断

当前状态不变：

```text
E13: UNKNOWN / NOT CLOSED
CART POSTGRES INTEGRATION: BLOCKED / NOT RUN
COMMERCIAL RELEASE READINESS: BLOCKED
```

本轮源码修改与离线测试通过，不构成商业发布就绪，也不自动恢复 Cart 集成。

状态：`NO DECISION REQUIRED — STATUS REPORTED`。
