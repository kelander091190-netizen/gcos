# 交付 7 — 安全整改与验证

## 上一轮审计遗留（本轮承接并纳入验收）

- **Step-up 完整操作目标绑定**：ticket 绑定 operation+handler+method+route+path+query+resourceId；不同 handler/参数 fail-closed；本轮全量回归通过（已实现，未改动）。
- **账户关闭并发保护**：CLOSED 状态写入前同事务重检全部业务义务，新义务出现即回滚；本轮全量回归通过（已实现，未改动）。
- **验收脚本退出码传播**：FAIL>0 非零退出（已修复，未改动）。
## 本轮新增安全边界（FIN-005）
- 导出端点受 `platform:ledger:read` 权限保护；未锁定期间拒绝导出；导出行保留 factMode 标签，SIMULATED 不冒充已验证事实；无 ledger 写入、无资金移动。
## 敏感证据风险
- 历史已提交证据中的临时 token/明文测试密码/本地路径：按约束不改写远端历史；隔离环境会话自然过期；建议后续证据脱敏规范（沿用上一轮记录）。
## 约束遵守
- 未绕过 RLS/RBAC/MFA/Capability Gate；MFA enforce 保持 Shadow；未启动 Ledger 阶段 B；未改 main/强推/合并 PR。