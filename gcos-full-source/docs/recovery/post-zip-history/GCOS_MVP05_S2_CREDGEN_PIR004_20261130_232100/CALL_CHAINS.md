# PIR004 发布与恢复调用链

## 1. 正常 rotate 发布链

1. L1 命名互斥体 -> L2 advisory lock -> 锁内读取基线 -> 五向一致性前置。
2. 写 `S0.3/NOT_STARTED` -> 暂存候选文件 -> 写 `S0.4/COMMITTING`。
3. `commit_generation()` -> `apply_commit_outcome()` 立即写 `S0.5/COMMITTED`。
4. 独立 precheck 连接认证 -> 账本写 precheck -> 更新账本绑定。
5. 计算候选文件 SHA-256 与 `publish_nonce`。
6. 写 `S0.6/PUBLISH_INTENT` 并重绑/创建 RecoveryEvidence 的 intent 状态。
7. 再次验证 op、候选路径、候选摘要、intent、锁仍持有。
8. `os.replace(tmp,target)` 发布目标。
9. 验证目标存在、文件名 op、目标摘要与 intent 一致。
10. 原子写 receipt -> 重读 receipt -> 写 `S0.7/PUBLISHED` -> 重绑 Evidence `published=true`。
11. 账本写 `t08_attempt` -> 独立 T-08 子进程认证 -> 账本写 `t08_success` -> 最终断言。

任何一步失败均进入既有显式恢复证据写入，不自动重试、不自动接管。

## 2. 显式 resume 恢复链

前置：必须 `resume --op=<32hex>`；读取 Journal/Evidence/receipt；校验账本路径与摘要；L1/L2；DB 五向一致性；committed_db 分支不重复 COMMIT。

### 情况 1：Intent 存在，目标不存在，候选存在
校验候选摘要、op、tmp 名、锁与 DB 状态后完成一次发布；不重复 COMMIT。

### 情况 2：Intent 存在，目标存在，Receipt 不存在
校验目标摘要与 intent 一致；不执行第二次 `os.replace()`；只补写 receipt；补写失败 Fail-Closed。

### 情况 3：Receipt 存在，Journal 尚未 PUBLISHED
验证 receipt 自校验、intent digest、op、target_sha256、recovery_id 与目标摘要；幂等推进 `S0.7`。

### 情况 4：Journal 已 PUBLISHED，Evidence 仍未重绑定
验证 Journal、Receipt、目标文件与 RecoveryEvidence 全部绑定关系；幂等重绑 Evidence；不重复发布、COMMIT、precheck 或 T-08。

### 情况 5：摘要不一致、Receipt 损坏、op 不一致或证据不足
Fail-Closed；保留 Journal、Evidence、目标文件和 receipt；不猜测修复、不覆盖目标、不删除 receipt、不自动重新发布。
