> 阶段：**GCOS-PHASE27-W3-CREATOR-BUILDER-PRODUCTIZATION-001**
> 唯一 PRD：`GCOS_全球創作者商業作業系統_完整整合版生產級PRD_v2.2.docx`
> 权威工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
> 环境：隔离 PG16 `gcos_full_mig_verify_008` + 隔离 API `127.0.0.1:3102` + 隔离 Web `127.0.0.1:3000`
> 口径：全部账号/站点/页面为**虚构隔离数据**；商用发布 `NOT_READY`。

# 持久化与自动保存报告

- 会话状态机新增 `autoSave` / `lastAutoSavedAt`，`save(reason)` 区分 manual/auto，新增 `setAutoSave`。
- 自动保存 effect：仅对 `source==="live"` 且 dirty 生效，停止编辑 1.8s 后写后端，成功只认 2xx；用 `autoSaveAttempted` ref 防重复。
- demo 会话手动保存只给提示、不写库；自动保存对 demo 直接返回 false。
- `beforeunload` 仅保护 dirty 的 live 会话。
- 真实会话素材索引失败时不再回退 `DEMO_FILE_MAP`（`imageUrl` 对 live 严格返回 null）。

## 证据
- 浏览器：自动保存开关 `自动开 → 自动关 → 自动开` 可切换（toggled=true）；编辑器状态栏显示「自动保存已开启」。
- API 请求日志：包含 `PATCH /website/pages/:pageId/draft` 真实写入请求（200/201），无失败。
- seed 脚本：`PATCH /draft` 返回 200，页面详情读回 2 个区块。
- 保存按钮在未 dirty 时为 disabled（正确行为，非缺陷）；浏览器 Ctrl+S 与按钮均走同一 save 契约。
