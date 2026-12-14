# P4 恢复协议安全风险评估

任务：`GCOS-MVP05-S2-CREDGEN-PUBLISH-EVIDENCE-RECOVERY-DESIGN-004`

## 1. 评估口径

本评估只针对设计方案，不对现有源码做任何修改。风险分为：

- 安全性风险：是否导致重复 COMMIT、重复发布、重复认证、绕过 D-23/D-24、泄露凭证。
- 完整性风险：是否把非本 op 或外部替换文件误认为合法目标。
- 可用性风险：是否继续出现无法收敛的 Fail-Closed 状态。
- 证据风险：是否削弱 A-16/A-21 或历史 SHA 证据链。

## 2. 方案 A 风险

| 风险 | 等级 | 触发条件 | 控制措施 | 残余风险 |
|---|---|---|---|---|
| `candidate_ref` 泄露 | HIGH | 恢复时必须提供与发布一致的候选凭证；摘要计算在进程内存中执行 | 不写盘、不日志、不输出；复用 D-21 已接受的进程内存边界；失败只输出安全 SQLSTATE | 与 D-21 Option A 相同的内存暴露边界，不新增明文文件类别 |
| 同内容外部替换 | MEDIUM | 攻击者用相同内容替换同 op 目标文件 | 无协议内手段区分；如需区分必须采用方案 B | 接受或转方案 B |
| 错误 candidate_ref 导致拒绝 | MEDIUM | 运维无法提供原候选值 | Fail-Closed；要求人工重新走授权流程 | 可用性下降，但不会误发布 |
| Evidence 双写/竞态 | MEDIUM | 多个 resume 并发 | L1 命名互斥体 + desired-state 比较 + 临时文件原子替换 | 并发进程仍须遵守 L1；恶意绕过不在协议内 |
| 账本状态误判 | HIGH | 账本已有 t08_attempt/success 但 Evidence 仍 false | 明确拒绝 RECONCILE，仅允许 NO_PRECHECK/NOT_ATTEMPTED | 需测试覆盖 |
| 旧 P4 现场误修 | MEDIUM | Journal 非 S0.5/COMMITTED 或 DB 非已提交 | 五向一致 + 状态条件强制 Fail-Closed | 无 |

方案 A 不新增持久化状态，安全风险面较小，但身份绑定弱。

## 3. 方案 B 风险

| 风险 | 等级 | 触发条件 | 控制措施 | 残余风险 |
|---|---|---|---|---|
| 新状态扩展错误 | HIGH | `S0.6/S0.7` 未纳入所有 phase 校验 | 集中更新 `PHASES`、所有状态门禁和回归测试 | 实现阶段风险，需独立审计 |
| receipt 伪造 | HIGH | 有文件写权限者改写目标、Journal、receipt | receipt 自校验 + journal digest + target_sha256 + recovery_id；与既有 Evidence 同属自校验边界 | 不能抵抗同时改写全部证据的恶意写者 |
| 新增字段不兼容 | MEDIUM | 旧 Journal 缺 `target_sha256`/`publish_nonce` | 明确拒绝旧状态或提供方案 A 兼容路径 | 需创始人裁决 |
| 发布意图提前落盘 | MEDIUM | intent 写入后目标始终未发布 | 允许从 tmp 重发一次；tmp 摘要与 intent 绑定 | tmp 丢失时 Fail-Closed，需人工处置 |
| fsync/断电语义 | HIGH | 强杀或断电导致半写/乱序持久化 | 临时文件 + replace + 文件/目录 flush；按阶段校验摘要 | Windows 目录 fsync 仍需实测，不能宣称物理原子 |
| 敏感内容摘要输出 | MEDIUM | 日志或 stderr 打印 target 内容/摘要 | 摘要只用于内存比较，不进入 stdout/stderr/报告 | 实现时必须专项测试 |

方案 B 完整性更强，但实现面和审计面更大。

## 4. 对既有决策与能力的影响

| 对象 | 影响 | 结论 |
|---|---|---|
| D21–D24 | 不修改条款、选项、签署、风险接受 | 无影响 |
| DL-01 | 不新增/修改决策链接或签署证据 | 无影响 |
| D-21 Option A | 方案 A 在内存中计算 candidate_ref 摘要；方案 B 不要求恢复时提供 candidate_ref | 不新增临时明文文件类别；仍需明确内存边界披露 |
| D-23 Advisory Lock | L1/L2 保留，恢复仍需锁 | 无影响 |
| D-24 两次认证 | precheck 与独立 T-08 不替代、不合并 | 无影响 |
| A-16 账本 | receipt 不是认证账本；precheck/t08_attempt/t08_success 仍各一次 | 保持；须新增回归测试 |
| A-21 测试 | 原有 75 项不得削弱，须新增 P4 崩溃点与幂等测试 | 需第四轮授权后实施 |

## 5. 重复执行安全结论

若按方案 A 或 B 实施：

- 多次 resume 不会增加 `commit_calls`：committed_db 分支仍不调用 `commit_generation()`。
- 多次 resume 不会重复发布：`target.exists()` 或 receipt 存在即不再 `os.replace`。
- 多次 resume 不会重复认证：账本三行后 `assert_precheck_once()` 拒绝，ATTEMPTED 状态不重试 T08。
- 完成后再次 resume 仍应 Fail-Closed；这是防止副作用重复的正确行为，不是可用性缺陷。

## 6. 无法通过本地文件协议彻底解决的问题

- DB、Journal、目标文件、Evidence/receipt 不是同一事务资源，无法获得跨资源原子提交。
- `os.replace()` 只保证单个文件替换的目录级原子性，不保证多文件之间的顺序持久化。
- Windows 下目录项 flush 与 `FlushFileBuffers` 行为需专项验证。
- 具备全部文件写权限的攻击者可同时改写内容、摘要和 receipt；本设计的所有 digest 都是自校验，不是签名。
- 进程被强杀时的半写 JSON 风险仍需原子替换与 fsync 策略验证。

## 7. 推荐风险取舍

推荐方案 B，但必须配套：

1. 不削弱 A-16/A-21/D-23/D-24；
2. 明确旧 Journal 兼容策略；
3. 所有摘要只用于内存比较，不输出；
4. 对 Windows 持久化顺序做专项测试；
5. 由创始人授权第四轮实现后再开始编码。
