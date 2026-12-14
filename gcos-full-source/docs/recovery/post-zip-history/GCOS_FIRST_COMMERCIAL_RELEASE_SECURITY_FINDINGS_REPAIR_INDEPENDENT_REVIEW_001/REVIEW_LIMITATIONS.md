# GCOS 第二轮安全修复独立复审限制说明

任务编号：`GCOS-FIRST-COMMERCIAL-RELEASE-SECURITY-FINDINGS-REPAIR-INDEPENDENT-REVIEW-001`

## 1. 复审边界

本轮为独立、只读、源码与证据复核。复审范围是：

- 当前工作区 `GCOS_WORKSPACE_20261127` 的源码、测试、路由装饰器和模块接线；
- 修复任务 `GCOS-FIRST-COMMERCIAL-RELEASE-SECURITY-FINDINGS-REPAIR-001` 的交付物、基线、SHA-256 清单与测试日志；
- 不连接外部依赖的离线测试和类型检查。

未使用旧 ZIP 覆盖当前工作区。未修改源码、配置或冻结文件。新增文件仅位于本复审交付目录。

## 2. 明确未执行事项

以下事项本轮均为 `NOT RUN / OUT OF SCOPE`：

```text
PostgreSQL 连接
gcos_app 真实认证
SQL / Migration / ALTER ROLE
Redis 真实连接
真实支付 Provider 操作
凭证读取、修改或轮换
Credgen resume / T-08 / 正式凭证发布
Cart / Quote / Checkout 或其他商业业务开发
历史备份或证据删除
```

因此，本复审不能证明真实数据库、真实 Redis、真实支付或生产代理链的运行态行为。

## 3. 证据层级限制

| 证据类型 | 本轮状态 | 解释 |
|---|---|---|
| 源码静态确认 | 已执行 | 直接读取当前文件和行号 |
| 离线测试验证 | 已执行 | typecheck、定向测试、全量离线 API 测试 |
| 真实运行态验证 | 未执行 | 需另行授权并连接真实外部依赖 |
| 生产代理链验证 | 未执行 | 需运维确认实际 hop 数和 XFF 处理方式 |
| 高 NAT 阈值验证 | 未执行 | 需部署方显式配置和真实流量观察 |

全量离线测试中 155 个 skipped 项全部保持 `SKIPPED`，未被计为 PASS。

## 4. 非阻断限制

### NB-01 真实外部依赖未运行

IR-013 的 Redis 失败路径已有 mock eval 拒绝测试并穿透到 guard，但不等于真实 Redis 超时、断连或 Lua 脚本执行已验证。

### NB-02 生产代理拓扑待确认

源码已正确实现 rightmost-minus-trusted-hops，且 `TRUST_PROXY=true/on` 只代表一个可信 hop。实际生产环境仍应使用显式数字 hop，并由运维确认边缘代理覆盖或追加 XFF。

### NB-03 高 NAT 阈值待决策

IP 独立 bucket 已按创始人决策保留。共享 NAT 下同一出口 IP 的用户仍共享 IP bucket。源码提供 `dimensionLimits.ip`，但本复审不擅自调整任何阈值。

### NB-04 密钥热轮换未测试

源码在每次摘要构造时从环境读取 `RATE_LIMIT_KEY_SECRET`，缺失或过短会 fail closed。进程重启并更换 secret 会产生新 key 并自然使旧 bucket 失效；进程内热轮换未实现，也未测试。

### NB-05 DB-gated 集成用例跳过

`order.service.test.ts` 的 DB-gated case 14 源码正确，但离线全量测试中为 skipped。本复审仅确认静态源码关闭，不声称真实 PostgreSQL 集成通过。

## 5. 对裁决的影响

上述限制均为非阻断项：它们不改变 IR-001 至 IR-015 在当前源码层面的关闭结论，但也不允许把本复审解释为真实运行态验收。

最终裁决为：

```text
PASS WITH NON-BLOCKING FINDINGS
```
