# W3 Page Schema and Renderer Architecture

## 1. 唯一数据模型
网站、页面、草稿、主题、版本、发布由 0011/0012 的 website 系列表管理。W3 不新增专用 PageDoc，不改变 draft_blocks 的核心结构：

```
Block = { type, v?, id?, props?, children? }
PageDraft = { blocks: Block[], themeTokens }
Release = { pages:[{page_id,version_id}], theme_snapshot }
```

新增属性仍在同一 Block props 白名单内，随版本和 release 一起快照；不存在编辑器私有数据模型。

## 2. 服务端权威
BlockRegistry 验证类型、结构、深度、文本/URL 安全、商品/文件引用；WebsiteService 在 withTenant 下保存草稿并校验引用归属；发布时生成不可变 version/release 并同步公开索引；公开服务只读 current release。

## 3. 渲染器
BlockRenderer 是公开页与预览的唯一整页渲染器；编辑器画布使用同一文件的 BlockNodeRenderer 逐节点渲染并插入拖放槽。三者共享 `.wb-canvas-site` 样式和主题 CSS 变量，公开态中和选中框与编辑态交互。

## 4. 租户与发布隔离
所有管理 API tenant 从 SessionGuard 派生；公开入口从索引解析 tenant 后使用 RLS。公开页只读取已发布 release，不读草稿；图片按请求重新授权；失败统一 404/no-store。

## 5. 不建立的第二套引擎
禁止 W3-only PageDoc、Block、Renderer、保存队列、发布链、localStorage 草稿真相或前端直连 DB。
