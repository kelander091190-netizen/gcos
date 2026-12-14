# GCOS M0-01 · 15 环境与部署计划（v2.2-R2）

> 仅工程设计，不含实现代码。本文件落实 `03_ARCHITECTURE.md` §13 与 ADR-011：**WorkBuddy 沙箱不能默认作为生产数据库与生产密钥存储**。具体云厂商/区域/主体为 OPEN（OPEN-M0-01），本阶段不决定。

## 1. 环境分层

| 环境 | 用途 | 数据来源 | 密钥 | 网络 | Provider |
| --- | --- | --- | --- | --- | --- |
| Sandbox（WorkBuddy） | 设计、开发、自动化测试、本地预览 | 合成/匿名测试数据 | 仅占位符，禁止真实密钥 | 隔离，不可直连生产 | A=Mock only |
| Dev | 集成开发 | 合成数据 | 开发密钥（Secret Manager） | 独立 | A=Mock |
| Staging | UAT、contract test、恢复演练 | 脱敏数据 | staging 密钥 | 独立，禁生产数据 | A=Mock；B 可 sandbox 测试 |
| Production | 真实交易（受 LTP Gate 控制） | 真实数据 | 生产密钥（Secret Manager） | 受控，最小权限 | A/B 依 capability 批准 |

**铁律**：
1. 沙箱不得承载生产数据库、生产密钥、Provider 生产凭证、真实资金数据。
2. 沙箱出现的任何真实 secret 一律视为泄露，立即轮换并记录事件。
3. 各环境凭证隔离，禁止跨环境复用；沙箱不可直连 staging/production。
4. B 路径在 staging 仅做 sandbox contract test，不构成真实资金流。

## 2. 生产数据库与状态存储要求

- PostgreSQL 生产实例：独立部署，启用 RLS、PITR/WAL 备份、只读副本、最小权限角色、审计日志。
- Redis 生产实例：仅队列/缓存/限流，非事实源；与沙箱 Redis 隔离。
- 对象存储：私有、版本控制、对象锁、key 含 tenant_id、预签名短效。
- 所有生产状态写操作具备审计；备份恢复演练纳入 M7 Gate。

## 3. 密钥管理（Secret Manager）

- 密钥只存经批准的 Secret Manager，按环境分域，运行时注入，不进入源码/Git/日志/文档/AI 对话。
- Provider 凭证（A/B）、FX 源凭证、数据库/Redis 凭证、对象存储凭证分类管理，最小权限与轮换策略。
- CI/CD 以短期凭证访问，禁止长期明文密钥进流水线变量。

## 4. 部署流程与 Gate（R2.1 明确定义，无空白章节）

```
[PR 合入] → CI: typecheck/lint/unit/integration/contract + Secret 扫描
   → [Dev 部署] → 自动化冒烟
   → [Staging 部署] → UAT + contract test + 恢复演练 + 故障注入
   → [Go/No-Go 评审]（法务/财务/安全/Provider/创始人）
   → [Production 部署] → 受控灰度 + 监控 + kill switch
```

| Gate | 阶段 | 通过条件（明确定义） | 未通过行为 |
| --- | --- | --- | --- |
| G-CI | PR→Dev | typecheck/lint/unit/integration/contract 全通过；Secret 扫描 0 命中；关键分支覆盖率达标 | 阻断合入 |
| G-DEV | Dev→Staging | 自动化冒烟通过；IDOR/租户隔离测试通过 | 阻断晋级 |
| G-STA | Staging→Go/No-Go | UAT 通过；contract test 通过；备份恢复演练成功；故障注入（Redis 丢消息/Relay 崩溃）下 outbox 可恢复 | 阻断晋级 |
| G-LIVE | Go/No-Go→Production | EXT-004/005/006/009 等关键决策确认；相关 capability = APPROVED_LIVE_LIMITED + evidence 齐全；LTP 签字；小额试点限额配置；kill switch 就绪 | 保持 Mock/禁用 Live |
| G-PROD | Production 灰度 | 灰度限额内逐笔对账通过；监控无 P0 告警；异常一键回滚 | 停止灰度、回滚 |

- **回滚**：每次部署带可回滚版本与 DB migration 回滚/补偿；财务变更需版本化与快照保留。
- **可观测**：metrics/log/trace 齐全，P0/P1 告警与值班（见 10_TEST_STRATEGY）。
- **消息通道 Gate（R2.1 新增）**：因 `OPEN-M0-07/08`（消息通道持久化选型）未决，G-STA 的故障注入项当前**无法通过验证**——在通道选型确认前，不得宣称"队列数据丢失恢复"已在生产级验证；默认以 PostgreSQL outbox 轮询为权威路径，此项列为持续 OPEN。

## 5. P0 与 P0.5/P1/P2 的部署区分

- 首版部署只启用 P0 模块（见 16 矩阵）；P0.5/P1/P2 功能开关默认关闭，不随首版上线。
- Feature Flag 按环境分级，生产默认关闭未批准能力与非 P0 功能。
- SUB-003（P1 按比例计费）与 USAGE-002/003（P1 超额计费/资源账单）功能开关首版默认关闭（见 16 §3/§4）。

## 6. 与检查项的对应

- **沙箱非生产**：§1 铁律明确沙箱边界，回应 R2 修订第 12 项。
- **未获批能力标记 enabled**：生产 capability 默认 false；仅 evidence + Gate G-LIVE 通过后可开，回应检查项 6。
- **P0.5 误入首版**：§5 部署区分 + 16 矩阵，回应检查项 7。
- **部署文件完整性检查（附加检查 8）**：本文所有章节（§1–§6）均有实质内容，无空白章节；§4 代码块与 Gate 表均已定义、无空代码块；G-CI/G-DEV/G-STA/G-LIVE/G-PROD 五个 Gate 全部定义通过条件与未通过行为，无未定义 Gate。

> **仅设计声明（未经实测）**：本文件的环境隔离、Gate 通过条件、故障注入恢复均为**设计要求**；实际执行与测试属 M1+，当前未执行、不宣称通过。
