# PIR004 新增 Journal 状态与 Receipt 数据结构说明

## 1. 新增持久化状态

```text
S0.5/COMMITTED
  -> S0.6/PUBLISH_INTENT
  -> os.replace()
  -> PUBLISH_RECEIPT
  -> S0.7/PUBLISHED
  -> RecoveryEvidence.published=true
  -> 既有 T-08 流程
```

`S0.6/PUBLISH_INTENT` 表示发布意图已持久化；`S0.7/PUBLISHED` 表示 receipt 已写入并复核、Journal 已推进。未满足新证据的历史状态保持 Fail-Closed。

## 2. Journal 新增字段

```text
target_path
target_name
target_sha256
publish_nonce
publish_state: NONE | PUBLISH_INTENT | PUBLISH_RECEIPT | PUBLISHED
publish_receipt_path
publish_receipt_sha256
publish_intent_sha256
```

`target_sha256` 由候选文件在内存中计算，不写入凭证明文。`publish_intent_sha256 = publish_intent_digest(intent_journal)`，该摘要计算时排除自身与 receipt 字段，避免自引用。

## 3. RecoveryEvidence 新增字段

```text
publish_state
target_sha256
publish_nonce
publish_receipt_path
publish_receipt_sha256
publish_intent_sha256
```

`evidence.content_sha256` 仍是 Evidence 自身 JSON 内容的自校验摘要；不是数字签名。

## 4. PublishReceipt

```text
op
target
target_sha256
publish_nonce
journal_sha256
recovery_id
content_sha256
```

receipt 文件名为 `gcos_publish_<op>.receipt`。写入方式为临时文件 + `os.replace()`，写入后重新读取并与内存对象全等比较。`receipt.content_sha256` 是本地完整性自校验，**不是密码学签名**。receipt 不含凭证明文或其他秘密。

## 5. 摘要边界

- `journal_binding_digest(journal)`：Journal 全字段摘要，Evidence 绑定它。
- `publish_intent_digest(journal)`：排除 `publish_intent_sha256`、`publish_receipt_path`、`publish_receipt_sha256` 后的 intent Journal 摘要，receipt 绑定它。
- `evidence_binding_digest(evidence)`：Evidence 自校验摘要。
- `receipt_binding_digest(receipt)`：Receipt 自校验摘要。

所有摘要只用于内存比较与本地一致性验证，不输出到 stdout/stderr/报告。
