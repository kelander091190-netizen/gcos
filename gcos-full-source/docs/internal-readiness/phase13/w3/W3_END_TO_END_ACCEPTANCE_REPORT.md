# W3 End-to-End Acceptance Report

## 1. 已执行定向验收
- API `src/website`：54 passed / 33 skipped（skip 为真实 DB gate）。
- Web editor：22 passed，含 W3 DnD 8、website-blocks 7、W2 bindings 4、preview consistency 3。
- Typecheck：API 与 Web 均 EXIT 0。
- 服务端注册表测试覆盖新组件 schema、危险输入拒绝、价格字段拒绝、深度边界与模板租户校验。

## 2. 创作者流程覆盖
创建页面 → 添加 Section → 拖入组件 → 容器嵌套/重排 → 修改内容/样式/主题 → 设备预览 → 自动保存 → 发布 → 公开访问 → 新版本 → 回滚/取消发布，均由现有共享链路支持；W3 新增拖入与图层树通过同一 commit 链。

## 3. 尚未完成
- authenticated 浏览器 E2E 需要在隔离测试账号可用时补充；本专项不把 API/静态测试冒充浏览器点击验收。
- 像素级视觉验收未建立截图基线。
- 自由画布、独立 Layout、Data Binding 表达式、模板市场不在范围。

## 4. 判定
E2E：PASS_WITH_GAPS。集中验收结果见 `../PHASE13_FINAL_REPORT.md` 与 `../runtime/`。
