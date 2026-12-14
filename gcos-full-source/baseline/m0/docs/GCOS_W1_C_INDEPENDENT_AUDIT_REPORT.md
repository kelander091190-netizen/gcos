# GCOS W1-C · P3 遗留问题最小修复任务

**任务编号：** GCOS-W1-C-CLOSEOUT  
**任务性质：** 已验收阶段的最小收尾  
**当前验收状态：** ACCEPT WITH CONDITIONS

## 一、任务目标

仅处理 W1-C 独立审计发现的两个文档和代码问题：

- P3-1：公开数据 API 缺少显式 Cache-Control: no-store。
- P3-2：交付报告中的 API 测试数量记载错误。

MinIO 和 ClamAV 环境缺口不在本次修复范围内，只记录为生产环境上线前强制复验事项。

## 二、基线保护

当前基线：

- Branch：main
- HEAD：`2f77f09c831cbd5c2ada219affc148d312ca199a`
- 历史 Tag：10 个
- Migration：0011、0012
- W1-A/W1-B/W1-C 均尚未正式归档。

不得修改 M0、PRD v2.2、W0、M1-A.1、M1-A.2。

## 三、P3-1 最小修复

目标文件：

`apps/api/src/website/public-website.controller.ts`

要求：

1. 检查当前公开数据 GET Controller。
2. 为 `GET /public/websites/:slug` 显式设置：

   `Cache-Control: no-store`
3. 使用项目当前 NestJS 响应处理方式，不要破坏现有统一响应结构。
4. 不改变公开 API 返回的数据结构。
5. 不改变图片代理现有缓存策略。
6. 不修改 PublicWebsiteService 的业务逻辑。
7. 不增加新的缓存系统。

必须新增或调整测试，验证真实 HTTP 响应头确实包含 `Cache-Control: no-store`。

同时确认：

- 匿名访问仍然正常。
- 不存在的网站仍然 fail-closed。
- 已发布网站仍然正常返回。
- Unpublish 和 Rollback 行为不受影响。

## 四、P3-2 文档修正

目标文件：

`docs/GCOS_WEBSITE_BUILDER_W1_C_DELIVERY_REPORT.md`

将 W1-C API 测试数量从 14 项更正为实际 15 项。

不得借此重写报告，不得覆盖独立审计报告。

保留 MinIO BLOCKED 和 ClamAV SKIPPED 的原始说明。

## 五、MinIO 与 ClamAV 遗留事项

不进行模拟修复，不修改测试夹具来制造 PASS。

在现有文档中明确保留：

- 真实 MinIO 服务端验证：BLOCKED。
- 真实 ClamAV 扫描：SKIPPED。
- 两项均为生产环境启用前强制复验事项。

不得将其标记为已完成。

## 六、测试要求

至少执行：

- 新增的 Cache-Control HTTP 测试。
- W1-C API 测试。
- Website 相关 API 测试。
- Web 测试。
- API Typecheck。
- Web Typecheck。
- Lint。
- Build。
- `verify:baseline`。

如果全量测试因为既有 scan-core 无测试文件问题退出非零，必须如实记录，不得修改该基线问题。

## 七、Git 限制

本任务不授权：

- Commit。
- Tag。
- Push。
- Reset。
- Rebase。
- Migration。
- 任何数据库结构变更。

保留 W1-A/W1-B/W1-C 所有现有工作和证据。

## 八、最终交付

输出简洁的收尾报告，列明：

1. 修改文件。
2. P3-1 修复前后 HTTP 响应头。
3. Cache-Control 测试结果。
4. P3-2 文档修正位置。
5. 所有测试结果。
6. MinIO 和 ClamAV 遗留事项。
7. Git HEAD、Tag 和工作区状态。
8. 是否存在意外修改。

完成后停止，等待创始人复核。

**不得自行 Commit、Tag 或宣布 W1-C 完全关闭。**


## 十、问题清单（按严重级别）

| 级别 | 编号 | 问题 | 证据 | 建议 |
|---|---|---|---|---|
| P0 | — | 无 | — | — |
| P1 | — | 无 | — | — |
| P2 | — | 无 | — | — |
| P3 | P3-1 | 公开数据端点 `get()` 未显式 `Cache-Control: no-store`，与注释不符（实测响应带 ETag、无 no-store） | `public-website.controller.ts:26-30`；`curl -D` 响应头 | 在该方法显式设置 no-store，防止未来共享缓存导致陈旧内容 |
| P3 | P3-2 | 交付报告写「W1-C API 14 项」，实际为 15 项 | 交付报告 vs 实跑 `15 passed` | 更正报告数字 |
| P3 | P3-3 | 图片代理与扫描验证依赖环境替代（S3 shim + 夹具 clean），非真实 MinIO/ClamAV | 第九节 | 上线前在真实 MinIO+ClamAV 环境复验， keeping BLOCKED/SKIPPED 标注 |

---

## 十一、最终推荐

**ACCEPT WITH CONDITIONS（有条件接受）**。

理由：W1-C 在正式代码中完整实现了公开网站读取链路，公开数据最小化、Tenant/RLS/Release 隔离、商品真实数据、图片代理权限与缓存与发布状态均通过独立核验，未发现 P0/P1/P2 级问题，Git 与冻结文件约束得到遵守。接受的前提是完成以下条件后再进入生产：

1. 在具备**真实 MinIO** 的环境复验图片代理完整链路（当前 BLOCKED）。
2. 在具备**真实 ClamAV** 的环境复验扫描→clean→公开的完整流程（当前 SKIPPED）。
3. 落实 P3-1（数据端点显式 no-store）与 P3-2（报告测试数更正）。

**审计人员仅提交本独立报告，未修复任何问题，也不宣布创始人验收通过。**
