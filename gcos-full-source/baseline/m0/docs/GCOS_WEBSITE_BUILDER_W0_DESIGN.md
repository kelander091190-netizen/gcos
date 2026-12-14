# GCOS Website Builder — W1-A 后端与发布基础设施开发授权书

**任务编号：** GCOS-WEBSITE-W1-A  
**阶段：** Website Builder / W1-A  
**任务性质：** 正式开发授权  
**授权范围：** 数据库、Migration、NestJS API、RLS、草稿与发布机制、自动化测试  
**Git 授权：** 仅允许本地开发和验证；不授权 Commit、Tag、Push。

---

## 一、任务目标

依据已经验收关闭的：

`docs/GCOS_WEBSITE_BUILDER_W0_DESIGN.md`

实现 Website Builder 第一阶段后端基础设施。

本轮完成后，系统应当具备：

1. 商户可以创建和管理自己的网站。
2. 商户可以创建网站页面并保存草稿。
3. 网站内容使用统一的 Block 数据结构。
4. 系统能够生成不可变的网站版本快照。
5. 系统能够将多个页面版本组合成一个完整 Website Release。
6. 商户可以发布、取消发布和回滚网站。
7. 发布失败时，原有线上版本必须保持可用。
8. 所有商户数据必须具备严格的 Tenant 隔离。
9. 公共网站索引只能暴露必要的公开元数据。
10. 商品区块必须关联真实 GCOS 商品，不能使用虚构商品或价格。

**本轮不开发前端编辑器，不开发公共网站展示页面。**

---

## 二、开发前检查

开工前必须完成以下检查：

1. 确认当前分支、HEAD、Git 状态。
2. 预期基线 HEAD：

   `2f77f09c831cbd5c2ada219affc148d312ca199a`
3. 如果 HEAD 与预期不一致，先报告差异，不得擅自 Reset、Rebase 或切换分支。
4. 检查现有 Migration 编号，确认实际最新 Migration，禁止覆盖或重用编号。
5. 阅读 W0 设计文档，并检查相关现有代码：
   - Tenant / Membership / Session
   - RLS 与 `withTenant`
   - Store / Product
   - `public_store_index`
   - `file_object` / MinIO
   - NestJS Module、DTO、Service、Controller 的现有规范
6. 确认现有模块接口和数据库实际结构，不要根据旧报告猜测实现。
7. 保留全部未跟踪历史证据文件，不得清理、移动、覆盖或删除。

如果发现 W0 与现有代码存在实质冲突，停止冲突部分并报告，不得自行修改 W0 来迁就代码。

---

## 三、数据库实现

依据 W0 设计，建立 Website Builder 所需的数据结构。

至少覆盖以下实体：

- `website`
- `website_page`
- `website_theme`
- `website_version`
- `website_release`
- `website_publish`
- `public_website_index`

具体字段、约束和关系以 W0 已确定的设计为准。

### 3.1 核心数据语义

必须保持以下语义：

**Website**

- 归属于 Tenant。
- W1 阶段一个 Tenant 只能拥有一个 Primary Website。
- 使用唯一约束保障，而不是仅依赖应用层判断。
- 数据模型不得设计成 Website 必须是 Store 的一个字段。
- Website 与 Store 保持独立关系。

**Website Page**

- 页面归属于 Website。
- W1 仅提供单页面 Link-tree 编辑能力。
- 底层数据模型保留未来多页面扩展能力。

**Website Version**

- 以页面为单位保存版本。
- 每个版本保存完整的页面 Blocks 和 Theme Tokens 快照。
- 发布后版本不可修改。
- 必须具备数据库层不可变保护，不得只依赖前端或 Service 判断。

**Website Release**

- Release 代表一次完整的网站发布快照。
- `pages` 使用 JSONB 保存页面与版本映射，结构遵循 W0：

  `[{page_id, version_id}]`
- 同时保存完整的 `theme_snapshot`。
- Release 创建后不可被修改。

**Website Publish**

- 使用 `current_release_id` 和 `previous_release_id` 管理当前发布版本与上一发布版本。
- 不得重新引入旧设计中的 `current_version_id`、`previous_version_id` 语义。

**Public Website Index**

- 不存储完整商户业务数据。
- 只保存公共访问所需的最小元数据。
- 包含当前发布 Release 的必要引用。
- 不允许公开访问未发布的草稿。

### 3.2 RLS 与 Tenant 隔离

所有商户业务数据表必须：

- ENABLE ROW LEVEL SECURITY。
- FORCE ROW LEVEL SECURITY。
- 继续使用现有 Tenant Session / Membership 机制。
- Tenant ID 必须由服务端 Session 和 Membership 推导。
- 不接受客户端传入的 tenant_id 作为授权依据。
- 不允许跨 Tenant 查询、修改、删除或发布其他商户的数据。

必须确认 `gcos_app` 仍然为 `NOSUPERUSER`、`NOBYPASSRLS`。

公共索引表按照 W0 设计不启用 RLS，但必须严格限制字段，并通过 W0 规定的 SECURITY DEFINER 同步机制维护。不得因此绕过商户业务数据的 RLS。

### 3.3 Migration

- 使用新的 Migration 编号。
- 不得修改已经归档的历史 Migration。
- 不得修改 M0 冻结文件。
- 不得修改 PRD v2.2。
- 不得擅自修改 M1-A.2 相关设计或状态。
- Migration 必须可重复验证，并具备正确的约束和索引。
- 不得通过删除历史数据来使 Migration 通过。

---

## 四、NestJS Website 模块

实现独立的 Website Module，遵循现有 NestJS 架构。

至少需要支持以下业务能力：

### 4.1 Website 管理

- 创建 Website。
- 获取当前 Tenant 的 Website。
- 更新 Website 基础信息。
- 修改 Website Slug。
- 获取 Website 状态。

Slug 必须经过服务端校验，并处理唯一性冲突。

### 4.2 Page 管理

- 创建页面。
- 获取页面草稿。
- 更新页面草稿。
- 保存 Blocks。
- 保存 Theme Tokens。

W1 虽然只有一个页面编辑界面，但后端不能把页面模型写死为单页面字段。

### 4.3 草稿与 Block 校验

建立统一的 Block Registry 和服务端校验机制。

W0 确定的 16 种 Block 必须具有明确的类型定义和数据校验规则：

1. Header
2. Footer
3. Hero
4. Text
5. Image
6. Button
7. Divider
8. Container
9. Social Links
10. Product List
11. Product Card
12. Service List
13. Portfolio Gallery
14. FAQ
15. Contact
16. Announcement

不得允许客户端随意提交未经注册的 Block 类型。

必须防止：

- 任意 JavaScript 执行。
- 任意服务器端代码执行。
- 不受限制的 HTML 注入。
- 恶意 URL 和危险协议。
- 非法 Block 属性。
- 超出合理限制的嵌套结构和内容体积。

### 4.4 商品关联

Product List 和 Product Card 必须使用真实 GCOS Product ID。

规则：

- 商品必须属于当前 Tenant 关联的 Store。
- 只能使用符合展示条件的商品。
- 商品价格、币种、标题和状态必须从真实 Product 数据读取。
- Block 数据中不得把价格作为可信业务数据保存。
- 商品失效、删除、归档或不再符合展示条件时，不得伪造商品信息。

按照 W0 决策：

- 发布时发现无效商品引用，产生 Warning。
- 不因此阻断整个网站发布。
- 公共页面渲染时跳过无效商品。
- 不得展示伪造价格或过期的缓存价格。

---

## 五、发布与版本系统

这是本轮最重要的开发内容。

必须按照 W0 确定的 Website Release 模型实现完整发布流程。

### 5.1 发布流程

发布操作必须在正确的事务边界内完成：

1. 验证当前 Tenant 和 Website 权限。
2. 读取当前页面草稿。
3. 校验 Block 数据。
4. 校验 Theme Tokens。
5. 检查商品引用并收集 Warning。
6. 创建不可变 Website Version。
7. 创建不可变 Website Release。
8. 更新 Website Publish 的 `current_release_id` 和 `previous_release_id`。
9. 同步更新 `public_website_index`。
10. 提交事务。

上述流程必须保证原子性。

不能出现以下情况：

- Release 已创建，但 Publish 指针没有更新。
- Publish 指针已经更新，但公共索引仍指向旧 Release。
- 发布失败后，旧网站无法访问。
- 事务失败后留下不完整的发布记录。

### 5.2 发布失败保护

必须实现：

- 新 Release 创建失败，原线上版本不变。
- Publish 指针更新失败，事务回滚。
- Public Index 同步失败，整个发布事务按 W0 设计回滚。
- 发布过程中出现异常，不得破坏原有公开网站。

### 5.3 取消发布

实现 Unpublish：

- 清除或禁用公共索引中的有效发布状态。
- 公共访问不得继续读取已取消发布的网站。
- 历史 Release 必须保留。
- 不得删除历史 Version。

### 5.4 回滚

实现 Rollback：

- 通过切换 Release 指针回滚。
- 不修改历史 Release。
- 不修改历史 Version。
- 回滚后公共索引必须同步。
- 必须记录正确的当前与上一发布 Release。

回滚操作同样需要事务保护。

---

## 六、文件与图片处理

图片继续复用现有 GCOS 文件体系：

- `file_object`
- MinIO
- 现有私有对象存储
- 现有 Presigned Upload 流程

不得新建第二套文件存储系统。

不得将 MinIO 私有对象地址直接暴露为公共图片 URL。

图片引用必须验证 Tenant 所有权和文件状态。

本轮不重新开发文件上传系统。

---

## 七、API 与权限要求

API 路由遵循现有 NestJS 版本与命名规范。

至少覆盖：

- Website 创建与读取。
- Website 基础信息更新。
- Page 创建与读取。
- Draft 保存与读取。
- Publish。
- Unpublish。
- Rollback。
- Release 历史读取。

具体 HTTP Method、DTO、响应格式和路径，应先检查现有 API 规范后确定。

所有商户 API 必须经过现有 SessionGuard、Tenant 上下文和 RLS 机制。

不得在 Next.js 中直接访问数据库。

Next.js 本轮不需要新增编辑器页面。

---

## 八、自动化测试与验收标准

必须编写测试，不得只通过 TypeScript 编译就宣布完成。

### 8.1 数据库与隔离测试

- Tenant A 无法读取 Tenant B 的 Website。
- Tenant A 无法修改 Tenant B 的 Page。
- Tenant A 无法发布 Tenant B 的 Website。
- 客户端伪造 tenant_id 不会改变服务端 Tenant 上下文。
- 一个 Tenant 重复创建 Primary Website 会被唯一约束拒绝。
- 非法跨 Tenant Product ID 不会被接受为有效商品引用。

### 8.2 Block 测试

- 16 种 Block 类型能够被正确识别。
- 未注册 Block 类型被拒绝。
- 非法属性被拒绝。
- 危险 HTML、JavaScript 和 URL 不会通过校验。
- 无效商品引用产生 Warning。
- 无效商品不会阻断整个网站发布。

### 8.3 Version 与 Release 测试

- Version 创建成功。
- Release 正确保存页面与 Version 映射。
- Release 正确保存 Theme Snapshot。
- 已发布 Version 无法通过应用层修改。
- 已发布 Version 无法通过数据库普通更新绕过不可变保护。
- Release 创建失败时事务回滚。

### 8.4 Publish 测试

- 首次发布成功。
- 二次发布正确更新 current / previous Release。
- 发布失败时旧 Release 仍然可用。
- Public Index 正确同步。
- Unpublish 后公共索引不再允许访问。
- Rollback 后公共索引指向正确 Release。
- 并发发布不会产生不一致的 Publish 指针。

### 8.5 工程质量检查

根据项目现有命令执行：

- 相关 API Tests。
- 相关 Database Integration Tests。
- Typecheck。
- Lint。
- Build。
- `verify:baseline`。
- 相关安全测试。

依赖 MinIO、PostgreSQL、Redis 或其他基础设施的测试，必须如实报告执行情况。

不得把 Skipped 测试描述为 Passed。

---

## 九、本轮明确禁止事项

本轮不得开发或修改：

1. Website Builder 前端编辑器。
2. 拖拽式编辑器。
3. 模板市场。
4. 多页面编辑 UI。
5. 自定义域名。
6. DNS / SSL 自动配置。
7. 子域名系统。
8. 订阅与套餐收费。
9. 真实支付接口。
10. Airwallex 真实商户入驻或真实收款。
11. GCOS 代收商户资金或第三方钱包。
12. 任意 HTML / JavaScript 自定义执行。
13. 新的对象存储系统。
14. M0 冻结架构文件。
15. PRD v2.2。
16. M1-A.2 的待决事项及 Migration 授权状态。
17. 与 Website Builder 无关的商户功能。

不要为了本轮开发而重构无关模块。

---

## 十、交付要求

完成后提供一份简明交付报告，包含：

1. 实际完成的功能。
2. 新增或修改的文件清单。
3. Migration 编号与执行结果。
4. API 清单。
5. 数据库表与关键约束。
6. RLS 和 Tenant 隔离验证结果。
7. Publish / Unpublish / Rollback 测试结果。
8. 自动化测试统计。
9. Typecheck / Lint / Build / Baseline 结果。
10. 未完成事项与风险。
11. 当前 Git HEAD。
12. Git 工作区状态。

**不得为了交付报告再额外创建多份重复的设计文档或审查报告。**

### Git 权限边界

本轮只授权：

- 本地代码修改。
- 新增 Migration。
- 新增测试。
- 必要的实现文件修改。
- 本地数据库验证。
- 本地构建和测试。

明确不授权：

- `git commit`
- `git tag`
- `git push`
- 修改或删除历史 Tag。
- Reset / Rebase。
- 清理未跟踪文件。
- 覆盖历史证据文件。
- 修改 W0 设计文档。

完成后停止，等待创始人验收。

---

## 十一、最终完成定义

只有同时满足以下条件，才能报告 W1-A 完成：

- 数据库结构与 W0 一致。
- Tenant 隔离通过。
- RLS FORCE 生效。
- Draft 保存与读取正常。
- Block Registry 校验正常。
- Version / Release 不可变机制正常。
- Publish 原子事务正常。
- 发布失败不影响旧网站。
- Unpublish 正常。
- Rollback 正常。
- Public Index 同步正确。
- 相关自动化测试通过。
- 工程质量检查完成并如实报告。

**执行原则：以实现为主，不重复进行已经完成的 W0 架构讨论。遇到真实冲突才停止并报告；没有冲突就继续开发。**


