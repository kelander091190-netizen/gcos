# 06 Tenant Assertion 签名校验缺陷

## 缺陷

0075 的 `public.gcos_tenant_assert_valid` 用 XOR 累加字节差异：

```sql
v_diff := v_diff # (ascii(substr(v_expected, v_i, 1)) # ascii(substr(v_sig, v_i, 1)));
```

XOR 是可逆累加器：两个不同字节对的差异可能相互抵消，最终 `v_diff = 0`，导致错误签名的 assertion 被接受。

## 隔离实测

在隔离 PG16 数据库 `gcos_r1_3_4_pg16_test`：

| 版本 | 错误 key 接受 | 真实 token 接受 |
|---|---|---|
| 0075 原实现 | 8 / 200 | 20 / 20 |
| 0079 修复后 | 0 / 200 | 20 / 20 |

首次跨租户测试 CT-04 曾因随机 nonce 命中该缺陷而偶发失败，复跑成功掩盖了问题；连续探针将其定位为真实签名校验缺陷，而非 fixture 问题。

## 修复

新增迁移源码：

- `infrastructure/db/0079_phase38_r1_3_6_tenant_assertion_constant_time_fix.sql`
- `infrastructure/db/0079_phase38_r1_3_6_tenant_assertion_constant_time_fix.down.sql`

仅将差异累加改为加法，保持固定迭代次数：

```sql
v_diff := v_diff + (ascii(substr(v_expected, v_i, 1)) # ascii(substr(v_sig, v_i, 1)));
```

未改变：签名格式、HMAC-SHA256、TTL、tenant/user 绑定、membership 绑定、函数 owner、`gcos_tenant_assert_owner` / `gcos_quota_definer_owner` grants。

## 部署边界

0079 **只在隔离 PG16 测试库执行**，未执行生产迁移，未配置生产密钥。生产应用该迁移需在后续正式发布流程中单独审批。

证据：`evidence/19_assertion_probe_before.log`、`evidence/20_assertion_probe_after.log`、`evidence/05_cross_tenant_precondition.log`。
