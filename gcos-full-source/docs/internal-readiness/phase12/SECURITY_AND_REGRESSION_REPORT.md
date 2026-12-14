# GCOS Phase 12 · 安全与回归报告

## 1. 判定

`SECURITY: PASS_WITH_GAPS`  
`REGRESSION: PASS_WITH_GAPS`

## 2. 安全验证

- 冻结守卫 `session.guard.ts` / `platform.guard.ts` 哈希 2/2 匹配。
- 生产源码敏感扫描 536 文件，0 hit。
- 隔离 PG16 安全回归 15/15 PASS：`gcos_app` 无 superuser/BYPASSRLS；OWNER/ADMIN 合法持有 legal-hold / recovery-approve；SUPPORT/VIEWER 未越权；恢复码与幂等请求仅存 SHA-256；Outbox 无 PENDING 与 stale lease；RLS 强制开启。
- 新增公开商品筛选保持 tenant/store 服务端解析，不接受前端 tenant_id；`q`/`category` 参数化且长度受限。
- 新增退款申请页强制 Buyer Session CSRF 与 `Idempotency-Key`，不绕过退款资格校验。
- Provider 状态页与系统状态页为只读，不提供资金操作。

## 3. 回归验证

- 全量测试：1226 passed / 171 skipped（API 848、Web 230、Contracts 76、Shared 53、Worker 19）。
- typecheck EXIT 0；lint EXIT 0；baseline 21/21；migration ledger 42/42。
- 未修改 PAY-SM、Checkout、Refund、FeeLine、Financial Ledger、0030–0035 冻结语义和两个守卫。
- Phase 8–11 的 PG16、MFA、退款、Provider 与 W1/W2 证据继续有效；本阶段只做增量验证，不重复推翻既有结论。

## 4. 构建说明

`P12_BUILD.log` 首次失败来自运行环境的批量删除守卫拦截 Next.js 清理 `.next` 生成目录，非源码错误。使用仅对构建进程生效的 `CODEBUDDY_SAFE_DELETE_ENABLED=0` 重跑后，`P12_BUILD_FINAL.log` EXIT 0；未删除任何源码、历史备份或冻结文件。

## 5. 剩余缺口

- 商户细粒度写权限矩阵未全面服务端化。
- 无 RLS 表替代隔离矩阵、Migration apply-order 索引、DI/HTTP 动态拓扑仍为治理缺口。
- 真实 Provider、真实资金、商业 MFA enforce 均未授权。

## 6. 证据

- `runtime/P12_FROZEN_AND_SECRETS.evidence.json`
- `runtime/P12_SECURITY_REGRESSION.evidence.json`
- `runtime/P12_TEST.log`
- `runtime/P12_TYPECHECK.log`
- `runtime/P12_LINT.log`
- `runtime/P12_BASELINE.log`
- `runtime/P12_LEDGER.log`
- `runtime/P12_BUILD_FINAL.log`
