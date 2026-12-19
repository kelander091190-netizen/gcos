# 测试结果汇总

## 备份

`GCOS_BACKUP_20261211_025935`：56,307 文件 / 9,726,936,639 bytes / CRC PASS / 恢复样本 12/12 PASS / 3 份历史备份全部保留（--no-prune）。已知缺失源 `GCOS-Win11一键启动包` 如实记录。

另：先前一次启动的备份 `GCOS_BACKUP_20261211_023253` 被中断，未完成发布；其暂存目录 `<BACKUP_ROOT>/.staging/GCOS_BACKUP_20261211_023253`（约 2.1 GB）仍保留，未计入索引、未作为任何验收证据，也未删除。索引中只有上述 3 份 PASS 备份。

## Web（新版 UI）

```text
typecheck              PASS (exit 0)
lint                   0 errors / 38 warnings（上游 UI 未使用变量；未删断言）
vitest                 3 passed / 0 failed（新增集成不变量测试）
next build             PASS（.next_newui3，API_UPSTREAM=3102，DEMO_MODE=false）
```

## API（后端未改业务逻辑）

```text
vitest full            1121 passed / 0 failed / 107 skipped (1228)
                       1 个测试文件 FAIL：cart.postgres.integration.test.ts 冻结库名断言
                       （期望 gcos_mvp05_s2_test，实测 gcos_full_mig_verify_008），
                       未修改该断言，非真实断言失败
```

为兼容新版 UI 路由组与页面内容，适配 2 个静态守卫测试（reporting 路径改为 `platform/(console)/reports`，settlement 去掉新 UI 不存在的客户端文件并保留资金语义）；同时在结算页补齐七状态观察卡与报表 Mock 警示标识。静态测试 15/15 PASS。

## 门禁与冻结

baseline 21/21 PASS；migration ledger 54/54 PASS；冻结三哈希未变；无 migration Up/Down；无生产 DB/Provider/资金/身份操作。

## 浏览器

Edge headless 桌面 1440×900 + 移动 390×844： merchant 登录 201→`/dashboard`，platform 登录 201→`/platform`；最终 646 条 `/api/v1` 请求 0 个 4xx/5xx。截图 15 张 + 原版对照 1 张。

## 未执行/阻断

- W3 D2 全矩阵、所有按钮逐项点击、平台移动端截图：未执行。
- MinIO/ClamAV、0043/0044/0046、真实 Provider/资金/生产身份：BLOCKED。
- 旧 UI 的 269 项单测随源码替换归档，不再作为新版 UI 通过证据；新 UI 测试仅 3 项，覆盖不足如实记录。
