# 模板中心边界验证报告

- 证据：`E2E_RESULTS.json#26`、`18D`
- 非法结构均被 API fail-closed：
  - 未知 Block 类型：`400 WEBSITE_BLOCK_INVALID`
  - 错误 schema_version：`400 VALIDATION_ERROR`
  - 超深嵌套：`400 WEBSITE_BLOCK_INVALID`
  - 重复 slug：`400 VALIDATION_ERROR`
  - 非法字段类型：`400 WEBSITE_BLOCK_INVALID`
  - 非法商品绑定：`400 WEBSITE_BLOCK_INVALID`
- 伪造模板 ID 详情：`404`
- 伪造模板 ID 导入：`404` 或 `403`
- 失败前后草稿哈希不变：`680f6522c5ac99bc`
- 当前 Release 未被改变：`01M9N1TPRBP347CW89806C75EM` → 同一 ID
- 浏览器端模板中心仍可读真实列表/详情；失败导入不会自动发布
- 结果：PASS
