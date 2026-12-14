> 阶段：**GCOS-PHASE27-W3-CREATOR-BUILDER-PRODUCTIZATION-001**
> 唯一 PRD：`GCOS_全球創作者商業作業系統_完整整合版生產級PRD_v2.2.docx`
> 权威工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
> 环境：隔离 PG16 `gcos_full_mig_verify_008` + 隔离 API `127.0.0.1:3102` + 隔离 Web `127.0.0.1:3000`
> 口径：全部账号/站点/页面为**虚构隔离数据**；商用发布 `NOT_READY`。

# 版本历史与发布报告

- 新增 `release-view.ts` 解析后端真实字段：`current_release_id`、`previous_release_id`、`release_no`、`pages`、`theme_snapshot`，不依赖旧 `version` 字段猜测。
- `listReleases(websiteId, currentReleaseId?)` 根据当前 release 修正 `isCurrent`。
- 发布页展示真实 release 元数据、不可变页面版本数、主题快照字段数；明确标注「当前契约未提供按 release_id 读取历史区块快照的接口」。
- 回滚按钮 disabled 条件基于真实 `previousReleaseId`；提示显示真实 rollback target。
- `/versions` 仍重定向到 publish 页（无独立版本详情页，如实披露）。

## 证据
- 浏览器发布页：`hasReleaseMeta=true`、`hasRollback=true`、`hasImmutableNote=true`。
- `/releases` 与 `/publish` 端点真实调用（200）。
- 测试：`parsePublishState` / `parseReleaseSummaries` 五项断言 PASS（version=release_no、isCurrent、pages、themeSnapshot）。

## 未实现
- 任意历史版本快照预览：后端无接口，未伪造。
- 指定版本回滚：后端 rollback 无目标参数，仅能 current↔previous。
