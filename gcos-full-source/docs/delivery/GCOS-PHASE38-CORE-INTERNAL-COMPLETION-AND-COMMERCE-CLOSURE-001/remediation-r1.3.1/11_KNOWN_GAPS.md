# 11 — 已知缺口与边界说明

## 1. 不在本轮范围

- 未执行任何生产迁移；0074 仅在隔离 PG16 容器演练。
- 未部署生产、未合并 PR、未修改 `main`、未强推、未重写历史。
- 真实外部支付渠道与生产发布不在本轮内部闭环范围。

## 2. 迁移账本

- 0074 有意未注册进冻结的迁移账本，作为隔离修复迁移交付；账本核验仍为 54 files PASS。
- 冻结的 0072 与已交付的 0073 未做任何修改。

## 3. Down 迁移的安全状态

0073 Down 与 0074 Down 恢复的是 pre-R1.3/pre-R1.3.1 的权限状态，其中 confirm/release 恢复为 `SECURITY INVOKER` 会重现商户权限冲突。这是有意设计，仅用于隔离回滚演练，**不得描述为安全生产状态**。生产环境只应保留 Up/Re-Up 后的状态。

## 4. 全仓测试的 skipped 用例

`apps/api` 全仓 `pnpm test` 有 22 skipped 测试文件 / 220 skipped 用例，为仓库既有的环境变量门控用例。R1.3.1 核心新增测试与保护性回归已显式设置门控变量后运行且无 SKIP。全仓 skipped 不计入本轮 PASS，也不作为本轮失败。

## 5. Web lint 既有 warning

9 个 `@typescript-eslint/no-unused-vars` warning 为既有 Web 页面未使用导入，与 R1.3.1 无关，0 error。未清理以免扩大变更范围。

## 6. 构建产物噪声

`apps/web/next-env.d.ts` 与 `apps/web/tsconfig.json` 在 Web build 时因 `NEXT_DIST_DIR` 不同被自动改写，已从备份恢复，不进入源码变更清单。

## 7. 待 ChatGPT 独立审计

按任务书要求，推送并核对远端 HEAD 后停止执行，等待 ChatGPT 通过 GitHub 独立审计。审计前不再追加变更。
