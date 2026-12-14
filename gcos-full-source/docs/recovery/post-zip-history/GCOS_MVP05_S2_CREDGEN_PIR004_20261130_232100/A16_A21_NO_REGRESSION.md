# A-16 / A-21 不回归证明

## A-16 认证账本

- receipt 不写 AuthLedger；发布回执不是认证证据，不能替代 precheck 或 T-08。
- precheck、t08_attempt、t08_success 仍各全生命周期一次，账本路径仍由 target 与 op 推导。
- 新增测试 20：恢复不重复 precheck，父 Adapter 的 auth_probe 计数为 1，账本 precheck 行数为 1。
- 新增测试 21：恢复完成后第二次 resume 被拒绝，账本三行不变，t08_success 仍为 1。
- 新增测试 22：账本处于 ATTEMPTED 时 Fail-Closed，账本不变。
- 原有 A-16 测试 7 项全部 PASS。

## A-21 测试真实性

- 原有 75 项完整重跑 PASS；新增 24 项行为级测试 PASS；合计 99/99。
- 新增测试通过真实函数调用、真实临时目录、真实文件写入、真实账本状态转换和精确故障注入验证行为，不使用静态文本匹配代替行为断言。
- SEC-14 负向测试确认任意错误文本归一为安全 SQLSTATE，且不输出合成凭证。

判定：A-16 与 A-21 无回归。
