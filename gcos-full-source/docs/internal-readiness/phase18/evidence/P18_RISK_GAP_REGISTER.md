# P18 风险与差距登记册

本登记册只记录内部验收范围内的真实缺口，不把 Mock / 隔离 PG16 / 虚构账号提升为生产或商业事实。

| ID | 差距 | 当前事实 | 影响 | 处置 |
| --- | --- | --- | --- | --- |
| P18-R01 | 商业 MFA enforce 未授权 | `MFA_ENFORCEMENT_MODE` 仅 off/shadow；Step-up ticket gate 与模式解耦且已生效 | 不等同于生产强制 MFA | 保持 `NOT_AUTHORIZED`，等待创始人明确授权 |
| P18-R02 | 4 项高风险操作无真实 handler | `fee_policy_publish`、`corridor_open`、`permanent_delete`、`key_rotation` 在注册表中为 `NO_REAL_HANDLER` | 无法对这些声明操作做运行时强制；不得伪造端点 | 真实端点出现时同步加装饰器与负向测试 |
| P18-R03 | 完整人工 tab-order 走查未完成 | 五个弹窗有统一焦点陷阱，画布有键盘快捷键，静态回归通过；未逐面板人工走查 | 可访问性存在未量化残余 | 下一轮安排人工走查并归档结果 |
| P18-R04 | 生产 Provider / Corridor / 合同 / KYC / KYB 未闭合 | Airwallex 能力矩阵仍 `PENDING_PROVIDER_CONFIRMATION`，Sandbox 未执行 | 真实资金与跨境收款不可用 | 不接真实资金，等待合同、Sandbox 与授权 |
| P18-R05 | 生产数据库与在线 cutover 未授权 | 默认 memory/shadow；Ops/lifecycle 的 postgres 模式仅在隔离环境验证 | 不能把隔离 PASS 当生产持久化完成 | 保持默认，cutover 需新授权 |
| P18-R06 | V2 Migration 控制表仍有历史未回填项 | 文件级 54/54 PASS、V2 静态 11/11 PASS；控制表写入属于受控运行操作 | 运行态账本与文件账本不完全一致 | 仅记录，不在本阶段写生产控制表 |
| P18-R07 | 生产邮件、实名复核、真实工单未授权 | 所有通知为本地模拟，令牌按 fail-closed  suppression 处理 | 账户闭环与客服闭环不完整 | 不接生产邮件/身份资料 |
| P18-R08 | 视觉基线不是严格像素 diff | DOM 指标 + 12/12 PNG SHA-256 + 人工逐张复核 | 像素级回归无法自动判定 | 记录为方法学差距，不冒充像素回归 |
| P18-R09 | 永久删除保持禁用 | `permanentDeleteAllowed` 恒 false，无删除端点可装饰 | 数据主体删除端到端能力未完成 | 保持 fail-closed，等待法务与授权 |
| P18-R10 | 前端构建依赖安全删除守卫 | 构建阶段需 `CODEBUDDY_SAFE_DELETE_ENABLED=0` 绕过 `.next` 热更新文件冲突 | 构建门禁需要专用环境说明 | 已在门禁用日志中明确，不修改全局守卫 |

## 判定

```text
ALL_GAPS_DISCLOSED: PASS
COMMERCIAL_RELEASE: NOT_READY
```
