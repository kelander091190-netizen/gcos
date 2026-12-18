# 交付 5 — 外部阻塞与授权阻塞

## 外部 Provider 阻塞（EXT，20 项内部已验收）

- **ORD-005** 委托履约阶段：委托履约阶段源码+测试齐备，但完整里程碑为P0.5降级且需ChatGPT决策；运行态未验证
- **ORD-009** 退款申请与售后入口：退款申请入口已实现且测试PASS；真实退款资金受Provider阻断(EXT-02)，内部能力验收通过
- **FEE-006** 退款、取消与费用冲回：退款/取消费用冲回内部状态机+测试PASS；真实资金冲回受Provider阻断，内部能力验收通过
- **PAY-008** 部分退款与全额退款：部分/全额退款源码+隔离PG16通过；真实Provider退款受阻断，内部能力验收通过
- **SUB-001** 套餐与功能 entitlement：PlanSnapshot/entitlement domain+Repository(内存/PG)+Controller已接线且测试PASS；subscription表/API生产运行受schema授权(DEC)约束，内部能力验收通过
- **SUB-002** 订阅生命周期与账单：生命周期状态机domain+repo+controller已实现测试PASS；persistence/billing生产受schema授权约束
- **SUB-003** 套餐升级／降级／取消：升降级preview标记lost entitlements且INTERNAL_SIMULATION；商业价格未决策(DEC)，不虚构价格
- **SUB-004** 套餐权限执行：entitlement检查domain+controller已实现测试PASS；API enforcement/persistence生产受schema授权约束
- **USAGE-001** 资源事件计量：事件幂等+校验domain已实现测试PASS；durable repository注入生产受schema授权约束
- **USAGE-002** 额度、警告与超额：配额评估domain已实现测试PASS；alert持久化/阈值未接线(受schema约束)
- **USAGE-003** 资源费用账单：用量账单domain已实现(NOT_PRICED/monetaryEffect NONE)测试PASS；计费策略未决策(DEC)，不虚构价格
- **FILE-003** 隔离区与恶意软件扫描：API侧隔离+入队+扫描状态机已实现测试PASS；最终判定依赖外部ClamAV Worker运行态(EXT-04)
- **NOT-001** 通知模板和渠道：通知模板+outbox内部实现测试PASS；真实邮件/短信渠道未接(EXT-06)
- **NOT-003** 通知偏好与退订：偏好/退订domain已实现测试PASS，安全通知不可退订；模板投递NOOP+外部渠道未授权(EXT-06)
- **SEC-002** 认证和授权防护：认证授权防护部分实现(测试SKIP)，Provider权威回查子项缺失且需ChatGPT决策
- **SEC-004** 密钥、加密与敏感资料：TOTP/加密/HMAC密钥部分实现测试PASS；Provider密钥状态模型缺失(EXT)
- **NEW_GAP-001** 租户上下文 GUC 可由 gcos_app 伪造（app.tenant_id 非 DB 边界）：租户GUC可被gcos_app伪造，属数据库安全边界需DEC-02决策；不擅自改RLS/迁移
- **NEW_GAP-002** 16 个 SECURITY DEFINER 函数 owner 仍为超级用户 migadmin：16个SECURITY DEFINER函数owner为migadmin，属DEC-01决策(0067/0068冻结)，不擅改owner
- **NEW_GAP-003** ops_sla_rule / media_channel_provider 存在 USING true 全域读策略：ops_sla_rule/media_channel_provider存在USING true全域读，属DEC-02 RLS决策，不擅改策略
- **NEW_GAP-004** gcos_reconciliation_case_list_v2 仍可被 gcos_app EXECUTE 且函数体读平台 GUC：gcos_reconciliation_case_list_v2可被gcos_app EXECUTE且读平台GUC，属DEC-01/02函数权限决策

## 授权/决策阻塞（DEC-01~07、0067/0068、冻结迁移）
- 0067/0068 平台函数权限切换、35 张无 RLS 表整改、19 张可 DELETE 表、Step-up 多实例共享存储、账户关闭不可变记录边界：需 ChatGPT/创始人决策。
- Migration 0028/0042/0043/0067/0068：未授权，未执行。MFA enforce 保持 Shadow，Ledger 阶段 B 未启动。
- OPS-005 生产灾备：需书面授权（草案 GCOS-DR-BCP-001 P1–P6）。