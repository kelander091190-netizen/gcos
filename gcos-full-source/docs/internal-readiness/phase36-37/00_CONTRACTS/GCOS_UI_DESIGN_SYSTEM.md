# GCOS Phase36+37 统一契约

- 权威工作区：E://AI智能//2026-11-27-22-41-29//GCOS_WORKSPACE_20261127
- 本目录文件由总架构师维护；各组只可按 TaskList 中文件所有权修改源码与各自报告。
- 冻结三文件哈希不得变：session.guard.ts=ae4ce7cd…；platform.guard.ts=1f2cf6c2…；payment-state-machine.ts=b2eb4b06…
- 外部冻结：真实 Provider、真实资金、真实身份资料、生产 DB、生产部署均未授权。
- Mock/Sandbox/Synthetic 必须标注 NOT_LIVE / authoritative:false / INTERNAL_SIMULATION。

## 设计原则
- 现代 SaaS 后台：统一 ConsoleShell、侧栏、面包屑、表格、表单、状态标签、空/错/权限态。
- 不隐藏功能缺口；不可用时显示真实限制，不提供假按钮/死链接。
- 状态文字化；金额显示整数 minor + 显式币种；观察数据标注 OBSERVATION_ONLY。
- 移动响应式不出现严重错位；W3 编辑器优先级最高。

## W3 编辑器
顶部工具栏 / 左侧组件面板 / 中央画布 / 右侧属性面板 / 图层树 / 页面管理 / 模板入口 / 预览 / 发布 / 历史版本；真实浏览器验收为准。
