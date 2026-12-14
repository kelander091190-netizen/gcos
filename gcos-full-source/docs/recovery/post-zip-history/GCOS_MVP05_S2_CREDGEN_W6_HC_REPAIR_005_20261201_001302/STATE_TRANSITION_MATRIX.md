# REPAIR005 合法与非法状态转换矩阵

## 1. 发布协议正常状态链

```text
S0.5/COMMITTED
  -> S0.6/PUBLISH_INTENT   (写 intent 到 Journal/Evidence)
  -> os.replace(tmp,target)
  -> S0.6 + RECEIPT        (原子写 receipt)
  -> S0.7/PUBLISHED        (写 Journal，Evidence 重绑中)
  -> Evidence PUBLISHED/published=true
  -> T08
```

## 2. 合法状态组合（允许恢复）

| Journal | Evidence.publish_state | Evidence.published | Receipt | Target | 判定 |
|---|---|---|---|---|---|
| S0.7/PUBLISHED | PUBLISH_INTENT | false | 存在且绑定有效 | 存在且 SHA 匹配 intent | **合法待重建态（A-P4-01）**，严格验证后幂等重绑 |
| S0.7/PUBLISHED | PUBLISHED | true | 存在且绑定有效 | 存在且 SHA 匹配 | 已收敛，继续后续流程；重复 resume Fail-Closed |
| S0.6/PUBLISH_INTENT | PUBLISH_INTENT | false | 缺失 | 不存在 | 发布前，校验候选摘要后发布一次 |
| S0.6/PUBLISH_INTENT | PUBLISH_INTENT | false | 缺失 | 存在且 SHA 匹配 | receipt 前，只补 receipt，不重复发布 |
| S0.6/PUBLISH_INTENT | PUBLISH_INTENT | false | 存在且绑定有效 | 存在且 SHA 匹配 | receipt 后 Journal 前，推进 S0.7 |

合法待重建态必须同时满足（全部为 AND，任一不满足即 Fail-Closed）：

- `journal.phase == "S0.7"`、`journal.publish_state == "PUBLISHED"`
- `evidence.publish_state == "PUBLISH_INTENT"`、`evidence.published is False`
- `receipt_exists is True` 且 `published is True`
- `receipt_match is True`（实际读取并 `validate_publish_receipt_binding` 通过）
- `target_match is True`（实际读取 target 且 SHA-256 == `journal.target_sha256`）
- `evidence.op == journal.op`
- `evidence.recovery_id == journal.recovery_id`
- `evidence.target_sha256 == journal.target_sha256`
- `evidence.publish_nonce == journal.publish_nonce`
- `evidence.publish_intent_sha256 == journal.publish_intent_sha256`
- `Path(evidence.target) == target`
- `evidence.journal_sha256 == journal_binding_digest(rebuild_intent_journal(journal))`

## 3. 合法待重建态的数据结构表达（A-P4-02）

`RecoveryEvidence.from_dict()` 允许：

| publish_state | published | 附加要求 | 说明 |
|---|---|---|---|
| PUBLISH_INTENT | false | 常规 PIR 字段 | intent 已写、未发布 |
| PUBLISHED | true | 常规 PIR 字段 | 已重绑定完成 |
| PUBLISHED | false | `publish_intent_sha256` 与 `publish_receipt_sha256` 均存在且格式合法 | **待重建态**：Journal 已持久化、Evidence 尚未重绑定，带完整绑定证据 |

## 4. 非法状态组合（全部 Fail-Closed）

| 场景 | 判定依据 |
|---|---|
| Receipt 缺失 | `receipt_exists=False`，合法落后态分支要求为 True |
| Receipt 自校验失败 | `read_publish_receipt` / `PublishReceipt.from_dict` 拒绝 |
| Receipt 与 Journal 不匹配 | `validate_publish_receipt_binding` / `receipt_match=False` |
| Target 不存在 | `published=False`，合法落后态分支要求为 True |
| Target SHA-256 不匹配 | `target_match=False` |
| Target 被外部替换 | SHA-256 与持久化 intent 不符 |
| publish_nonce 不匹配 | 身份字段校验失败 |
| op 不匹配 | `evidence.op != journal.op` 或 `journal.op != args.op` |
| recovery_id 不匹配 | `evidence.recovery_id != journal.recovery_id` |
| Evidence 内容自校验失败 | `evidence_binding_digest != content_sha256` |
| Journal 损坏 | `Journal.from_dict` 拒绝 |
| 非法 publish_state | `publish_state not in PUBLISH_STATES` |
| 缺少 intent | `publish_intent_sha256` 为空，合法落后态分支拒绝 |
| 历史 P4（无 intent/receipt、target 存在） | `journal.publish_state == NONE` 且 target 存在且无 receipt → Fail-Closed，不自动兼容 |
| 恢复认证失败 | AuthLedger / precheck / T-08 门禁拒绝 |
| 锁校验失败 | `session.assert_held()` 或 `pg_locks` 断言失败 |
| 五向一致性失败 | `five_way_equal` / `four_way_equal` 拒绝 |
| Evidence 持久化失败 | `write_recovery_evidence_atomic` 抛错，由异常处理器 Fail-Closed |
| Evidence 持久化后二次崩溃 | 现场已一致，resume 只补做未完成的 T08，不重复 COMMIT/发布/precheck |
| 连续多次 resume | 已收敛后 Fail-Closed 或仅补做未完成认证，不产生重复副作用 |

## 5. 不变量

- 修复不删除、不放宽任何既有检查；仅新增严格限定的合法落后态分支。
- 不使用 `publish_intent_digest` 替代 binding digest：实测两者在 published 与 intent journal 间不同，不能混用。
- 不通过复制到不同目录制造恢复现场；独立进程测试在同一目录原地恢复。
- 历史 P4 不自动兼容；不自动推断缺失的 intent、Receipt 或目标摘要。
