> 阶段：**GCOS-PHASE27-W3-CREATOR-BUILDER-PRODUCTIZATION-001**
> 唯一 PRD：`GCOS_全球創作者商業作業系統_完整整合版生產級PRD_v2.2.docx`
> 权威工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
> 环境：隔离 PG16 `gcos_full_mig_verify_008` + 隔离 API `127.0.0.1:3102` + 隔离 Web `127.0.0.1:3000`
> 口径：全部账号/站点/页面为**虚构隔离数据**；商用发布 `NOT_READY`。

# 键盘可访问性报告

- 保留既有 `role="button"` + `tabIndex=0` 画布节点与 Tab 顺序审计。
- 新增 `Alt+↑/↓` 同级上移/下移（仅单选生效，与属性面板同契约）。
- 快捷键说明弹窗新增条目：`Alt + ↑ / ↓` 在同级内上移/下移选中组件。
- 状态栏提示：`⌘Z 撤销 · ⌘S 保存 · Alt+↑↓ 排序 · Del 删除 · 自动保存已开启`。
- 输入态（INPUT/TEXTAREA/SELECT/contentEditable）下不拦截排序键，避免干扰输入。

## 证据
- 浏览器：快捷键弹窗可打开；选中组件后 Alt+↓ 触发排序，draft 写请求出现。
- 测试：结构操作契约 PASS。
