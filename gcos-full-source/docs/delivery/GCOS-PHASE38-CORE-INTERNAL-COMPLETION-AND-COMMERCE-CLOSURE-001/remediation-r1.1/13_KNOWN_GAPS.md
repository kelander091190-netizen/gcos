# 13 — 已知缺口与边界

## 1. 支付与资金

**状态：BLOCKED / 未授权，不视为缺陷修复失败**

- 续费成功事实仍为 `INTERNAL_SIMULATION`。
- 未连接真实支付 provider。
- 未触发真实扣款、退款、结算或出款。
- 不把 sandbox/mock 或平台管理员手工事件描述为真实支付闭环。

商业化链路的服务端权威、幂等和 entitlement 已打通，但真实资金入口需另行授权和独立验收。

## 2. 完整 Nest 模块图自动化装配

`phase38-r1-1-real-module.integration.test.ts` 使用真实 PG Pool、真实事务、真实仓储和真实执行器，并执行真实持久化业务写入；但它没有通过 NestJS `TestingModule` 实例化完整 HTTP/Controller/Guard 模块图。

- PG 层与业务执行器真实性：已证明。
- 完整 Nest 模块装配自动化：待增强。
- HTTP 层 R1 20 项 E2E：已回归，见 `evidence/phase38-r1-e2e-regression*.log`。

该边界在 06 中已如实记录，未包装为已完成。

## 3. Web/root build 环境限制

- 默认 `apps/web/.next` 与 root build 触发 safe-delete `SAFE_DELETE_BULK_CONFIRM_REQUIRED`。
- 首次使用 `.next-r11-isolated` 时，编译成功但 Collecting page data 阶段出现：

```text
Error: Invariant: no direct app page entry found for /icon.svg
```

根因是旧/残留构建目录与 safe-delete 清理交互产生不一致 manifest，而不是应用源码缺少 `src/app/icon.svg`。文件 `apps/web/src/app/icon.svg` 存在且与基线字节一致。

处理方式：

- 未关闭 safe-delete。
- 未强制删除 `.next`。
- 使用全新目录 `.next-r11-clean-20261219C` 重跑真实 `next build`，真实退出码 0，92 个静态页面生成成功。
- 构建结束后 `apps/web/tsconfig.json` 已按字节恢复为基线；未留下自动插入的 include。

root 全量 build 仍被 safe-delete 在残留目录上拦截，真实退出码 1，作为环境限制记录，不伪装为 PASS。各子项目 API/Worker/Web 的真实 build 已分别记录。

## 4. 全仓格式检查

- R1.1 改动文件的 Prettier check：PASS。
- 全仓 `pnpm format:check`：EXIT 1，报告 18,448 个文件存在历史格式/换行差异。

该失败不是 R1.1 改动引入；本轮没有为满足全仓格式而重写全仓文件，避免扩大差异面。

## 5. Outbox 可靠性

**状态：PARTIAL / 未本轮证明**

R1.1 证明了：

- 同事务计量与预留确认。
- 失败事务回滚不留下已确认用量。
- 成功事实幂等键防重复。

但没有新增跨进程 outbox 重投递、死信队列、至少一次投递端到端压测。因此 `OUTBOX_RELIABILITY` 不能标为 PASS。

## 6. 生产部署

**状态：BLOCKED / 未授权**

- 未执行生产数据库迁移。
- 未部署生产环境。
- 未接入真实支付或真实身份 provider。
- `DEPLOYMENT_READINESS` 以“代码与证据就绪，但生产部署未授权”表述。

## 7. 交付审计定位

本目录交付物供 ChatGPT 做独立审计。实施方自评不替代独立审计；最终审计结论不由本文件预设。
