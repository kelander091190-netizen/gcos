# 静态安全检查报告

任务：`GCOS-FIRST-COMMERCIAL-RELEASE-SECURITY-HARDENING-AND-DB-RECOVERY-PREP-001`

## 1. 结论

```text
STATIC SECURITY CHECK: PASS
PASS=32  FAIL=0  SKIPPED=1  NOT RUN=5
```

逐项机器可读结果：`evidence/STATIC_SECURITY_CHECK_V2.txt`。

## 2. 检查范围

- DB 配置修复权威清单 21 个文件；
- `package.json`、`pnpm-lock.yaml`、`apps/api/package.json`；
- `apps/api/src/cart/**`、`apps/api/src/quote/**`；
- Mock 支付、部署环境分类、Cookie 安全属性；
- 5 个受保护 API 入口的 `@RateLimit` 规则；
- Redis 连接属性、Lua 原子性、key 摘要与 `TRUST_PROXY`；
- 新增源码中是否出现 DB 连接、角色修改、口令或 verifier 操作。

## 3. 关键结果

| 检查 | 结果 |
|---|---|
| DB 配置权威清单 | 21/21 MATCH，PASS |
| 依赖文件未变 | PASS |
| Cart / Quote 目录未变 | PASS |
| `NODE_ENV` 缺失归类 unknown | PASS |
| Mock 支付仅显式 development + `true` 允许 | PASS |
| 本地默认 Mock 开关函数已删除 | PASS |
| Session Cookie 统一 Fail Closed | PASS |
| 5 个入口均 `failClosed: true` | PASS |
| 限流维度 ip/principal/endpoint/business | PASS |
| 原始 IP/邮箱/订单号/slug 不进入 key | PASS |
| 复用 ioredis，无新依赖 | PASS |
| Lua 脚本 INCR + PEXPIRE 原子 | PASS |
| `TRUST_PROXY` 显式配置 | PASS |
| 新增代码无 DB / 凭证操作 | PASS |
| 密码重置接口 | SKIPPED（不存在） |
| 真实认证 / SQL / Migration / 真实支付 / 凭证发布 | NOT RUN |

## 4. 过程中的断言勘误

首轮静态检查脚本出现两项断言错误，均已修正后重跑：

1. `@RateLimit` 正则只取文件第一个块，导致 `auth-login` 与 `public-order-pay` 被误判缺失；改为 `findall` 检查所有规则块。
2. “禁止 DB/凭证操作”正则把注释中的英文单词 `client` 当成 `Client` 命中；改为只匹配 `from 'pg'` / `new Pool` / `new Client` / `ALTER ROLE` / `pg_advisory` / `password` / `verifier`。

另外，首轮结果文件写入时遇到 `PermissionError`，未重试、未覆盖旧文件；最终结果改写入 `evidence/STATIC_SECURITY_CHECK_V2.txt`，原始失败文件保留为过程证据。

以上属于断言与写入路径错误，不代表源码存在对应缺陷。

## 5. 未执行项

以下均保持 `NOT RUN`，不得解释为 PASS：

- 真实 `gcos_app` 认证；
- 真实数据库连接或 SQL；
- Migration Up / Down；
- 真实支付或 Provider 调用；
- Credgen resume / T-08 / 正式凭证发布。
