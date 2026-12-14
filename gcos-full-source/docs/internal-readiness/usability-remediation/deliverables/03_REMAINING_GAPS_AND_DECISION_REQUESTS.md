# 未完成事项、阻塞原因与决策请求

## A. 需创始人决策请求（超本次授权，未实施）

| ID | 请求 | 为什么需决策 | 建议 |
|---|---|---|---|
| DR-REM-01 | Fulfillment 持久化 | 需新增 PG 表与 migration，属冻结结构变更 | 提交 Decision Request，批准后再建 migration |
| DR-REM-02 | MerchantEntityBinding 持久化 | KYB 绑定当前进程内 Map，需新表 | 同上；且不得包装成真实 KYB |
| DR-REM-03 | Identity 0028 切换 | PG 实现存在但 0028 明示未执行/未注册 | 单独授权 migration Up 与注册 |
| DR-REM-04 | 真实通知外发 | 当前 NOOP，SENT 仅表示 relay 处理 | 需渠道/Provider 授权；否则保持 NOOP 标注 |
| DR-REM-05 | Ops 在线 cutover | 默认 memory，切 postgres 影响生产语义 | 需授权；shadow 不是双写权威，不得冒充 |
| DR-REM-06 | 生产 MFA enforce | 当前 shadow | 商业化 enforce 未授权 |
| DR-REM-07 | 真实 Provider / 真实资金 | PROVIDER_MODE=mock、B_PATH_ENABLED=false | 合同 + Sandbox + 资金授权，全部未执行 |

## B. 本次范围内已识别但未展开的缺口

| ID | 缺口 | 原因 | 状态 |
|---|---|---|---|
| GAP-REM-01 | E2E 负向路径脚本（CSRF/支付失败/退款异常/step-up 重放） | 需新增 fixture 与隔离场景，现有 41 步为正向闭环 | 已有单测覆盖部分；浏览器负向脚本列为后续 |
| GAP-REM-02 | A 链路注册/建站版本发布/文件扫描的浏览器步骤 | 现有截图脚本仅 DOM，E2E 脚本聚焦登录后闭环 | 未伪造 PASS，如实披露 |
| GAP-REM-03 | D 链路退款审批/角色变更/风险处置真实写操作浏览器步骤 | 平台默认只读，写操作受 Step-up 保护 | 保持受控，不绕过 |
| GAP-REM-04 | 全库无面包屑组件 | 本次完成导航重组与权限过滤，未引入统一 PageHeader | UI_UX_ACCEPTANCE: PASS_WITH_GAPS |
| GAP-REM-05 | 键盘 tab-order 完整覆盖 | 历史缺口，本次未新增键盘专项 | 如实披露 |
| GAP-REM-06 | 平台 users/roles/settings 的 UI 展开验收 | 演示角色被 RBAC 正确拒绝 | 未为提高覆盖率授权 |

## C. 冻结与合规

- 三处冻结哈希未变：session.guard `ae4ce7cd…`、platform.guard `1f2cf6c2…`、PAY-SM `b2eb4b06…`。
- 未执行任何生产 Migration、生产 DB 写、真实 Provider 调用、真实资金操作、生产部署。
- 虚构演示账号仅存在于桌面预览副本；正式工作区源码与本次源码包中无账号/口令（baseline 冻结文档中的历史口令记录受 SHA-256 保护，未改）。
- 隔离 PASS 不等于商业上线：`COMMERCIAL_RELEASE: NOT_READY`。
