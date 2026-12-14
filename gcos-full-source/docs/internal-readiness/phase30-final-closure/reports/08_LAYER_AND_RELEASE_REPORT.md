# 图层拖放与 Release 不可变报告

## 图层树真实拖放

- 证据：`E2E_RESULTS.json#23`
- 初始顺序：`layer_a, layer_b, layer_c`
- 真实 HTML5 `DragEvent` 拖放后：`layer_c, layer_a, layer_b`
- 撤销后恢复初始顺序；重做后恢复拖放顺序
- API 回读与公开站 marker 顺序一致
- 结果：PASS

## Release A/B

- 证据：`E2E_RESULTS.json#24`
- Release A：`01M9N1TCA6DNN2408YSYFZHFY5`，snapshot hash `fd08c331f4faf08e`
- Release B：`01M9N1THX6QPSBRVM05EGM8901`，snapshot hash `d4ffcc8d0a841299`
- 两个 Release ID 独立，快照哈希不同
- 对历史 Release 的 PATCH / DELETE / edit 均返回 404，历史不可变
- 回滚后公开站指针恢复为 Release A
- 结果：PASS
