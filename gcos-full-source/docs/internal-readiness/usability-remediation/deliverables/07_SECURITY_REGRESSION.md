# 安全回归报告

## 冻结文件守卫（哈希未变）

```
session.guard.ts          ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de
platform.guard.ts         1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81
payment-state-machine.ts  b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9
```

日志：`FINAL_TYPECHECK_RERUN.log` 尾部 sha256sum 输出、`FINAL_BASELINE.log`。

## 敏感信息扫描

```
范围：apps/web/src, apps/api/src, packages, scripts
模式：桌面预览专用口令字面量 + 两个虚构演示邮箱域（具体值只在桌面 START_PREVIEW.bat，不写入本报告）
结果：0 hit
```

虚构演示账号仅存于桌面预览副本（`START_PREVIEW.bat` 环境变量与 `演示账号.txt`），正式工作区源码与桌面源码包中无账号口令。baseline 冻结文档中的历史口令记录受 SHA-256 冻结校验保护，未修改。

## 权限与租户

- 前端商户菜单按三角色 UX 过滤（单测 4/4），服务端 `MerchantRoleGuard` 每请求从 DB 重读、fail-closed。
- 平台 `platform-shell.tsx` 逐项 permission 过滤；`PlatformGuard` SECURITY DEFINER。
- E2E 41/41 含跨租户商品访问拒绝、平台 users/roles/settings 权限门、owner-only 用户管理拒绝（`FR_DEMO_all.evidence.json`）。

## 其他安全语义

- worker `OPS_OUTBOX_PERSISTENCE` 非法值 fail-closed，不再静默伪装持久化（单测 3/3）。
- 未改支付状态机、intent 白名单、退款语义、冻结 finalize 签名。
- 未执行生产 DB 写、真实 Provider、真实资金、生产 MFA enforce、生产部署。

`SECURITY_REGRESSION: PASS`。
