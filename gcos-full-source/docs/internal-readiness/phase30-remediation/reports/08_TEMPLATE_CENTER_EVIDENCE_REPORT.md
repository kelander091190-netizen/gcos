# 模板中心证据报告

- 详情：E2E step 14 通过卡片详情动作打开真实弹层，API 返回 64 位 immutable_hash。
- 预检：step 15 九项检查齐全且无 fail，预检期间无 POST /import。
- 独立截图：step 14/15 的 PNG SHA256 不同，分别证明详情与预检视图。
- 导入只写草稿：step 16/18D 验证导入 2xx 且当前 Release 指针未改变。
- 非法结构：`phase30-template-center.test.ts` 用未知类型、超深嵌套、重复 slug、错误 schema_version 验证 fail-closed。
- 租户隔离/权限：step 18D 对跨租户模板 ID 与越权 websiteId 均得到 404/403 类拒绝。
- 自有模板：step 17 写入并在 API/DOM 回读。
