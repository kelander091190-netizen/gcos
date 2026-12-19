# P18 Step-up 高风险操作安全报告

工作包：`P18-A`。执行环境：隔离 PG16 + Provider Mock + 虚构账号；商业 MFA enforce 仍未授权。

## 1. 覆盖范围

Phase 17 声明的 11 项高风险操作全部进入 `auth/high-risk-operation.registry.ts` 绑定矩阵，逐项重新核验真实 handler，不伪造端点。

| 操作 | 绑定状态 | 说明 |
| --- | --- | --- |
| fee_policy_publish | NO_REAL_HANDLER | 通用设置写入不等于费率政策发布；无发布端点 |
| corridor_open | NO_REAL_HANDLER | Provider capability matrix 为空，无 corridor 开放端点 |
| provider_live_switch | ENFORCED | 本地 provider 绑定激活；真实 Provider 上线仍待外部确认 |
| large_refund | ENFORCED | 平台退款 decision/submit，保留既有确认密码步骤 |
| privilege_elevation | ENFORCED | 平台角色变更，保留 last-owner 约束 |
| bulk_export | ENFORCED | 导出申请审计；不回传导出 token |
| permanent_delete | NO_REAL_HANDLER | 永久删除按设计禁用，无可装饰的删除路径 |
| identity_document_access | ENFORCED | 完成会话/租户/文件状态/商品关联检查后的下载 URL |
| key_rotation | NO_REAL_HANDLER | 无 key rotation 端点或后台任务 |
| account_closure | ENFORCED | requestClosure/close，保留服务层 MFA 断言 |
| legal_hold_release | ENFORCED | 保留 Phase 17 旧装饰器并追加失败关闭校验 |

结论：7 项有真实 HTTP handler 的操作全部由 `@RequireHighRiskStepUp` 覆盖；4 项以 `NO_REAL_HANDLER` 明示为审计事实，未用假装饰器抬高覆盖率。

## 2. 执行链

- `StepUpService.challenge()` 只在真实 MFA factor 验证成功后签发 ticket；ticket 随机 32 字节，服务端仅存摘要。
- ticket 绑定 user、role、scope、tenant、sessionKey 与 operation；短 TTL（默认 5 分钟）、单次消费，进程重启即失效。
- 校验与 `MFA_ENFORCEMENT_MODE` 解耦：`off/shadow` 下仍失败关闭；这不是商业 MFA enforce。
- 拦截器从 `x-step-up-token` 或 body `stepUpToken` 读取 ticket；无 ticket/无效/重放/过期/上下文不一致均拒绝。
- 修复 DI 注入：`StepUpService` 的可选 TTL/clock 参数改为显式 Nest token，避免运行时出现 `Nest can't resolve dependencies ... Number`；API 健康检查恢复 200。

## 3. 负向测试

`evidence/P18_TARGETED_TESTS.log` 中 `phase18-step-up.test.ts`、`phase17-p1-security.test.ts`、`mfa-enforcement.interceptor.test.ts`、`platform-review.test.ts`、`security-wiring.test.ts` 共 61 项 API 定向测试通过，覆盖：无 ticket、无效 ticket、重放、过期、跨用户/跨会话/跨租户/跨操作上下文、无认证主体、缺失服务以及装饰器绑定矩阵。

## 4. 判定

```text
STEP_UP_REAL_HANDLER_COVERAGE: PASS (7/7)
STEP_UP_DECLARED_OPERATION_AUDIT: PASS (11/11, 4 NO_REAL_HANDLER)
MFA_ENFORCE_COMMERCIAL: NOT_AUTHORIZED
SECURITY: PASS_WITH_GAPS
```
