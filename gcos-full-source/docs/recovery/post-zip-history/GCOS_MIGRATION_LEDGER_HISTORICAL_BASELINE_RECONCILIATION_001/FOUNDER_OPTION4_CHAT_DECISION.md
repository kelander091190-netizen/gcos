# 创始人方案 4 聊天裁决登记

**任务：** `GCOS-MIGRATION-LEDGER-HISTORICAL-BASELINE-RECONCILIATION-001`  
**登记时间：** 2026-12-02 GMT+8  
**来源：** 创始人聊天任务书

## 原文要点

```text
## 创始人裁决
采用方案 4：依据实际数据库结构证据重新建立 V2 历史基线。
```

配套约束：

```text
- 保留当前失败现场、dump、日志及 SHA。
- 对 0001–0022 逐项核对 Legacy 记录、UP SQL、DOWN SQL 和真实数据库对象。
- 不得把 Legacy COMMITTED 记录直接等同于真实结构已存在。
- 定义并实现 V2 对 NOT_VERIFIED、NOT_APPLIED 等状态的合法表达及迁移规则。
- 通过唯一 successor 执行入口受控恢复 V2 基线。
- 对 0022 的 ATTEMPTING 状态使用正式恢复机制处理，禁止直接 SQL 改写。
- 不修改冻结 Migration，不伪造历史执行证据。
- 基线一致后，继续获批范围内的 DOWN → UP 生命周期测试。
```

## 登记结论

```text
FOUNDER DECISION: RECEIVED VIA CHAT
DECISION: OPTION 4 — REBUILD V2 HISTORICAL BASELINE FROM LIVE STRUCTURE EVIDENCE
FORMAL SIGNATURE: NOT CLAIMED
DIRECT SQL ATTEMPT REWRITE: PROHIBITED
FROZEN MIGRATION MODIFICATION: PROHIBITED
SUCCESSOR V2 ENTRY POINT: MANDATORY
```

本文件仅登记创始人在聊天中明确给出的裁决，不代签、不补造签署日期。
