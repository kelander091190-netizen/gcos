# W3 视觉编辑验证报告

- 证据：`E2E_RESULTS.json#25`、`18B`、`18E`
- 越界定位写入返回 `400 WEBSITE_BLOCK_INVALID`
- 桌面自由定位拖动：x=10 → 15.2，y=10 → 50，8px 吸附成立
- 插入参考线：state=active、overlay=true、scope=页面；自由定位过程 guide=idle，未用插入线冒充自由定位线
- 手机断点独立定位：x=-18.2，桌面定位未被覆盖
- 缩放宽度 token：`60%`
- 保存后 API 回读：desktop 与 mobile position 均持久化
- 刷新后桌面位置恢复：enabled=1，x=15.2，y=50
- 发布后公开站定位属性：enabled=1，x=15.2，y=50
- 响应式：桌面/平板/手机公开站横向溢出均为 0
- 结果：PASS
