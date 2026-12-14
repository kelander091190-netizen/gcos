# W3 Version, Preview and Publish Architecture

## 1. 生命周期
编辑 → 自动保存 → 草稿 → 预览 → 发布 → 不可变版本 → 更新 → 新版本 → 回滚或取消发布。编辑态与发布态明确分离。

## 2. 不可变版本
0011 的 CHECK 与触发器保证 website_version/release 不可原地修改。发布在单事务中完成：锁定 publish 行、生成版本快照、生成 release、交换指针、同步 public_website_index。失败整体回滚，上一有效线上版本不受影响。

## 3. 预览
预览弹窗与公开页共用 BlockRenderer；编辑器画布使用同文件 BlockNodeRenderer。三者共享 `.wb-canvas-site` 与主题 token。公开态只读取 current release 并 no-store。

## 4. 回滚与取消发布
回滚只交换 current/previous release，不修改历史版本；取消发布使公开索引失效。公开页在发布状态变化后的下一次请求即生效。

## 5. 发布检查
发布前检查商品/文件引用归属、空占位组件、超过块数/深度的草稿；无效引用阻断或警告。模板导入只写草稿，不自动发布。
