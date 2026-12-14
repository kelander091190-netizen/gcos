# GCOS W1-C · Public Website Renderer

## 开发授权任务书

**任务编号：** GCOS-W1-C  
**阶段：** W1-C Public Website Renderer  
**授权范围：** 公开网站访问端、公开数据读取 API、正式渲染与安全验证  
**执行方式：** 先检查现有实现，再直接开发；不得擅自扩大范围。

---

## 一、项目基线

当前已完成并验收：

- W0：Website Builder 架构设计。
- W1-A：Website 后端、Draft、Version、Release、Publish、Unpublish、Rollback。
- W1-B：可视化编辑器、16 种 Block、自动保存、主题编辑、发布操作。

当前 Git 基线：

- Branch：`main`
- HEAD：`2f77f09c831cbd5c2ada219affc148d312ca199a`
- 历史 Tag：10 个。
- 当前 W1-A、W1-B 工作尚未 Commit。
- 不得擅自提交、打 Tag、Push 或重写 Git 历史。

W1-C 必须在现有代码基础上增量开发，不得重建已经完成的功能。

## 二、核心开发目标

实现公开网站路由：

`/w/{slug}`

访客无需登录即可访问商户已经发布的网站。

必须满足：

1. 只能读取已发布的 Website Release。
2. 不能读取 Draft。
3. 不能读取未发布内容。
4. 使用 W1-B 已有的 BlockRenderer。
5. 正确渲染真实商品、服务、图片和主题。
6. 支持桌面端、平板端、手机端。
7. Unpublish 后公开网站不能继续展示旧内容。
8. Rollback 后公开网站展示回滚后的 Release。
9. 不允许跨 Tenant 数据泄漏。

## 三、公开访问架构

必须遵守现有 GCOS 架构：

- Next.js 15：仅负责页面展示。
- NestJS：唯一业务 API。
- PostgreSQL：通过 NestJS 业务服务访问。
- 不允许 Next.js 直接访问数据库。
- 不允许公开页面绕过 NestJS 查询业务数据。
- 不允许使用超级用户或绕过 RLS 的方式提供公开业务数据。

公开访问链路：

访客浏览器  
→ Next.js `/w/[slug]`  
→ NestJS Public Website API  
→ 查询 `public_website_index`  
→ 验证当前发布状态与 Release  
→ 安全读取已发布内容  
→ 返回经过过滤的公开数据  
→ Next.js 使用正式 BlockRenderer 渲染。

### 公开 API 要求

请先检查现有 API 和数据结构，再确定最小必要接口。

建议公开读取接口：

`GET /public/websites/:slug`

接口必须：

- 只返回已发布网站。
- 只返回当前有效 Release。
- 不返回 Draft、内部 Version 管理信息或敏感 Tenant 信息。
- 不返回内部数据库字段和管理接口数据。
- 不返回支付配置、商户私密资料、文件内部路径。
- 对不存在、未发布、已取消发布的网站统一采用安全的公开响应策略。
- 对无效或异常数据 fail-closed。

公开索引 `public_website_index` 只能作为公开入口和最小元数据索引，不能因此扩大其他业务表的公开读取权限。

不得通过直接公开查询该表的方式获得商品、文件或商户内部数据。

## 四、Release 与 Block 渲染

### 1. Release

公开网站必须读取：

`public_website_index.current_release_id`

并验证对应 Release 属于目标 Website 和 Tenant。

不得使用最新 Draft 替代 Release。

不得通过猜测 ID、修改 URL 或构造请求读取其他商户的网站内容。

### 2. BlockRenderer

必须复用 W1-B 正式代码中的 BlockRenderer 和 Block Registry。

禁止另写一个仅供公开页面使用的简化 Mock Renderer。

16 种 Block 必须逐一验证：

- Header
- Footer
- Hero
- Text
- Image
- Button
- Divider
- Container
- Social Links
- Product List
- Product Card
- Service List
- Portfolio Gallery
- FAQ
- Contact
- Announcement

对不合法、未知或不完整的 Block：

- 不执行任意 HTML、JavaScript。
- 不执行不安全 URL。
- 不允许未授权属性进入渲染。
- 采用安全跳过或占位显示。
- 不得导致整个网站崩溃。

### 3. 商品与服务

商品区块必须读取真实 GCOS 商品数据。

必须验证：

- 商品属于当前 Website 对应的商户。
- 商品属于正确的 Store。
- 商品状态符合公开展示条件。
- 商品价格来自正式商品数据。
- 货币和金额格式正确。
- 不允许使用编辑器中的虚构价格或客户端传入价格。

不得在 Website Release 中保存一份可被客户端伪造的商品价格作为真实价格来源。

商品状态发生变化后，公开端不得继续展示不符合公开条件的商品。

服务区块按照现有 Block 数据结构渲染，不得擅自创造不存在的服务交易功能。

## 五、图片和文件公开安全

必须完成 W1-B 中此前因 MinIO 环境问题未完成的图片像素级验证。

要求：

1. 仅允许展示已发布内容实际引用的图片。
2. 文件必须属于对应 Tenant。
3. 文件状态必须为 available。
4. 扫描状态必须为 clean。
5. 不允许展示 pending、blocked、infected 或其他不合格文件。
6. 不得将私有 MinIO 地址或内部对象路径暴露给浏览器。
7. 公开图片读取必须经过服务端授权判断。
8. 不允许因为图片 URL 可访问而绕过文件状态检查。

如果需要公开图片访问机制，应设计最小权限的公开访问方式，并确保只能访问已发布网站引用的合格图片。

不得直接把现有商户私有文件下载接口改成匿名接口。

如果 MinIO 环境无法恢复，必须如实报告阻塞原因，不得用假图片、Mock URL 或占位图冒充真实图片验收通过。

## 六、Next.js 公开页面

新增正式路由：

`apps/web/src/app/w/[slug]/page.tsx`

实际文件路径可根据当前项目结构调整，但必须使用 Next.js App Router。

要求：

- 无需登录即可访问。
- 不显示商户后台导航。
- 不显示编辑器控件。
- 不显示内部 ID、调试信息和管理操作。
- 正确展示 Website Theme。
- 正确展示 16 种 Block。
- 页面加载失败时显示合理错误页面。
- 不得将 API 内部错误、SQL 错误或堆栈暴露给访客。

公开网站不能依赖用户已经登录 GCOS。

## 七、响应式验收

必须使用真实浏览器验证公开网站。

至少覆盖以下视口：

| 设备类型 | 宽度     |
| ---- | ------ |
| 小屏手机 | 320px  |
| 手机   | 375px  |
| 大屏手机 | 430px  |
| 平板   | 768px  |
| 小型桌面 | 1024px |
| 桌面   | 1440px |
| 大屏桌面 | 1920px |

检查：

- 页面没有横向溢出。
- 图片比例正常。
- 商品卡片布局正常。
- 长标题和长文本正常换行。
- 按钮可以点击。
- Block 之间没有异常重叠。
- 主题样式正常。
- 不同屏幕尺寸下内容一致。

必须验证真实浏览器页面，不得仅以 CSS 或单元测试代替。

## 八、发布状态与缓存

这是本阶段的重点。

必须验证以下场景：

| 操作            | 公开页面预期         |
| ------------- | -------------- |
| 从未发布          | 不可访问           |
| 首次发布          | 显示当前 Release   |
| 再次发布          | 显示最新 Release   |
| 修改 Draft 但不发布 | 继续显示旧 Release  |
| Unpublish     | 不再公开展示         |
| Rollback      | 显示回滚后的 Release |
| 无效 Release    | Fail-closed    |
| 删除或失效商品       | 不展示不符合条件的商品    |

缓存策略必须确保 Unpublish 和 Rollback 不会被旧缓存长期阻挡。

W1-C 优先采用简单、安全、可验证的缓存策略。必要时使用 `no-store` 或等效方式。

不要为了性能提前引入复杂 CDN、边缘缓存或缓存集群。

## 九、测试要求

必须包含：

### A. 后端 API 测试

- 已发布网站可读取。
- 未发布网站不可读取。
- Draft 不可读取。
- 错误 Release 不可读取。
- Release 与 Website 不匹配时拒绝。
- 跨 Tenant 数据不可读取。
- 商品数据符合公开条件。
- 文件状态不合格时拒绝。
- 未授权文件不能通过公开接口访问。

### B. 前端测试

- `/w/{slug}` 正常渲染。
- 16 种 Block 均有实际渲染路径。
- 未知 Block 安全处理。
- API 异常时合理降级。
- 不依赖登录 Session。

### C. 真实浏览器测试

必须使用正式 Next.js 页面、正式 NestJS API、真实 PostgreSQL 测试数据库。

至少验证：

1. 商户注册。
2. 创建 Store。
3. 创建商品。
4. 创建 Website。
5. 添加 Block。
6. 保存 Draft。
7. 发布。
8. 匿名浏览器访问 `/w/{slug}`。
9. 验证真实商品与价格。
10. 修改 Draft 但不发布，验证访客仍看到旧内容。
11. 再次发布，验证访客看到新内容。
12. Unpublish，验证访客不能继续看到旧网站。
13. Rollback，验证访客看到回滚版本。
14. 双 Tenant 隔离。
15. 16 种 Block 的实际页面渲染。
16. MinIO 真实图片像素级渲染。

不得通过临时测试程序、Mock API、伪造数据库数据或独立测试 Renderer 冒充正式功能完成。

## 十、范围限制

本阶段明确不做：

- W2 模板市场。
- W3 自由拖拽编辑器。
- 多页面网站。
- 自定义域名。
- 子域名。
- SEO 高级功能。
- 订阅与套餐收费。
- 广告系统。
- 真实支付。
- 支付分账。
- 商户提现。
- 任意 HTML 或 JavaScript 执行。
- 大规模重构现有 Website 模块。

不得修改：

- M0 冻结架构文件。
- PRD v2.2。
- W0 已验收设计文档。
- M1-A.1 已关闭内容。
- M1-A.2 状态与相关冻结内容。
- W1-A/W1-B 已验收逻辑，除非是实现 W1-C 必需的最小兼容调整。

### Migration 限制

优先不新增 Migration。

如果确实需要修改数据库结构：

1. 先停止相关数据库变更。
2. 说明现有结构为什么无法实现需求。
3. 给出最小变更方案。
4. 报告影响范围。
5. 等待创始人单独授权后才能创建或应用 Migration。

未经授权不得执行数据库结构变更。

## 十一、Git 与证据保护

- 不 Commit。
- 不 Tag。
- 不 Push。
- 不 Reset。
- 不 Rebase。
- 不删除历史验收证据。
- 不覆盖已有交付报告。
- 不清理未知文件。
- 不擅自恢复或重置其他工作。

必须保留 W1-A、W1-B 当前所有工作。

## 十二、最终交付报告

完成后直接提交一份完整交付报告，至少包括：

1. 实际新增和修改的文件。
2. 新增 API 及其职责。
3. 公开读取的数据边界。
4. Release 读取和校验逻辑。
5. 16 种 Block 渲染结果。
6. 商品真实数据验证。
7. MinIO 图片验证结果。
8. 七种视口的浏览器测试结果。
9. Publish、Unpublish、Rollback 测试结果。
10. 双 Tenant 隔离结果。
11. 自动化测试结果及跳过项。
12. Typecheck、Lint、Build、Baseline 结果。
13. Git 状态和变更文件清单。
14. 尚未解决的问题及风险。

每项必须标注：

- PASS
- FAIL
- SKIPPED
- BLOCKED

不能将 SKIPPED 或 BLOCKED 写成 PASS。

**本任务完成后只提交交付报告，不要自行宣布创始人验收通过。**

---

## 最终目标

W1-C 完成后，GCOS 必须第一次具备完整的：

**商户创建网站 → 编辑网站 → 发布网站 → 全球访客匿名访问网站 → 查看真实商品与服务**

这是 GCOS Website Builder 从后台编辑工具走向真实商户产品的关键阶段。
