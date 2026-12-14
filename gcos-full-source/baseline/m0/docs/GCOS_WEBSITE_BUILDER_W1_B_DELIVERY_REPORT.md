# GCOS Website Builder W1-B — 商户端可视化编辑器交付报告

**任务编号：** GCOS-WEBSITE-W1-B
**阶段：** Website Builder / W1-B
**性质：** 正式开发（仅本地，未 Commit / Tag / Push）
**前置：** W0、W1-A 已验收关闭（本次在其未归档工作区基础上继续开发）

---

## 1. 编辑器功能完成情况

已实现独立三栏编辑器，路由 `/dashboard/website`，全程无需商户编写代码 / HTML / CSS / JSON。

| 目标 | 状态 |
|---|---|
| 登录商户后台 → 进入 Website Builder | PASS（"店铺装修"导航由 locked 改为真实链接） |
| 创建 / 打开自己的网站 | PASS（无网站时显示 setup 表单） |
| 从区块库添加内容 | PASS（16 种分类展示） |
| 修改区块内容与样式 | PASS（右侧动态属性面板） |
| 调整区块顺序 / 删除 / 复制 | PASS（受控上移/下移，无自由画布） |
| 选择真实商品并展示 | PASS（真实 Product API） |
| 设置网站整体主题 | PASS（CSS Variables + 3 套预设） |
| 桌面 / 平板 / 移动预览 | PASS（仅改变视口，不改数据） |
| 保存草稿 | PASS（防抖自动保存） |
| 预览完整网站 | PASS（复用同一 BlockRenderer） |
| 发布 / 取消发布 | PASS（发布前检查 + 二次确认） |

新增文件：
- 页面：`apps/web/src/app/dashboard/website/page.tsx`
- 组件（9 个）：`apps/web/src/components/website-editor/` 下 `website-editor / use-editor / block-library / block-renderer / properties-panel / pickers / editor-toolbar / preview-modal / publish-dialog`
- 库：`website-blocks.ts`、`website-api.ts`、`website-theme.ts`、`autosave-queue.ts`（+ 3 个测试）
- 修改：`merchant-shell.tsx`、`dashboard/page.tsx`、`globals.css`

## 2. 16 种 Block 的实际编辑能力

全部 16 种 Block 均可通过左侧库添加、选中、在右侧面板编辑、即时预览、保存。浏览器实测：一次性连续添加 16 种，全部成功落库（服务端确认 16 个不同类型）。

| 分类 | Block |
|---|---|
| 基础内容 | Header / Hero / Text / Image / Button / Divider / Container |
| 商业内容 | Product List / Product Card / Service List / Portfolio Gallery |
| 社交互动 | Social Links / FAQ / Contact / Announcement |
| 页面结构 | Footer |

属性字段按类型动态渲染（标题 / 正文 / 图片 / 按钮 / 社交链接 / 商品选择 / 数量 / 布局 / 背景 / 间距 / 对齐 / 字体颜色），**无通用 JSON 输入框**。未选择的引用字段允许空占位并正常保存（见 §5 product_card 兼容性修复）。所有表单前端基本校验 + 后端 Block Registry 二次校验。

## 3. 商品与文件真实 API 对接

- **商品选择器**：对接真实 `/products` API，搜索可用，显示真实名称 / 图片 / 真实价格（¥10/20/30 CNY）/ 币种 / 在售状态；Block 只存真实 Product ID，前端不提供价格输入。实测搜索"真实商品2"正确过滤；商品下架后画布跳过并显示空状态，无伪造价格。
- **图片选择器**：复用现有 `/files` API + 授权临时 `download-url`，仅列出当前 Tenant 且 `available + clean + image/*` 的文件；只存 `file_object.id`。实测选中后服务端草稿仅含合法 `fileId`，**无 object_key / minio 私有地址**。
- **Tenant 隔离**：商品 / 文件均由服务端 Session 派生 tenant，客户端无法指定；跨租户引用由后端校验拒绝（P3-4 集成测试覆盖）。

## 4. 自动保存与并发处理

- 防抖自动保存，状态机完整：Saving / Saved / 未保存修改 / 保存失败 + 手动重试。
- **并发防覆盖**：抽出可测的 `autosave-queue.ts`——串行化保存链 + pending 版本号，只有最新版本发出请求，旧请求响应被丢弃；实测快速连续添加 16 块全部落库（修复了闭包读旧 `blocks` 的 bug）。
- 失败保留本地内容，不假装保存成功。
- 刷新后从服务端读回最新草稿，并为无 id 的服务端 block 补齐稳定客户端 id（`hydrateBlocks`），保证可继续编辑。
- 轻量本地 Undo / Redo（添加 / 删除 / 属性 / 排序 / 主题），实测撤销生效；redo 在产生新编辑后正确禁用，无伪装按钮。

## 5. P3-3 / P3-4 处理结果

- **P3-3（Block 属性白名单规范化）**：后端 `block-registry.ts` 新增 `normalizeBlocks`，仅保留各类型白名单字段，剥离 `price` / `amount_minor` / `innerHTML` / 任意属性；危险 HTML/JS 值在规范化前仍被拒绝。实测存储草稿无注入字段。兼容修复：`product_card` 的 `productId` 改为可选（未选商品时作为占位可保存，公开渲染跳过），解决空占位无法保存的问题，不破坏 W0 契约。
- **P3-4（发布时重新验证文件引用）**：`website.service.ts` `publish()` 在发布前重新收集全部 fileRefs，逐一校验 tenant 归属 / 文件状态 / 扫描状态，无效引用产生 Warning（不阻断，公开渲染跳过），不暴露私有 URL。服务端校验，非仅前端。
- 两者均配套测试，未修改历史 Migration 0011 / 0012。

## 6. 发布流程验证

- 发布前检查：有效首页 / Block 合法 / 商品有效 / 图片有效 / 无未保存 / Warning 区分。
- 确认界面区分：阻断错误（不可发布）/ 警告（可发布需知悉）/ 正常（直接发布）。
- 发布成功：显示 `/w/{slug}` + 复制链接，并**明确标注"由 W1-C 上线，当前尚未开放"**，不伪装成可访问成品站。
- 取消发布：二次确认（"保留发布"不误执行；"确认取消发布"生效）。
- 后端一致性实测：发布后 `status=published`、`current_release_id` 已设、1 个 release、公开索引 `is_public=true`；取消发布后 `status=unpublished`、索引 0 行。

## 7. 浏览器测试证据

真实浏览器 + 真实 API（gcos_dev），非静态 mock：
- 注册真实商户 + 建店 + 3 个真实商品（API）；浏览器登录 → 建站 → 三栏编辑器。
- 16 种 Block 连续添加全部落库、商品选择/搜索/失效跳过、图片选择与只存 ID、设备切换（100%/768px/390px）、主题即时更新、撤销、预览复用真实渲染器、发布/取消发布全流程。
- 证据：`screenshots/w1b/editor-initial.png`、`editor-full-16blocks.png`、`browser-acceptance.log`。
- 注：会话中断期间 Docker 容器丢失，已重建容器并重放全部 12 个 migration，测试数据库恢复到干净基线。

## 8. 自动化测试数量及 Skipped 项

| 包 | 结果 |
|---|---|
| API（RUN_DB_TESTS=1，重建 DB 后） | 10 文件通过 / 4 跳过；**84 passed / 75 skipped / 159** |
| Web | 9 文件 / **88 passed** |
| Worker | 1 文件 / **1 passed** |
| Shared | 2 文件 / **5 passed** |
| Contracts | 4 文件 / **40 passed** |
| scan-core | **无测试文件**（基线固有，`--passWithNoTests` 确认），非本次引入 |

Skipped 均为既有门禁套件（platform / order / files / clamav-timeout，需 RUN_S3_TESTS / RUN_SCAN_TESTS），如实标注，未冒充 Passed。全量 `pnpm test` 退出码 1 由 scan-core 无测试文件导致，与本轮无关；分包运行已给出真实数字。

> 说明：首次分包统计时 API 出现 37 个失败，全部为 `connect ECONNREFUSED 127.0.0.1:5432`——Docker 容器在会话中断期间丢失导致；重建容器并重放 migration 后重跑，全部通过。非代码回归。

## 9. Typecheck / Lint / Build / Baseline

全量 `pnpm typecheck` / `pnpm lint` / `pnpm build` / `pnpm verify:baseline` 退出码均为 **0**：
- typecheck：所有 workspace Done
- lint：所有 workspace Done（修复了 no-unused-expressions / no-inner-declarations / eslint 注释规则问题）
- build：所有 workspace Done，`/dashboard/website` 构建成功（13.6 kB）
- verify:baseline：**PASS，21 个基线文件校验 OK**

## 10. Git HEAD 与工作区状态

- HEAD：`2f77f09c831cbd5c2ada219affc148d312ca199a`（**未变**）
- Tag：10 个（**未变**）；无 remote；**未 Commit / Tag / Push / Reset / Rebase**
- 工作区：W1-A 既有改动 + 本次 W1-B 新增编辑器文件均在未跟踪/修改状态，**未清理历史证据**，未修改 M0 / PRD v2.2 / W0 / 0011 / 0012。

---

完成后停止，等待创始人验收。
