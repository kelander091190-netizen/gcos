# P18 W3 高级编辑与可访问性报告

工作包：`P18-B/C`。所有编辑操作仍通过唯一 `useEditor().commit()` 进入 AutosaveQueue 与 draft PATCH，未引入第二套 schema、renderer 或保存链路。

## 1. 高级编辑实现

- 多选：`selectedIds` 统一表示画布、图层树和快捷键选择；支持树序范围选择、全选顶层与清空选择。
- 组合/取消组合：`groupBlocks()` 只接受同一父节点下的兄弟集合，复用既有 `container` Block；`ungroupBlock()` 回到原父节点原位；深度超过 `MAX_W3_DEPTH=4` 时整笔拒绝。
- 层级：新增/移动/复制/删除均为递归 id 路径操作，禁止把父块拖入自身后代；图层树展开/隐藏/锁定为临时 UI 状态，不写入 draft。
- 自由定位：`props.position` 仅存 desktop/tablet/mobile 三档、enabled 布尔和 [-100,100] 有界整数 x/y。后端 `assertPosition` 拒绝任意键、字符串、URL、越界数字；renderer 将其变为 CSS 自定义属性，不接收 raw style。
- 键盘/拖拽等价：画布支持 Ctrl/Cmd+A、G/Shift+G、D、Delete/Backspace、Escape、Alt+方向键 5px 微调；drop slot 可用 Enter/Space 触发与拖拽相同的顶层 reorder。
- Undo/redo/自动保存：所有上述变更均调用同一 `commit()`，进入同一历史栈与自动保存队列。

## 2. 修复的真实缺陷

1. `groupBlocks` 兄弟判定把完整路径长度与父前缀长度比较，导致任意嵌套兄弟均被拒绝；改为 `prefix.length + 1` 并清理调试输出。
2. 多选 `selectedIds` 接入 renderer 后，递归/顶层 `map` 缺少稳定 key，真实浏览器捕获出现 22 条 React 警告；改为带 key 的 `Fragment` 包裹唯一 `BlockNodeRenderer`，12/12 重捕获后 console error 0。
3. `ungroupBlock` 对 `detached.node.children` 的可空访问不满足严格类型检查；改为安全取 `children ?? []`。
4. `StepUpService` 的 number/function 构造参数未声明 Nest token，导致 API 启动 DI 失败；改为可选注入 token，健康检查恢复 200。

## 3. 焦点与键盘可达性

- 新增唯一 `useDialogFocus`：五个弹窗（发布、预览、版本历史、商品选择、图片选择）统一启用 Tab/Shift+Tab 循环、Escape 关闭与关闭后焦点归还。
- 画布区块继续保留 `tabIndex=0`、Enter/Space 选择和 `aria-pressed`；Shift+Enter/Shift+Arrow 追加到范围选择。
- 静态回归 `phase18-a11y.test.ts` 验证五个弹窗全部调用共享焦点管理器，并验证快捷键映射存在。

## 4. 测试与视觉证据

- Web 编辑器 7 个套件 / 32 项测试通过（含 `phase18-advanced.test.ts` 4 项、`phase18-a11y.test.ts` 3 项）。
- API `block-registry.test.ts` 包含有界定位接受与注入拒绝测试；定向 API 测试合计 61 项通过。
- 四类模板 × 三断点 12/12 截图 PASS，0 横向溢出，0 console error；人工逐张复核见 `../P18_W3_12_VISUAL_REPORT.md`。

## 5. 差距

完整人工 tab-order 走查尚未覆盖编辑器全部面板；本阶段为五个弹窗和画布快捷键提供统一实现与静态回归，不把静态断言冒充完整人工审计。

```text
W3_ADVANCED_EDITING: PASS
W3_FOCUS_MANAGEMENT: PASS_WITH_GAPS
W3_VISUAL_QUALITY: PASS_WITH_GAPS
COMMERCIAL_RELEASE: NOT_READY
```
