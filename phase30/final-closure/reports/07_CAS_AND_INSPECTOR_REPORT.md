# CAS 独立会话与 Inspector 持久化报告

## CAS 独立认证上下文

- 证据：`E2E_RESULTS.json#21`
- 主浏览器 profile 与独立 Edge profile（CDP 端口 9595）分别建立认证上下文
- stale `baseUpdatedAt` PATCH：`409`
- 跨租户/伪造 ID 草稿写入：`404`
- 结果：PASS

## Inspector 属性

- 证据：`E2E_RESULTS.json#22`
- 真实修改 Inspector 属性并保存，持久化值 `align=center`
- 编辑器回读、刷新后画布、Preview 与 Published 均测得一致对齐证据
- Preview/Published 对齐命中数均为 3
- 结果：PASS
