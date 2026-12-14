# GCOS M1-A · 工程验收矩阵（Acceptance Matrix）

> 状态：**PROPOSAL（待创始人书面批准）· v2 第二輪工程審查修訂**。本文件是 M1-A 启动申请的配套矩阵，**未修改任何已冻结基线文件**。
>
> 字段定义（11 项，本轮补齐）：任务编号 / Requirement ID / 基线文件及章节 / 实现范围 / 非目标 / 测试案例 / 验收条件 / 测试证据类型 / 前置依赖 / 风险等级 / 状态。
>
> 纪律：实测才通过；文件审查/静态检查/AI 自评不算实际测试。验收条件一律可客观判定（命令退出码、计数、断言结果），禁止「功能正常」「安全可靠」「符合预期」等模糊表述。B 路径全部 `DISABLED`、`live_enabled=false`；本矩阵不含真实资金/密钥/Provider 连接。
>
> 状态值：`PROPOSED`=拟议未执行；`DEFERRED`=明确延后；`PROPOSED` 表示尚未实测，不得视为 Done。

---

## 1. 工程任务验收矩阵（M1-A 底座，11 字段）

| 任务编号 | Requirement ID | 基线文件及章节 | 实现范围（A 层） | 非目标（B/C 层） | 测试案例 | 验收条件（客观可判定） | 测试证据类型 | 前置依赖 | 风险等级 | 状态 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| T-01 基线与仓库 | （无业务 ID；工程约束） | Manifest §4/§5/§7；11 §4 DoR/DoD | Git init + 分支策略 + `verify-baseline.sh`（Manifest 全量哈希校验）+ monorepo 骨架 | 不建业务代码；不改冻结基线 | `verify-baseline.sh` 对 19+PRD 实算 | 脚本退出码=0；MISMATCH=0、MISSING=0；.gitignore 命中 `.env`/`*KEY*` 规则 | 命令 stdout/stderr + 校验报告 | 基线核对 PASS（已完成） | 低：基线漂移 | PROPOSED |
| T-02 三端骨架 + 唯一 API | SEC-002、ADM 审计底座 | 03 §2/§7、ADR-001 | Next.js/NestJS/Worker 骨架；唯一 API 边界；health 端点；幂等中间件 | 不复制业务规则到 BFF/前端；不实现 K2–K8 流程 | T-UNIT-API；契约测试 healthLive/healthReady | 三端进程可启动且 health 返回 200；契约测试 26 operationId 全部匹配；前端无业务规则分支 | 测试报告 + 进程日志 + diff | T-01 | 中：业务规则误落前端/BFF | PROPOSED |
| T-03 租户上下文 + RBAC | AUTH-001~007、TEN-001~006、BASE-008(ULID) | 03 §4、05 RBAC、16 §3.4；BASE-008 | 认证、tenant context 服务端建立、RBAC 裁决、ULID/审计字段 | 客户端 tenant_id 不作授权依据；不实现隐私导出/注销(P1) | T-R05、T-R13、T-R14；IDOR 矩阵 | 伪造/注入 tenant_id 的越权请求数=0 成功；上下文缺失默认拒绝返回 0 行；IDOR 矩阵拒绝率=100% | 测试报告 + 请求/响应日志 | T-02；BASE-008 | 高：越权/伪造 | PROPOSED |
| T-04 RLS 数据库实施 | TEN-001~006、SEC-001~006 | 03 §4.1/§4.1.2/§18、ADR-002/013；冻结 CHECK-02 | PG dev + migrations；逐表 ENABLE+FORCE RLS；非 BYPASSRLS 角色；DEFINER 受控 | 不放宽 RLS；高权限角色不用于应用连接 | T-R01~R18（18 项全测） | 18 项断言全过；pg_roles 查询应用角色 rolsuper=false 且 rolbypassrls=false；relrowsecurity+relforcerowsecurity 逐表=true | 测试报告 + SQL 查询结果 + 审计记录 | T-03；OPEN-M0-06（字段）；DR-M1A-001（归属，OPEN） | 高：跨租户泄露/RLS 旁路 | PROPOSED |
| T-05 Outbox/Inbox/Receipt | （横切机制；支撑 K4/K5/K8） | 14 §3/§4.1、ADR-003/012/014；冻结 CHECK-01 | Outbox/Inbox/ConsumerReceipt 表 + Relay/Dedup Worker；单事务三合一；ConsumerSetVersion；Backfill | 不宣称 Exactly-once；不建真实资金事实表 | §9.1 场景 1~6；T-OUT-01~09 | 6 场景预期状态与实际 DB 状态逐项一致；场景4 业务状态二次变更计数=0；无事件丢失（Outbox 行数守恒） | 故障注入脚本输出 + DB 快照 + 幂等断言 | T-04；OPEN-M0-07/08/09（PG 轮询先行） | 高：事件丢失/重复执行 | PROPOSED |
| T-06 文件服务 + DownloadGrant | FILE-001~005/007、SUB-004、USAGE-001 | 03 §19、14 §7、ADR-015；冻结 CHECK-03 | File metadata（RLS）+ 私有对象存储(dev MinIO)租户路径 + DownloadGrant 五项校验 + 不可变 UsageEvent 表 | 不实现完整交付业务；不宣称即时撤销/存储端限次 | T-FILE-01~06 | 五项校验断言全过；跨租户下载成功数=0；UsageEvent 更新/删除尝试被拒（不可变） | 测试报告 + grant 校验日志 + DB 约束断言 | T-04/T-05；OPEN-M0-10 | 中高：越权下载/撤销边界 | PROPOSED |
| T-07 Capability 开关 + Mock Adapter | PAY（底座部分）、ADM-004 | 03 §8、ADR-007；08/09；10 §10 | CapabilityRegistry（独立开关，默认 disabled）；Provider Adapter 接口 + Mock 实现（`provider_mode: mock`） | B 路径不启用；不接真实 Provider；不用真实密钥 | T-MOCK-01~04 | B 路径 capability 全部 disabled、live_enabled=false（配置项断言）；Mock 响应含 `provider_mode:mock`；真实连接尝试数=0 | 配置断言 + Mock 响应样本 + Secret 扫描报告 | T-05；EXT-002（仅登记不决定） | 中：Mock 伪装/能力误启 | PROPOSED |
| T-08 CI/CD + 质量门禁 | （工程约束；支撑全 P0 DoD） | 15 §4 G-CI/G-DEV；10；03 §6 | CI 配置（typecheck/lint/unit/integration/contract/secret scan）+ G-CI/G-DEV + 日志/监控 + dev 备份恢复 | 不执行 Staging/生产部署；不触碰 G-LIVE/G-PROD | T-CI-01~05；覆盖率门槛；Secret 扫描 | G-CI 全部 job 退出码=0；Secret 扫描命中数=0；备份恢复演练校验和一致（dev） | CI 运行日志 + 扫描报告 + 恢复校验输出 | T-01~T-07 | 中：门禁失效/密钥泄露 | PROPOSED |
| T-09 业务切片排期（不在 M1-A） | K2–K8 全部 P0（见附录） | 11 §2 K1–K8；16 §2 | **仅登记映射，不实现**；建立后续 M2–M8 的 DoR 依赖清单 | 不进 M1-A 任何代码/表/API | — | M1-A 代码库 K2–K8 业务实现文件数=0；依赖决策登记于 12 与 DR-M1A-001 | 代码审查 + 依赖清单 | EXT/BASE/DR-M1A-001 决策 | 中：范围蔓延 | DEFERRED |

> 说明：T-03/T-04 在附录中按模块细分（AUTH/TEN/SEC 分别标注），上表为合并表述；编号与附录状态一致。

---

## 2. 测试案例编号索引（须实际执行，未执行不算通过）

| 编号组 | 覆盖 | 来源 |
| --- | --- | --- |
| T-R01~R12 | 多租户 RLS 12 项基础 | Proposal §8；冻结 CHECK-02 |
| T-R13 | 新交易/既有交易/连接池重用的 tenant context 隔离 | Proposal §8 本轮新增 |
| T-R14 | SQL Injection 对 tenant context 的影响 | Proposal §8 本轮新增 |
| T-R15 | SECURITY DEFINER 呼叫权限与执行上下文 | Proposal §8 本轮新增 |
| T-R16 | 分区子表 RLS | Proposal §8 本轮新增 |
| T-R17 | 数据库角色最小权限 | Proposal §8 本轮新增 |
| T-R18 | 高权限授权撤销与稽核 | Proposal §8 本轮新增 |
| 场景 1~6 | Relay 崩溃/通道丢失/Consumer 崩溃各时点/重复事件+ConsumerSet/Gap+Replay（七维度） | Proposal §9.1；14 §3.8~§3.11 |
| T-OUT-01~09 | 重复、5 类崩溃时点、消息丢失、重试/DLQ、Replay、Gap、Receipt 缺口、ConsumerSetVersion、Backfill | Proposal §9；14 §3 |
| T-FILE-01~06 | 租户归属/履约状态/版本资产关联/扫描状态/Grant 有效期/撤销边界 | Proposal §10；14 §7.4 |
| T-MOCK-01~04 | provider_mode 标识、无真实连接、B disabled、幂等 | Proposal §10 |
| T-CI-01~05 | 门禁绿、覆盖率、Secret 0 命中、备份恢复、故障注入（部分持续 OPEN） | Proposal §11/§12 |

---

## 3. P0 Requirement ID 逐条覆盖附录（102 条）

> 本附录 102 条与 RTM（02）权威 P0 集合逐条一致：已分类 102、未分类 0、重复 0、遗漏 0（RTM 追踪维度 PASS 102/102）。「M1-A 状态」仅为工程排期维度，不改变 PRD 优先级。主归属 K 切片的 FAIL/WARN 项见 Proposal §3.4 与 DR-M1A-001，不在本附录内自行修改。

| Requirement ID | 模块 | 工程任务 | 里程碑 | M1-A 状态 |
| --- | --- | --- | --- | --- |
| AUTH-001 | 身份与账户 | T-02 | S2 | M1-A 实现底座+基础 |
| AUTH-002 | 身份与账户 | T-02 | S2 | M1-A 实现底座+基础 |
| AUTH-003 | 身份与账户 | T-02 | S2 | M1-A 实现底座+基础 |
| AUTH-004 | 身份与账户 | T-02 | S2 | M1-A 实现底座+基础 |
| AUTH-005 | 身份与账户 | T-02 | S2 | M1-A 实现底座+基础 |
| AUTH-006 | 身份与账户 | T-02 | S2 | M1-A 实现底座+基础 |
| AUTH-007 | 身份与账户 | T-02 | S2 | M1-A 实现底座+基础 |
| TEN-001 | 多租户与团队 | T-02 | S2 | M1-A 实现底座+基础 |
| TEN-002 | 多租户与团队 | T-02 | S2 | M1-A 实现底座+基础 |
| TEN-003 | 多租户与团队 | T-02 | S2 | M1-A 实现底座+基础 |
| TEN-004 | 多租户与团队 | T-02 | S2 | M1-A 实现底座+基础 |
| TEN-005 | 多租户与团队 | T-02 | S2 | M1-A 实现底座+基础 |
| TEN-006 | 多租户与团队 | T-02 | S2 | M1-A 实现底座+基础 |
| ONB-001 | 商户准入 | T-09 | M2 | 后续里程碑(底座支撑) |
| ONB-002 | 商户准入 | T-09 | M2 | 后续里程碑(底座支撑) |
| ONB-003 | 商户准入 | T-09 | M2 | 后续里程碑(底座支撑) |
| ONB-004 | 商户准入 | T-09 | M2 | 后续里程碑(底座支撑) |
| STORE-001 | 店铺与建站 | T-09 | M2 | 后续里程碑 |
| STORE-002 | 店铺与建站 | T-09 | M2 | 后续里程碑 |
| STORE-004 | 店铺与建站 | T-09 | M2 | 后续里程碑 |
| STORE-005 | 店铺与建站 | T-09 | M2 | 后续里程碑 |
| STORE-008 | 店铺与建站 | T-09 | M2 | 后续里程碑 |
| CAT-001 | 商品与目录 | T-09 | M2 | 后续里程碑 |
| CAT-002 | 商品与目录 | T-09 | M2 | 后续里程碑 |
| CAT-003 | 商品与目录 | T-09 | M2 | 后续里程碑 |
| CAT-004 | 商品与目录 | T-09 | M2 | 后续里程碑 |
| CAT-005 | 商品与目录 | T-09 | M2 | 后续里程碑 |
| CAT-009 | 商品与目录 | T-09 | M2 | 后续里程碑 |
| BUY-001 | 买家结账 | T-09 | M3 | 后续里程碑(依赖EXT-004/005/010) |
| BUY-002 | 买家结账 | T-09 | M3 | 后续里程碑(依赖EXT-004/005/010) |
| BUY-003 | 买家结账 | T-09 | M3 | 后续里程碑(依赖EXT-004/005/010) |
| BUY-004 | 买家结账 | T-09 | M3 | 后续里程碑(依赖EXT-004/005/010) |
| BUY-005 | 买家结账 | T-09 | M3 | 后续里程碑(依赖EXT-004/005/010) |
| BUY-006 | 买家结账 | T-09 | M3 | 后续里程碑(依赖EXT-004/005/010) |
| BUY-007 | 买家结账 | T-09 | M3 | 后续里程碑(依赖EXT-004/005/010) |
| BUY-008 | 买家结账 | T-09 | M3 | 后续里程碑(依赖EXT-004/005/010) |
| BUY-009 | 买家结账 | T-09 | M3 | 后续里程碑(依赖EXT-004/005/010) |
| ORD-001 | 订单与履约 | T-09 | M4/M6 | 后续里程碑(编排者，依赖事件链) |
| ORD-002 | 订单与履约 | T-09 | M4/M6 | 后续里程碑(编排者，依赖事件链) |
| ORD-003 | 订单与履约 | T-09 | M4/M6 | 后续里程碑(编排者，依赖事件链) |
| ORD-004 | 订单与履约 | T-09 | M4/M6 | 后续里程碑(编排者，依赖事件链) |
| ORD-005 | 订单与履约 | T-09 | M4/M6 | 后续里程碑(编排者，依赖事件链) |
| ORD-006 | 订单与履约 | T-09 | M4/M6 | 后续里程碑(编排者，依赖事件链) |
| ORD-008 | 订单与履约 | T-09 | M4/M6 | 后续里程碑(编排者，依赖事件链) |
| ORD-009 | 订单与履约 | T-09 | M4/M6 | 后续里程碑(编排者，依赖事件链) |
| FEE-001 | 费用与费率 | T-09 | M3/M4 | 后续里程碑(依赖EXT-005) |
| FEE-002 | 费用与费率 | T-09 | M3/M4 | 后续里程碑(依赖EXT-005) |
| FEE-003 | 费用与费率 | T-09 | M3/M4 | 后续里程碑(依赖EXT-005) |
| FEE-004 | 费用与费率 | T-09 | M3/M4 | 后续里程碑(依赖EXT-005) |
| FEE-005 | 费用与费率 | T-09 | M3/M4 | 后续里程碑(依赖EXT-005) |
| FEE-006 | 费用与费率 | T-09 | M3/M4 | 后续里程碑(依赖EXT-005) |
| PAY-001 | 支付与Provider | T-03 | S3/S4/M4 | Mock Adapter 底座 M1-A；支付流程 M4(依赖EXT-002/006/009) |
| PAY-002 | 支付与Provider | T-03 | S3/S4/M4 | Mock Adapter 底座 M1-A；支付流程 M4(依赖EXT-002/006/009) |
| PAY-003 | 支付与Provider | T-03 | S3/S4/M4 | Mock Adapter 底座 M1-A；支付流程 M4(依赖EXT-002/006/009) |
| PAY-004 | 支付与Provider | T-03 | S3/S4/M4 | Mock Adapter 底座 M1-A；支付流程 M4(依赖EXT-002/006/009) |
| PAY-005 | 支付与Provider | T-03 | S3/S4/M4 | Mock Adapter 底座 M1-A；支付流程 M4(依赖EXT-002/006/009) |
| PAY-006 | 支付与Provider | T-03 | S3/S4/M4 | Mock Adapter 底座 M1-A；支付流程 M4(依赖EXT-002/006/009) |
| PAY-007 | 支付与Provider | T-03 | S3/S4/M4 | Mock Adapter 底座 M1-A；支付流程 M4(依赖EXT-002/006/009) |
| PAY-008 | 支付与Provider | T-03 | S3/S4/M4 | Mock Adapter 底座 M1-A；支付流程 M4(依赖EXT-002/006/009) |
| PAY-010 | 支付与Provider | T-03 | S3/S4/M4 | Mock Adapter 底座 M1-A；支付流程 M4(依赖EXT-002/006/009) |
| PAY-011 | 支付与Provider | T-03 | S3/S4/M4 | Mock Adapter 底座 M1-A；支付流程 M4(依赖EXT-002/006/009) |
| PAY-012 | 支付与Provider | T-03 | S3/S4/M4 | Mock Adapter 底座 M1-A；支付流程 M4(依赖EXT-002/006/009) |
| PAY-013 | 支付与Provider | T-03 | S3/S4/M4 | Mock Adapter 底座 M1-A；支付流程 M4(依赖EXT-002/006/009) |
| PAY-014 | 支付与Provider | T-03 | S3/S4/M4 | Mock Adapter 底座 M1-A；支付流程 M4(依赖EXT-002/006/009) |
| FIN-001 | 财务与对账 | T-03 | M8 | ledger append-only 机制底座 M1-A；对账流程 M8 |
| FIN-002 | 财务与对账 | T-03 | M8 | ledger append-only 机制底座 M1-A；对账流程 M8 |
| FIN-003 | 财务与对账 | T-03 | M8 | ledger append-only 机制底座 M1-A；对账流程 M8 |
| FIN-004 | 财务与对账 | T-03 | M8 | ledger append-only 机制底座 M1-A；对账流程 M8 |
| FIN-006 | 财务与对账 | T-03 | M8 | ledger append-only 机制底座 M1-A；对账流程 M8 |
| SUB-001 | SaaS订阅 | T-06 | S2/M1-M4 | 权益判定底座(SUB-004) M1-A；订阅流程后续(Mock) |
| SUB-002 | SaaS订阅 | T-06 | S2/M1-M4 | 权益判定底座(SUB-004) M1-A；订阅流程后续(Mock) |
| SUB-004 | SaaS订阅 | T-06 | S2/M1-M4 | 权益判定底座(SUB-004) M1-A；订阅流程后续(Mock) |
| USAGE-001 | 资源计量 | T-06 | S2 | USAGE-001 不可变事件扩展点 M1-A；计量计费 P1 排除 |
| FILE-001 | 文件与交付存储 | T-04 | S4 | M1-A 文件服务骨架；业务流程 M2 |
| FILE-002 | 文件与交付存储 | T-04 | S4 | M1-A 文件服务骨架；业务流程 M2 |
| FILE-003 | 文件与交付存储 | T-04 | S4 | M1-A 文件服务骨架；业务流程 M2 |
| FILE-004 | 文件与交付存储 | T-04 | S4 | M1-A 文件服务骨架；业务流程 M2 |
| FILE-005 | 文件与交付存储 | T-04 | S4 | M1-A 文件服务骨架；业务流程 M2 |
| FILE-007 | 文件与交付存储 | T-04 | S4 | M1-A 文件服务骨架；业务流程 M2 |
| NOT-001 | 通知 | T-09 | M6 | 后续里程碑 |
| NOT-002 | 通知 | T-09 | M6 | 后续里程碑 |
| SUP-002 | 客服支持 | T-09 | M6 | 后续里程碑 |
| ADM-001 | 平台管理 | T-02 | M2/M7 | ADM-001/002/006/007 后续；审计底座 M1-A |
| ADM-002 | 平台管理 | T-02 | M2/M7 | ADM-001/002/006/007 后续；审计底座 M1-A |
| ADM-003 | 平台管理 | T-02 | M2/M7 | ADM-001/002/006/007 后续；审计底座 M1-A |
| ADM-004 | 平台管理 | T-02 | M2/M7 | ADM-001/002/006/007 后续；审计底座 M1-A |
| ADM-006 | 平台管理 | T-02 | M2/M7 | ADM-001/002/006/007 后续；审计底座 M1-A |
| ADM-007 | 平台管理 | T-02 | M2/M7 | ADM-001/002/006/007 后续；审计底座 M1-A |
| GEO-001 | 全球市场准入 | T-09 | M2/M6 | 后续里程碑(底座支撑) |
| GEO-003 | 全球市场准入 | T-09 | M2/M6 | 后续里程碑(底座支撑) |
| GEO-004 | 全球市场准入 | T-09 | M2/M6 | 后续里程碑(底座支撑) |
| GEO-005 | 全球市场准入 | T-09 | M2/M6 | 后续里程碑(底座支撑) |
| SEC-001 | 安全与隐私 | T-05 | S2/S5 | M1-A 部分(安全底座)，恢复演练延后 |
| SEC-002 | 安全与隐私 | T-05 | S2/S5 | M1-A 部分(安全底座)，恢复演练延后 |
| SEC-003 | 安全与隐私 | T-05 | S2/S5 | M1-A 部分(安全底座)，恢复演练延后 |
| SEC-004 | 安全与隐私 | T-05 | S2/S5 | M1-A 部分(安全底座)，恢复演练延后 |
| SEC-005 | 安全与隐私 | T-05 | S2/S5 | M1-A 部分(安全底座)，恢复演练延后 |
| SEC-006 | 安全与隐私 | T-05 | S2/S5 | M1-A 部分(安全底座)，恢复演练延后 |
| OPS-001 | 运维与可观测 | T-05 | S5/M7 | 日志监控底座 M1-A；恢复演练/UAT 延后 M7 |
| OPS-002 | 运维与可观测 | T-05 | S5/M7 | 日志监控底座 M1-A；恢复演练/UAT 延后 M7 |
| OPS-003 | 运维与可观测 | T-05 | S5/M7 | 日志监控底座 M1-A；恢复演练/UAT 延后 M7 |
| OPS-004 | 运维与可观测 | T-05 | S5/M7 | 日志监控底座 M1-A；恢复演练/UAT 延后 M7 |

**附录结论**：102/102 P0 ID 在 RTM 与附录中逐条对应（已对应=102、未对应=0、冲突=0）。RTM 追踪维度 **PASS 102/102**；但「主归属 K 切片」维度存在 FAIL（8 条未分配、6 条重复，见 DR-M1A-001）与修订前 Proposal §3 数量口径 FAIL（已在本轮 Proposal §3 自修）。本附录不宣称所有维度 100%，仅就 RTM 追踪与附录覆盖作上述 PASS 判定。

> 本附录由 RTM（02）102 条 P0 行 + Proposal §3 映射生成；状态为建议排期，待创始人批准后生效。

