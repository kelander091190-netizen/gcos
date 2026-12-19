# 00 — Phase38 R1 集中补修总览

任务编号：`GCOS-PHASE38-R1-TRUSTED-SUBSCRIPTION-QUOTA-AND-DR-REMEDIATION-001`  
基线 commit：`ed857230966a7e986cdb3943f70438edf31db3dc`  
交付分支：`delivery/internal-closure-full-source-20261219`  
实现提交：`6c7e22a4bf524bc9800c83ce630227a23053d06a`（源码、测试、01–10 文档与证据）
最终文档提交：见同分支后续 `docs` commit（本目录 `11_FINAL_REMEDIATION_REPORT.md`）

## 执行范围

本轮只处理 Phase38 独立审计确认的六个缺陷，没有重新做完整盘点，没有新开平行订阅系统，没有回退上一轮已通过的 PostgreSQL 续费幂等持久化。

## 前置安全门

- 只读核查 `I:\GCOS\CURRENT`，权威 verify 退出码 1，确认其不能证明可恢复。
- 没有删除、清理、覆盖或重建 CURRENT。
- 在 `I:\GCOS_R1_SAFETY_20261219D` 创建独立安全备份。
- 安全备份 bootstrap 与独立 verify 均退出码 0：34,439 文件、key 44/44、restore sample 35/35、manifest/count/bytes/metadata 全 PASS。
- 完成上述安全门后才修改源码。

## 四项 P0 修复

1. **P0-01 套餐权威化**：服务端 `plan-catalog.ts` 生成 `PlanSnapshot`，客户端只能提交 `planId`/`planVersion`。
2. **P0-02 可信续费**：商户端只允许 `RENEW_START`；`RENEW_SUCCEEDED` 只能由平台守卫的内部事件入口提交，并显式 `INTERNAL_SIMULATION`。
3. **P0-03 可信用量**：商户用量事件入口移除；服务端从成功业务事实派生 `eventId`、`metric`、`quantity`、`tenantId`、`occurredAt`。
4. **P0-04 权威配额**：从套餐目录 → 订阅快照 → usageLimits → 可信用量 → 服务端判断；提供 reserve/confirm/release 与业务动作前拦截。

## 验证结果摘要

- 20 项 SaaS E2E：20 passed / 0 skipped，退出码 0。
- PG16 真实持久化：2 passed，退出码 0。
- RLS 跨租户：PASS，退出码 0。
- 全仓测试：API 2147 passed、Web 344 passed、Worker 22 passed，退出码 0。
- Root typecheck / API build / Worker build / lint：PASS。
- 隔离恢复演练：40/40 PASS，退出码 0。
- CURRENT 备份差异：已解释；BACKUP_INTEGRITY 仍为 PARTIAL，未擅自修复 CURRENT。

## 最终状态

- SUBSCRIPTION：PASS
- ENTITLEMENT：PASS
- TRUSTED_RENEWAL：PASS
- USAGE_METERING：PASS
- QUOTA_ENFORCEMENT：PASS
- PG_PERSISTENCE：PASS
- RLS_SECURITY：PASS
- BACKUP_INTEGRITY：PARTIAL
- RESTORE_DRILL：PASS
- ENGINEERING：PASS_WITH_GAPS
- COMMERCIAL_READINESS：NOT_READY
- DEPLOYMENT_READINESS：NOT_READY

本轮到此停止，等待 ChatGPT 独立代码审计；不自行宣布商业上线通过。
