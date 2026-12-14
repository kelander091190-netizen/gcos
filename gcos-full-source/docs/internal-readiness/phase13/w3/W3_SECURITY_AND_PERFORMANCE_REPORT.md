# W3 Security and Performance Report

## 1. 安全控制
- 服务端 BlockRegistry 是唯一权威：16 原有类型 + W3 扩展类型均需注册；未知类型拒绝。
- 文本、URL、主题 token、响应式值做危险内容检查；禁止 `<script>`、`javascript:`、事件属性、`url()`、CSS 花括号/分号注入。
- props 白名单禁止 price/amount/innerHTML/dangerouslySetInnerHTML/on*。
- 商品/文件引用在草稿保存、发布和公开渲染时按 tenant RLS 复核。
- 管理 API tenant 从 SessionGuard 派生；公开页只读取 current release；未发布内容不可达。
- 模板注册表 RLS FORCE、不可变哈希、无 UPDATE/DELETE grant。

## 2. 已执行测试
- API `src/website`：6 files passed / 3 files skipped（DB gate），54 tests passed / 33 skipped；含注入、价格字段拒绝、深度边界、模板权限。
- Web editor：4 files / 22 tests passed；含顶层拖入、递归树操作、边界、预览一致性和键盘等价。
- 冻结守卫与敏感扫描由 Phase 13 集中验收统一执行。

## 3. 性能边界
编辑器通过稳定节点 ID、纯函数树操作、串行 AutosaveQueue 与 600ms debounce 避免重复保存；公开页不加载编辑器运行时，只读已发布快照。未建立大型页面性能基准与像素级截图基线，列为 PASS_WITH_GAPS。

## 4. 判定
安全：PASS_WITH_GAPS（无真实资金/外部服务，未发现注入路径；完整浏览器安全回归由集中验收记录）。性能：PASS_WITH_GAPS（缺基准数据）。
