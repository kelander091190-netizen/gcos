> 阶段：**GCOS-PHASE28-W3-CREATOR-EXPERIENCE-AND-PUBLIC-SITE-CLOSURE-001**
> PRD：GCOS_Core_Product_Production_PRD_v2.2（baseline/m0/01_PRD）
> 权威工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
> 审查方：ChatGPT（本文件不得自行宣布审计通过）
>
# 工作流 A：保存可靠性与并发保护

## 缺陷（Phase27 审计发现）
1. 保存只提交当前活动页，SAVE_OK 却把整个内存文档标为已保存。
2. 保存请求进行中用户继续编辑，成功响应把新编辑错误标记为已保存（stale-200）。
3. 多页面 dirty 与单页面保存接口不匹配。
4. 无并发编辑保护，后写静默覆盖先写。

## 修复实现
- 页面级 dirty/snapshot + 主题独立 dirty + 不可变内容快照（详见实现总报告）。
- 关键不变量：只有当前内容 === 服务端接受的 committed 快照时，才可清除 dirty/saveState=saved。
- 后端乐观锁：baseUpdatedAt + compare-and-swap，不一致返回 409 DRAFT_VERSION_CONFLICT。
- 冲突后显式 reloadServerDraft()，不自动丢弃用户编辑。

## 测试证据
- 6 项单测（phase28-save-reliability.test.ts）PASS，含"保存期间再次编辑保持 dirty"核心回归。
- 后端并发集成测试（website.service.test.ts）已写入：stale base → 409 且 raw DB 内容未被覆盖。
  **状态：BLOCKED_EXTERNAL**（Docker 停，测试需 PG16）。

## 数据表影响
无新增列/迁移：复用 website_page.updated_at 作版本条件（Phase27 DB 证据确认该列存在）。
