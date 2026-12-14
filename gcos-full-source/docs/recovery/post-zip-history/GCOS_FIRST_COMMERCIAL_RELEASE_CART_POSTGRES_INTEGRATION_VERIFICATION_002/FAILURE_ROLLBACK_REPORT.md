# 失败与回滚报告

## 结论

```text
TEST TRANSACTION ROLLBACK: NOT TESTED
FIXTURE CLEANUP: NONE REQUIRED
DATABASE STATE CHANGE BY THIS TASK: NONE
STATUS: BLOCKED — gcos_app AUTHENTICATION FAILED
```

## 本轮实际失败

失败发生在写操作前的真实应用认证门禁，尚未进入任何业务事务。前置检查与管理连接诊断均只读；连接按要求 rollback/close 或未执行任何查询。

## 未执行项

| 项 | 状态 |
|---|---|
| 事务中故意触发约束错误后回滚 | `NOT TESTED` |
| 幂等冲突后状态不变 | `NOT TESTED` |
| 异常路径错误码语义 | `NOT TESTED` |
| 清理后 fixture 残留检测 | `NOT TESTED` |
| 跨进程失败恢复 | `NOT TESTED` |

## 数据完整性声明

本轮未创建、修改或删除任何业务数据；未执行 TRUNCATE；未执行 Migration；未修改 RLS、策略、权限或数据库结构。因为未产生本轮测试数据，也没有需要清理的非历史数据。
