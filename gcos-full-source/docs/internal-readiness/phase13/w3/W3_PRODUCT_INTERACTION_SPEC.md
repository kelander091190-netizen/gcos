# W3 Product Interaction Spec

## 1. 编辑器布局
顶部工具栏：页面管理、设备切换、保存状态、撤销/重做、预览、发布。左侧：组件库与图层树。中央：画布与插入槽。右侧：内容/布局/样式/响应式属性面板。

## 2. 关键流程
- 创建网站：进入 /dashboard/website → 创建站点与首页 → 自动获得草稿发布记录。
- 添加组件：点击库项在末尾添加，或将库项拖到画布插入槽的指定索引；两者都调用同一 editor.addBlock(type,index) → commit → AutosaveQueue。
- 重排：顶层通过 moveBlockToIndex，容器子节点通过 moveBlockTo；无效索引返回原数组，不产生 dirty。
- 嵌套：container/section/grid/columns 允许有限子节点，最大深度 4；父不存在、循环移动或越界均拒绝。
- 属性编辑：按内容/布局/样式/响应式动态显示字段；价格字段不可编辑，商品/图片通过真实资源选择器绑定。
- 保存：每次 commit 进入串行 AutosaveQueue，状态为 saved/saving/dirty/error；失败保留本地并可重试。
- 离开：beforeunload 在 dirty/error/saving/pending 时提示；pagehide 尽力 keepalive flush。
- 预览：预览弹窗与公开页共用 BlockRenderer 和 .wb-canvas-site 样式；设备切换只改视口，不改网站数据。
- 发布：发布前检查无效商品/文件引用与空页面；确认后同事务生成不可变版本、release、指针与公开索引。
- 回滚：版本历史选择旧 release，交换 current/previous，不修改历史版本。
- 模板：保存当前站点为不可变模板；导入模板只写草稿，不自动发布。

## 3. 异常状态
空画布有引导；拖拽越界无操作；保存失败有本地保留与重试；发布失败保持上一有效线上版本；跨租户/失效资源显示不可达或警告；批量块数/深度/JSON 超限由服务端拒绝。

## 4. 可访问性
库项与图层支持键盘追加/上移/下移；图层树支持展开/折叠；焦点态可见；模态 ESC 关闭；reduced-motion 下禁用过渡动画。

## 5. 状态机
编辑草稿 → 自动保存 → 预览 → 发布 → 不可变 release → 更新草稿 → 新 release → 回滚/取消发布。任何失败不改变 current release。
