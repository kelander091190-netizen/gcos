# Phase27 交付索引 — GCOS-PHASE27-W3-CREATOR-BUILDER-PRODUCTIZATION-001

> 本阶段只聚焦 W3 Creator Website Builder；等待 ChatGPT 独立审查，未启动 Phase28。
> 所有账号/站点/页面为隔离 PG16 `gcos_full_mig_verify_008` 中的虚构数据；`COMMERCIAL RELEASE: NOT READY`。

## 最终判定（摘要）
- `PHASE27_IMPLEMENTATION: PARTIAL`
- `ENGINEERING_GATE: PASS` · `SECURITY_REGRESSION: PASS` · `FREEZE_BOUNDARY: PASS` · `RUNTIME_INTEGRATION: PASS_ISOLATED_FICTIONAL`
- `COMMERCIAL_READINESS: NOT_READY`
- 详见 `PHASE27_FINAL_READINESS_DECISION.md`（21 项标准判定）。

## 16 份正式报告
1. `PHASE27_IMPLEMENTATION_REPORT.md` — 实现总报告
2. `PHASE27_FINAL_READINESS_DECISION.md` — 21 项判定与最终结论
3. `PHASE27_CHANGED_FILES.md` — 变更文件清单与哈希
4. `PHASE27_BACKUP_RESTORE_REPORT.md` — 修改前完整备份与恢复
5. `PHASE27_W3_READONLY_ANALYSIS.md` — W3 只读审查
6. `PHASE27_COMPONENT_SYSTEM_REPORT.md` — 54 组件系统与属性面板
7. `PHASE27_DRAG_DROP_REPORT.md` — 拖拽/嵌套/结构安全
8. `PHASE27_RESPONSIVE_REPORT.md` — 三断点响应式
9. `PHASE27_PERSISTENCE_AUTOSAVE_REPORT.md` — 持久化与自动保存
10. `PHASE27_VERSION_RELEASE_REPORT.md` — 版本/发布/回滚
11. `PHASE27_TEMPLATE_CENTER_REPORT.md` — 模板中心
12. `PHASE27_ACCESSIBILITY_REPORT.md` — 键盘可访问性
13. `PHASE27_BROWSER_ACCEPTANCE.md` — 桌面/移动真实浏览器验收
14. `PHASE27_TEST_QUALITY_REPORT.md` — 测试门禁汇总
15. `PHASE27_SECURITY_REGRESSION.md` — 安全回归与冻结边界
16. `PHASE27_NEXT_PHASE_HANDOFF.md` — 独立审查交接

## 证据目录
- `MANIFEST.sha256` — 全部 70 个交付文件的 SHA-256 清单
- `runtime/` — 原始日志与脚本：
  - `P27_SEED.py` / `P27_DIAG.py` — 虚构数据准备与诊断
  - `P27_BROWSER.mjs` / `P27_BROWSER_FOLLOWUP.mjs` — 浏览器验收脚本
  - `P27_API_SERVER.log` / `P27_WEB_SERVER.log` — 服务启动日志
  - `P27_API_TESTS.log` / `P27_API_BUILD.log` / `P27_WEB_BUILD.log` — 门禁原始日志
  - `browser/P27_BROWSER_*.json` / `P27_BROWSER_FOLLOWUP_*.json` — 验收结果与全部 API 请求记录
  - `browser/*.png` — 17 张真实浏览器截图
- `diff/` — 12 份修改文件 unified diff + 5 份新增文件（对比修改前备份）

## 本轮两项真实修复（浏览器验收期间发现）
- **P27-FIX-01**：`GET /website`（getMine）返回单个站点对象，`listSites()` 严格 pickArray 解析成空数组，导致所有真实商户编辑器显示「你还没有网站」。已局部修复 + 回归测试 + 浏览器 live 会话验证。
- **P27-FIX-02**：公开站服务端组件用相对路径 fetch 无 origin 抛 NETWORK_ERROR，公开站打不开。已通过 `resolveApiBase()` 服务端绝对 URL 修复（无 upstream 时 fail-closed）+ 回归测试 + 三视口浏览器验证。

## 未决阻断（如实披露）
1. 历史版本快照预览：后端无按 release_id 读取 blocks 的接口，未伪造。
2. 回滚仅支持 current↔previous，不支持指定任意历史版本。
3. MinIO/ClamAV/BullMQ 缺镜像；0043/0044/0046 未授权；退款权威证据链仍 422 fail-closed。
4. W3 D2 全矩阵与新版 UI 所有按钮逐项点击未在本轮完成。

## 备份
修改前完整备份 `<BACKUP_ROOT>/GCOS_BACKUP_20261211_141434`（61,635 文件 / 11.85 GiB / CRC PASS / 恢复样本 12/12 PASS）。本轮真实代码变更已完成，按任务书要求保留全部历史备份（未删未覆盖）。
