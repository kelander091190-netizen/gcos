# Phase 13 Security Scan Evidence

## 1. 冻结守卫与敏感信息扫描

脚本：`runtime/P13_FROZEN_AND_SECRETS.py`  
证据：`runtime/P13_FROZEN_AND_SECRETS.evidence.json`  
期望：两个冻结守卫哈希匹配；生产源码敏感信息扫描 0 hit。

## 2. 安全回归

脚本：`runtime/P13_SECURITY_REGRESSION.py`  
证据：`runtime/P13_SECURITY_REGRESSION.evidence.json`  
数据库：隔离 PG16 `gcos_phase8_e2e_pg16_rt_001`。  
覆盖：gcos_app 非 superuser/非 BYPASSRLS、平台权限边界、MFA 恢复请求、Ops 幂等、Outbox 状态/租约、RLS。

## 3. 冻结边界

未修改：`packages/contracts/src/payment-state-machine.ts`、`payment.ts`、`webhook.ts`、`amount.ts`、Checkout、Refund R2、FeeLine、Financial Ledger、0006/0013/0014/finalize、0030–0035、两个冻结守卫、M0 baseline 21 files。

## 4. 结果

`runtime/P13_FROZEN_AND_SECRETS.evidence.json`：`result=PASS`，冻结守卫 2/2 hash 匹配（`session.guard.ts` `ae4ce7cd…`、`platform.guard.ts` `1f2cf6c2…`）；8 个源码/脚本目录共 564 文件敏感信息扫描 `hits=[]`。

`runtime/P13_SECURITY_REGRESSION.evidence.json`：`result=PASS`，15/15 checks PASS、0 failed；覆盖 gcos_app 非 superuser/非 BYPASSRLS、平台权限边界、MFA 恢复请求、Ops 幂等、Outbox 状态/租约与 RLS。

`SECURITY_REGRESSION=0`。E2E 运行态新增端点未认证访问全部 401（`P13_RUNTIME_SMOKE.evidence.json`）。结论：`SECURITY_SCAN: PASS_WITH_GAPS`——未进行生产渗透测试、真实 KYC/KYC 资料核验或真实 Provider 密钥验证。
