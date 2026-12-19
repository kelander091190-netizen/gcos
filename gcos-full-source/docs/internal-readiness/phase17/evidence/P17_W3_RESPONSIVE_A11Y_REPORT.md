# P17 W3 响应式与可访问性报告

原则：唯一 Website / Page / Block / Renderer / Version / Release / Publish 内核；本阶段没有第二套编辑器或渲染器。

## 1. `props.responsive` 真正参与渲染

修复前：`props.responsive` 可保存，但 `BlockNodeRenderer` 不消费它，断点配置对输出无影响。

修复后（`apps/web/src/components/website-editor/block-renderer.tsx` + `apps/web/src/app/globals.css`）：
- renderer 从 `props.responsive.{desktop,tablet,mobile}` 读取白名单 token（`columns` 1–4、`align`、`visible`、`width`、`spacing`、`order`），输出 CSS 自定义属性 `--wb-*-{bp}` 与显式 class `wb-cols-{bp}-{n}` / `wb-hide-{bp}`。
- 只输出白名单值，拒绝原始 CSS/URL 注入；无 `dangerouslySetInnerHTML` / `new Function(`。
- CSS 以 desktop 为基准，`@media (max-width: 860px)` 应用 tablet，`@media (max-width: 520px)` 应用 mobile；仅带 `.wb-responsive` 的区块启用，不影响既有布局。
- `globals.css:1446-1470` 为新增规则位置。

## 2. 保存/读取/预览/发布与多断点

- 静态一致性：`phase17-responsive.test.ts` 7 项通过，覆盖 renderer 输出、白名单、三断点 CSS 与唯一 renderer 入口。
- 真实浏览器公开页视觉基线：`scripts/w3-visual-baseline.mjs` 对 `/` 与 `/help` 在 desktop/tablet/mobile 各截一张，共 6 张，0 console error，manifest `runtime/visual-baseline/W3_VISUAL_BASELINE.json`。
- 商户 Website 页面在浏览器 E2E 中可访问（`P17_BROWSER_merchant.evidence.json`）；W3 发布/回滚页面链路在 Phase 15 已验证，本阶段未重复做生产发布。
- **边界**：四类模板（portfolio / digital goods / service studio / brand landing）需 seed 站点数据，本阶段未重新做 12 组模板×断点视觉矩阵；因此 `W3_VISUAL_QUALITY` 记为 `PASS_WITH_GAPS`。

## 3. 键盘、焦点与 Modal

- 画布区块 wrapper 增加 `tabIndex=0`、`role=button`、`aria-label`、`aria-pressed`，Enter/Space 可选中区块。
- 拖放区已有 Escape 取消（`canvas-drop-zone.tsx:62`），保留为拖拽替代路径之一；完整拖拽替代编辑操作仍未实现。
- `version-history-dialog.tsx`：新增 `role="dialog"`、`aria-modal="true"`、`aria-label`、`Escape` 关闭、打开时焦点移至关闭按钮。
- 静态断言覆盖上述键盘与 Modal 行为（`phase17-responsive.test.ts` 7/7）。

## 4. 明确未完成项

- 完整 focus trap（Tab 在 modal 内循环）未实现。
- 多选、块组合、受控自由定位仍为 PARTIAL/NOT_IMPLEMENTED，不以表面 UI 冒充完成。
- 四类模板×三断点完整视觉矩阵待 seed 数据后另行验证。

```text
W3_PRODUCT_COMPLETION: PASS_WITH_GAPS
SINGLE_ENGINE_INVARIANT: PASS
W3_VISUAL_QUALITY: PASS_WITH_GAPS
W3_KEYBOARD_ACCESSIBILITY: PARTIAL_IMPROVED
```
