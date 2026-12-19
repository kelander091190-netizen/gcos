> 阶段：**GCOS-PHASE27-W3-CREATOR-BUILDER-PRODUCTIZATION-001**
> 唯一 PRD：`GCOS_全球創作者商業作業系統_完整整合版生產級PRD_v2.2.docx`
> 权威工作区：`<AUTHORITY_WORKSPACE>`
> 环境：隔离 PG16 `gcos_full_mig_verify_008` + 隔离 API `127.0.0.1:3102` + 隔离 Web `127.0.0.1:3000`
> 口径：全部账号/站点/页面为**虚构隔离数据**；商用发布 `NOT_READY`。

# 拖拽与嵌套结构安全报告

- 复用 `insertNode()` / `moveNode()` 作为唯一结构变更契约。
- 容器限制：`canHostChildren()` 校验，向文本等叶子节点插入返回「不能容纳子组件」。
- 循环嵌套拒绝：把父节点拖进自己子级返回「子级」错误。
- 深度限制：超过 `MAX_DEPTH` 的插入被拒绝。
- 键盘排序 `Alt+↑/↓` 走同一 `moveBlock` 契约，仅在单选时生效。
- 测试：上述三项结构安全断言全部 PASS；浏览器真实点击组件后触发 Alt+↓ 排序，请求日志含 draft 写入。

对齐参考线属于编辑器既有交互，本轮未引入新的对齐算法；未声称像素级智能参考线（如实披露）。
