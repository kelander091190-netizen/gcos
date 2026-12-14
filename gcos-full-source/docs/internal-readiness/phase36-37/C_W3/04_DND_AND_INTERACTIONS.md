# C_W3 04 · DnD / 多选 / 分组 / 自由定位 / 键盘 / Tab 顺序（G5）

> 真实浏览器 E2E（隔离后端 live 会话）详见 `evidence/e2e-run/report.json`；非源码推断。

## 逐项实测结果（13 步 E2E，全部 PASS）

| 需求 | E2E step | 实测证据 |
|---|---|---|
| 任意深度嵌套 | 2, 6 | 编辑器加载真实树；Ctrl+G 编组新增 container（containers 2）；`insertNode/moveNode` 深度≤4 + 环检测（单测 phase27） |
| 拖放目标 / 插入提示 | 5 | `data-drop-line="1"` 存在，dragover 后激活提示线 `activeHint=1` |
| 多选 | 3 | Ctrl 累加选中 2 个；Shift 连续范围选中 6 个（`data-w3-selected` 计数） |
| 编组 | 6 | 同父级两区块 Ctrl+G → 区块数 6→7、container 数增加 |
| 撤销 / 重做 | 4 | 删除 6→5、Ctrl+Z 恢复 6、Ctrl+Shift+Z 再为 5、再撤销恢复 6 |
| 自由定位 | 8 | `data-w3-position-enabled` 属性 14 处；8px 吸附由 Canvas 手柄写入（源码 + 属性） |
| 对齐辅助线 | 8 | `data-w3-guide-state=active`、`data-w3-position-guide-state=active` 均实测出现 |
| 键盘操作 | 3,4,6 | Delete/Ctrl+Z/Ctrl+Shift+Z/Ctrl+G/Esc 真实按键驱动 DOM 变化 |
| Tab 顺序 | 9 | 发布面板内离屏同渲染器扫描：`scanned=3, stops=3, renderedStops=3`（真实可聚焦 DOM，非编辑器选择框） |

## 关键实现位置
- `tree.ts`：insert/move（深度+环检测）、group/ungroup、rangeSelectionIds、updatePosition。
- `Canvas.tsx`：DropLine（`data-drop-line`/`data-target-parent`/`data-target-index`）、AlignGuideOverlay、PositionGuideOverlay、8px 定位手柄、块 `data-block-id`/`data-block-type`/`data-w3-selected`。
- `EditorApp.tsx:70-157`：键盘快捷键（Ctrl+S/Z/Y/D/G、Shift+G、Alt+↑↓、Delete、Esc）。
- `a11y.ts` + `TabOrderAudit.tsx`：离屏同渲染器 DOM 的真实 Tab 序列审计。

## 备注
- step 8 自由定位/对齐为「属性与辅助线状态实测激活」；拖拽落点的像素级 x/y 变化由单测 phase30-visual-editing 覆盖（6 项中的定位/吸附断言）。
- 无 console error 来自 W3；2×400 为 dashboard shell 的 `merchant/reports/overview`（非 W3，新租户无报表数据）、1×404 为 favicon（全局资源，已报 team-lead）。
