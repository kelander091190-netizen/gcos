> 阶段：**GCOS-PHASE27-W3-CREATOR-BUILDER-PRODUCTIZATION-001**
> 唯一 PRD：`GCOS_全球創作者商業作業系統_完整整合版生產級PRD_v2.2.docx`
> 权威工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
> 环境：隔离 PG16 `gcos_full_mig_verify_008` + 隔离 API `127.0.0.1:3102` + 隔离 Web `127.0.0.1:3000`
> 口径：全部账号/站点/页面为**虚构隔离数据**；商用发布 `NOT_READY`。

# 浏览器验收报告

## 环境
- Web `http://127.0.0.1:3000`（Next 15.5.29，`next start`，`API_UPSTREAM` 指向隔离 API）
- API `http://127.0.0.1:3102`（隔离 PG16）
- 浏览器：Microsoft Edge（playwright-core 1.65.2，headless），桌面 1440×900 + 移动 390×844
- 虚构账号：`p27-merchant-1796982016@example.test` / `Phase25Test!123`（仅隔离库）

## 主验收（P27_BROWSER.mjs）
- API 请求 712 条：200×698、308×12、201×2，**0 个 4xx/5xx**。
- 登录成功进入新版商户后台；建站中心显示「统一内核」「W3」。
- 编辑器加载真实 P27 品牌站：`liveBanner=true`、`demoBanner=false`、2 个区块、真实组件面板/画布/属性面板。
- 自动保存开关可切换；快捷键弹窗可打开；组件可点击与键盘排序。
- 发布页含真实 release 元数据/回滚/不可变说明；版本页重定向 publish。
- 模板中心真实 API、零硬编码示例。
- 桌面/移动编辑器无横向溢出。

## 补充验收（P27_BROWSER_FOLLOWUP.mjs，两项修复后）
- 公开站三视口 device 匹配：desktop/tablet/mobile，mode=public，无「打不开」，overflowX=0。
- 公开站真实渲染「Phase27 隔离 W3 编辑器验收内容 / Powered by GCOS W3」。
- API 请求 40 条：200×36、308×3、201×1，0 失败。
- 保存往返：draft 写请求出现；保存后无失败、无残留 dirty。

## 截图
`runtime/browser/` 下共 17 张真实截图：01–07、09–14（主验收，08 因首轮保存按钮 disabled 超时未生成）、15_public_desktop/tablet/mobile（三视口）、16_editor_after_save（保存后）。涵盖登录、建站中心、编辑器、快捷键、自动保存、设备、排序、发布、版本、模板、公开站三视口、移动编辑器、保存后。

## 判定
桌面与移动真实浏览器验收 PASS（隔离虚构环境）。
