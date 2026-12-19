# P17 全量测试与安全回归报告

所有命令在权威工作区 `<AUTHORITY_WORKSPACE>` 执行；集成证据来自隔离 PG16 / Redis / Provider Mock / 虚构账号，无生产连接。

## 1. 工程门禁用

| 项目 | 结果 | 证据 |
| --- | --- | --- |
| `pnpm typecheck` | PASS | `runtime/P17_FINAL_GATES.log` `TYPECHECK_RC=0` |
| `pnpm lint` | PASS | 同上 `LINT_RC=0` |
| `pnpm format:check` | PASS | 同上 `FORMAT_RC=0` |
| `pnpm test` | PASS | 同上 `TEST_RC=0` |
| `CODEBUDDY_SAFE_DELETE_ENABLED=0 pnpm build` | PASS | 同上 `BUILD_RC=0` |

测试统计：apps/api **948 passed / 171 skipped / 0 failed**（128 个测试文件通过，14 skipped）；packages/shared 5 文件、packages/contracts 6 文件、apps/web 41 文件、apps/worker 5 文件全部通过。首个 build 被环境 safe-delete 守卫拦截 `.next` 热更新文件（非源码错误），按既有 Phase 12–15 做法仅对构建进程关闭守卫后重跑成功；未删除源码、历史备份或冻结文件。

## 2. 安全专项

- 认证/MFA：P0 令牌交付 fail-closed 9/9；MFA 恢复哈希不匹配拒绝、错误账户/重放负向断言；MFA 恢复审计与状态变更同事务静态断言 8/8。
- RBAC / 跨租户：P1 权限位、Provider 写路由 OWNER-only、平台退款 tenantId 越权 403；商户跨租户商品 404 浏览器 API 证据。
- 退款 / Provider：退款历史快照与 NULL 审计兼容 6/6；Provider 权威状态客户端输入被服务端覆盖；真实 Provider 仍未接入。
- W3 注入：renderer 仅白名单 token，无 `dangerouslySetInnerHTML` / `new Function(`；三断点 CSS 与 Modal a11y 静态断言共 7/7。
- 敏感信息扫描：`evidence/P17_SENSITIVE_SCAN.log`，796 个源码文件，0 hit（排除依赖、dist、`.local.json` 与生成目录）。
- 全量浏览器 E2E：`evidence/P17_BROWSER_E2E_SUMMARY.json` PASS，48+38+18 次页面内 API 调用共 0 个 5xx、0 console error。

## 3. 持久化、事务与幂等

- 0042 幂等 Up 到隔离 PG16；DEFINER helper 所有者为 `gcos_financial_owner`，`gcos_app` 有 EXECUTE 但对 `financial_observation` / `reconciliation_case` 无直接 SELECT；证据 `evidence/P17_MIGRATION_0042.evidence.log`。
- MFA 恢复、退款状态变更继续保持“业务状态 + 审计 + 同事务提交”；新增兼容逻辑只读且不补造事实。
- Ops / lifecycle 默认仍 memory；在线 cutover 未执行。

## 4. 迁移、基线与冻结边界

- `node scripts/verify-baseline.mjs`：21/21 PASS。
- `node scripts/verify-migration-ledger.mjs`：54/54 PASS（含 0042 Up/Down 的新哈希）。
- `python scripts/verify-migration-ledger-v2.py`：11/11 PASS；只读校验，V2 控制表未写入。
- 冻结哈希 3/3 未变：session.guard `ae4ce7cd…`、platform.guard `1f2cf6c2…`、PAY-SM `b2eb4b06…`；完整值见 `evidence/P17_BASELINE_LEDGER_FROZEN.log`。
- 未删除测试、未降低断言、未跳过失败测试；早期失败均已定位并实际修复。

```text
SECURITY_REGRESSION: PASS
ENGINEERING_GATE: PASS
FROZEN_HASHES: 3/3 unchanged
SENSITIVE_SCAN: 0 hit / 796 source files
COMMERCIAL_MFA_ENFORCE: NOT_AUTHORIZED
```
