# 03 — 跨租户攻击测试（真实 PG16）

## 1. 测试环境

- 容器：`gcos-r1-3-1-pg16`（PostgreSQL 16.x，端口 55436）
- 数据库：`gcos_r1_3_2_pg16_test`，已应用 0072/0073/0074/0075
- 业务调用身份：真实 `gcos_app` 登录角色（共享商户角色）
- 辅助身份：`migadmin` 仅用于 seed 与最终状态断言，不参与任何业务/攻击路径
- 测试文件：`apps/api/src/unified/phase38-r1-3-2-trusted-tenant-attack.integration.test.ts`
- 原始日志：`evidence/cross_tenant_attack_r1_3_2.log`
- 结果：**16/16 PASS**

## 2. 覆盖的攻击场景

任务书要求的 14 类场景全部覆盖，另加 2 类补充场景：

| # | 场景 | 期望拒绝 |
|---|---|---|
| A01 | 无 assertion 的 confirm | `QUOTA_TENANT_ASSERTION_INVALID` (42501) |
| A02 | 伪造 HMAC 的 assertion | `QUOTA_TENANT_ASSERTION_INVALID` |
| A03 | 过期 assertion | `QUOTA_TENANT_ASSERTION_INVALID` |
| A04 | tenant 不匹配的 assertion（A 的 token 操作 B） | 拒绝 |
| A05 | user 不匹配的 assertion | 拒绝 |
| A06 | 篡改 `app.tenant_id` 但保留旧 assertion | 拒绝 |
| A07 | 篡改 `app.user_id` | 拒绝 |
| A08 | 复用另一会话的 assertion（session GUC 污染） | 拒绝 |
| A09 | 篡改 payload 各字段的畸形 token | 拒绝 |
| A10 | 平台角色伪造商户 GUC 调用全局过期 | `permission denied` |
| A11 | gcos_app 直接 UPDATE quota_reservation | `permission denied` |
| A12 | SET ROLE 到 definer / platform | `permission denied` |
| A13 | raw GUC 伪造 tenant 的 release_by_key | 拒绝 |
| A14 | 无 tenant context 的 confirm | 拒绝 |
| A15（补充） | 本地 issuer 与数据库 verifier 互通（合法路径成功） | 成功且状态正确 |
| A16（补充） | 无租户 context 时 RLS 隐藏所有行（fresh Pool） | 0 行可见 |

## 3. 每个用例的断言维度

每个攻击用例均检查以下维度，不依赖 HTTP 状态码或单一返回码：

1. **SQLSTATE**：是否为 `42501`（insufficient_privilege）。
2. **错误代码**：消息中是否包含预期拒绝码（如 `QUOTA_TENANT_ASSERTION_INVALID`）。
3. **reservation 最终状态**：通过 admin 查询确认仍为 `RESERVED`（未被越权确认/释放）。
4. **usage_event 数量**：跨租户攻击不得 insert usage_event（保持 0）。
5. **跨租户数据可见性**：用 brand-new Pool 验证无 context 时 RLS 隐藏所有行。
6. **事务回滚**：exception 后连接归还池，后续调用不受污染。

## 4. 关键证据

```text
Test Files  1 passed (1)
Tests       16 passed (16)
```

原始日志：`evidence/cross_tenant_attack_r1_3_2.log`。

## 5. 补充说明：A16 的连接池污染处理

早期调试中，A08 故意用 session-scoped GUC 污染了连接池，导致后续借用连接仍看到 B 租户行。A16 改用 brand-new `Pool` 进行可见性检查，确认在无 tenant context 的干净连接上 RLS 隐藏所有行。这同时验证了连接池复用风险：脏 context 只在被污染的事务内生效，事务结束（COMMIT/ROLLBACK + release）后不会泄漏到新连接。

## 6. 相关测试

- `phase38-r1-3-2-tenant-context-isolation.integration.test.ts`（6/6 PASS）：专门验证 `withTenant()` 的连接池复用、异常后清理、并发 A/B 不串用。
- `phase38-r1-3-database-permission-attack.integration.test.ts`（13/13 PASS）：R1.3 权限边界保护性回归，在 0075 下更新了错误码兼容性断言，保留所有实质安全断言。
