# Phase36/37 E 组 — 威胁模型草案（02_THREAT_MODEL）

TASK_ID: `GCOS-P36P37-E-SEC-01`（草案）
角色: security-lead
日期: 2026-12-13
方法: STRIDE + 租户边界/资金边界/凭据边界分析；基于 `01_ASSET_INVENTORY.md` 实测资产。
状态: **草案（Task #6 交付）**；具体缓解验证与残余风险定级在 Task #12 放行后补齐。

---

## 1. 系统边界与信任假设

- **外部行为者**：买家（匿名/登录）、商户（OWNER/STAFF/FINANCE）、平台人员（OWNER/ADMIN/SUPPORT/VIEWER）、攻击者（跨租户、盗会话、伪造回调）。
- **信任边界**：
  1. 浏览器 ↔ API：仅 cookie/httpOnly + CSRF 双提交 + 同源校验；客户端 `tenant_id`/`role` 一律不信任。
  2. API ↔ DB：`gcos_app` 通过 `withTenant` 事务内 `SET LOCAL` 绑定 GUC，RLS 行级隔离 + 170 处 SECURITY DEFINER 收窄权限。
  3. API ↔ 对象存储：预签名 URL，内网 endpoint 不外泄，仅签名 GET。
  4. API ↔ Provider：**A 路径 Mock / B 路径 DISABLED**，无真实 endpoint/密钥/资金流。
  5. 工作区 ↔ 备份区：E 盘唯一权威源，I 盘仅备份；CURRENT 为唯一恢复点。
- **明确排除**：真实身份证件、真实 Provider、生产 DB/部署、绕过 RLS、改冻结文件。

---

## 2. STRIDE 威胁矩阵

| ID | 威胁（STRIDE） | 攻击面 | 现有缓解（实测） | 残留/待验证 |
|---|---|---|---|---|
| T-01 | **Spoofing** 盗会话冒充 | `gcos_session`/`gcos_platform_session` | token 仅存 SHA256 摘要；SessionGuard 校验 revoked/expiry + membership 实时复查；平台走 SECURITY DEFINER | 会话固定/注销后票据失效需 step-up `invalidateSession` 联动验证 |
| T-02 | S 跨租户身份伪造 | header/query/body `tenant_id` | 服务端派生 + `withTenant` ULID 校验 + 99 条 RLS 策略 | 双 GUC 口径不一（平台维），承接 A 组 Task #8 |
| T-03 | **Tampering** 篡改请求 | 写接口 | CSRF 双提交 + Origin/Referer 同源；ValidationPipe 白名单 | **冻结写路径未自动包 CSRF**（残留，需前端接线） |
| T-04 | T 重放高风险操作 | step-up/MFA | 票据单次消费 + 5min TTL + 上下文绑定 + 重放码 `MFA_STEP_UP_REPLAY` | 内存态集群多实例不共享（重启 fail-closed，需一致性评估） |
| T-05 | **Repudiation** 否认操作 | 授权/资金动作 | 24 张 append-only 审计表；拒绝也写审计；审计不可用不转 allow | 审计写入与授权同事务/跨事务边界需专项测 |
| T-06 | **Information Disclosure** 跨租户读 | DB 查询/文件下载 | RLS + `withTenant`；文件五重校验；身份掩码；presign 公网 endpoint fail-closed | 敏感字段脱敏完整性、日志泄露需专项（Task #12 权限审计） |
| T-07 | I 枚举/令牌泄露 | 注册/重置/MFA 恢复 | 反枚举（统一响应+伪 token）；令牌不落日志/响应；仿真投递仅 dev | 错误码 `AUTH_TOKEN_EMAIL_MISMATCH` 等可能泄露状态，需审查 |
| T-08 | I 日志注入/密钥入日志 | 异常处理/限流 | filter 仅记 requestId；rate-limit 不记原始请求；`apiError` 无敏感值 | `String(exception)` 可能含栈/SQL，需脚本扫描确认 |
| T-09 | **DoS** 暴力/洪泛 | 登录/OTP/公开接口 | 失败 5 次锁 15 分钟；Redis Lua 原子限流 + failClosed + 多维桶 | Redis 故障时 fail-closed 可用性 vs 安全需权衡验证 |
| T-10 | **Elevation of Privilege** 越权 | 角色/能力矩阵 | OWNER-only delete/refund/member/settings；FINANCE 不可动资金；平台权限位 DB 派生；MFA 强制高权角色 | 4 项高风险操作 `NO_REAL_HANDLER`（显式事实，非缺口）；需确认无隐式入口 |
| T-11 | EoP MFA 绕过/自批 | 恢复流程 | 人工审核 + 禁自批 + 双因子 + 全会话吊销 + 职责分离 | 审核者权限是否强制 OWNER/ADMIN 需专项验证 |
| T-12 | EoP 平台/商户 cookie 串用 | 双 cookie 域 | 独立 cookie 名 + 独立解析；商户 cookie 无法认证平台 | 需验证 cookie domain/path 隔离与 SameSite=lax 边界 |
| T-13 | T SSRF / 内网探测 | 文件预签名、Provider 出网 | public endpoint env + 协议白名单 + 非开发必配 | Provider 出网 DISABLED，需确认无遗留可配置 endpoint |
| T-14 | T SQLi | 动态查询 | 全参数化 `$1..$n`；无字符串拼接 SQL（静态抽查） | 全量脚本扫描待 Task #12 |
| T-15 | I/T 备份不可恢复 | I:/GOLD CURRENT | 35/35 抽样 PASS；44 key hash 比对 | **元数据滞后 + TSV 反引号 + 末行哈希不一致**（§3），恢复可信度受影响 |

---

## 3. 备份链专项威胁（Task #12 核心）

1. **清单解析失败（T-15a）**：`SOURCE`/`CURRENT_HASH_MANIFEST.tsv` 第 58306、58313 行末两分隔符为字面 `` ` ``（`` `t ``）而非 TAB。按 TAB 切分的校验器会把这两行读成单列 → 校验跳过或误判 → **完整性校验被静默绕过**。修复须改真实 TAB 且保留原文件证据。
2. **统计口径混淆（T-15b）**：`includedFiles=58256` / 清单 58312 行 / CURRENT 实测 58331 文件，三者时点与口径不同。若用错口径做"恢复文件数=元数据数"判定，会误判恢复成功。Task #12 须明确源侧/ CURRENT 侧口径并双向留证。
3. **末行哈希漂移（T-15c）**：路径 `PHASE33_SOURCE_MANIFEST.sha256` 在清单中出现两行不同哈希（`093309ed...` / `0a5357c8...`）。可能是重复条目或源侧更新未同步；若为真实文件变更则 CURRENT 与 SOURCE 不再字节一致，需在可回滚前提下修复并复验。
4. **恢复点完整性（T-15d）**：抽样 35 项 PASS 时点（21:18）早于末次更新（22:28）；须在修复后重跑恢复验证。硬边界：先备份旧 CURRENT 证据、不删除旧 CURRENT、失败可回滚。

---

## 4. 可靠性威胁

| ID | 故障模式 | 影响 | 现有缓解 | 待基准（Task #12） |
|---|---|---|---|---|
| R-01 | DB 连接池耗尽/连接失败 | API 5xx | Pool max=10、idle 30s、优雅关闭 | 连接失败注入、慢查询基准 |
| R-02 | Redis 故障 | 限流不可用 | failClosed → 503（拒绝服务而非放行） | 故障注入下可用性/安全性权衡 |
| R-03 | Worker 重启/积压 | 通知/Outbox 延迟 | Redis 重连、PG outbox source、BullMQ 配置 | 重启恢复、资源泄漏、并发基准 |
| R-04 | 进程重启票据丢失 | 高风险操作需重做 step-up | 内存态 fail-closed（设计如此） | 多实例一致性评估 |
| R-05 | 大页面/W3 编辑器卡顿 | 前端体验 | —（前端组边界） | 性能基准 + 与 frontend-lead 协调 |

---

## 5. 交付物映射（02–08，Task #12 放行后产出）

- `03_PERMISSION_AUDIT.md`：权限矩阵/审计不可绕过/撤销即时生效/step-up 绑定专项。
- `04_PERFORMANCE_REPORT.md`：API、DB 慢查询、页面、W3 编辑器、大页面、并发基准 + 原始日志。
- `05_RELIABILITY_REPORT.md`：Worker、Redis 故障、DB 连接失败、重启恢复、资源泄漏。
- `06_BACKUP_RECOVERY_REPORT.md`：元数据口径、TSV 反引号、末行哈希、可恢复性 + 修复前后证据。
- `07_SECURITY_FIXES.md`：安全修复清单与回滚方案（若 #12 涉及源码变更）。
- `08_EVIDENCE_INDEX.md`：全部原始日志与 SHA256 索引。

---

## 6. 硬边界重申

禁止真实身份证件 / 真实 Provider / 生产 DB / 生产部署；禁止绕过 RLS 或改冻结三文件；禁止删旧 CURRENT 后再生成新备份；禁止破坏旧 CURRENT；修复必须可回滚；禁止删测试或改断言制造 PASS。
