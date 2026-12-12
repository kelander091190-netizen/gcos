# W3 视觉编辑验证报告

- 证据：`E2E_RESULTS.json#25`、`18B`、`18E`
- 越界定位写入返回 `400 WEBSITE_BLOCK_INVALID`
- 桌面自由定位拖动：x=10 → 15.2，y=10 → 50，8px 吸附成立
- 自由定位智能参考线与插入参考线严格分离：
  - X 轴探针：`right-right@1238`，目标为另一真实 Block
  - Y 轴探针：`bottom-bottom@60`，目标为另一真实 Block
  - 探针期间 `insertionState=idle`、`insertionOverlay=false`
  - 独立 DOM 标记 `data-align-guide="positioning"` / `data-position-guide="1"`
  - 提交后自由定位参考线清理，`positionGuide=idle`、`positioningOverlay=false`
- 手机断点独立定位：x=-18.2，桌面定位未被覆盖
- 缩放宽度 token：`60%`
- 保存后 API 回读：desktop 与 mobile position 均持久化
- 刷新后桌面位置恢复：enabled=1，x=15.2，y=50
- 发布后公开站定位属性：enabled=1，x=15.2，y=50
- 响应式：桌面/平板/手机公开站横向溢出均为 0
- 独立截图：`screenshots/27-position-alignment-x.png`、`screenshots/28-position-alignment-y.png`
- 结果：PASS
