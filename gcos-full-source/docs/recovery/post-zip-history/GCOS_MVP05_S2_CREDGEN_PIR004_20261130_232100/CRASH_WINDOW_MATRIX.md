# PIR004 崩溃窗口矩阵

| 点 | 崩溃位置 | 可见状态 | 恢复动作 | 重复发布 | 重复 COMMIT | 重复认证 |
|---|---|---|---|---|---|---|
| W1 | intent 写盘前 | Journal S0.5、tmp 存在、无 Evidence | 显式 resume 重新进入 intent | 否 | 否 | 否 |
| W2 | intent 写盘后、发布前 | S0.6、target 不存在、Evidence intent | 校验候选摘要后发布一次 | 否 | 否 | 否 |
| W3 | `os.replace` 后、receipt 前 | target 存在、receipt 不存在、Evidence intent | 校验目标摘要，只补 receipt | 否 | 否 | 否 |
| W4 | receipt 临时文件写入失败 | `.receipt.tmp` 存在、receipt 不存在 | Fail-Closed，保留现场 | 否 | 否 | 否 |
| W5 | receipt replace 后、Journal S0.7 前 | receipt 存在、Journal intent | 校验 receipt 并推进 S0.7 | 否 | 否 | 否 |
| W6 | Journal S0.7 后、Evidence 重绑前 | Journal published、receipt 存在、Evidence 未绑定 | 校验全部绑定并幂等重绑 Evidence | 否 | 否 | 否 |
| W7 | T08 attempt 后 | 账本 ATTEMPTED | Fail-Closed，人工处置 | 否 | 否 | 否 |
| P4 | 历史状态：无 intent/receipt 但 target 存在 | Journal/Evidence 不满足新协议 | Fail-Closed，不自动兼容 | 否 | 否 | 否 |

本地文件系统不能把 DB、Journal、目标文件、Evidence 和 receipt 做成单一事务；本矩阵只证明离线可验证状态与恢复动作，不证明物理断电原子性。
