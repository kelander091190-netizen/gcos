> 阶段：**GCOS-PHASE28-W3-CREATOR-EXPERIENCE-AND-PUBLIC-SITE-CLOSURE-001**
> PRD：GCOS_Core_Product_Production_PRD_v2.2（baseline/m0/01_PRD）
> 权威工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
> 审查方：ChatGPT（本文件不得自行宣布审计通过）
>
# 工作流 F：严格浏览器门禁

## 相对 Phase27 的修正
Phase27 脚本 `step()` 捕获异常后总结果仍置 `results.ok = true`，保存步骤超时被吞 → 假阳性。
P28_BROWSER_GATE.mjs 修正：
- 每步独立断言并返回 PASS/FAIL；critical 步骤失败 → overall FAIL。
- 保存测试用唯一 marker 真实编辑 → Ctrl+S → GET draft 回读比对。
- 公开站用唯一测试 slug + 设备属性 + "打不开"否定断言。
- 捕获 console error / pageerror / 全部 API 响应状态。
- 输出 `P28_BROWSER_GATE_RESULTS.json` 含逐项矩阵与 criticalFailedCount。

## 执行状态
`BLOCKED_EXTERNAL`：本轮 Docker 停、Web/API 服务无法启动、PG16 测试库不可用，脚本已写好但未运行。
不得把"脚本存在"当作"浏览器验收通过"。
