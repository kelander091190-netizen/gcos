# 26E 报告勘误 — G12 FAIL 断言数量统计更正

- 文件：`26E_REPORT_CORRECTION_001.md`
- 关联任务：26G / GCOS-MVP05-S2-POSTGRES-0015-SECURITY-REMEDIATION-001
- 勘误对象：`docs/recovery/post-zip-history/26E_SECURITY_PATCH_FINALIZATION_REPORT.md`
- 类型：REPORT ERRATA / FILE CREATION ONLY
- 状态：**ERRATA RECORDED**

> 本文件不覆盖、不删除、不修改原始 26E 报告。原始 26E 报告继续作为历史记录保留；本文件仅更正其中一处静态统计错误。

---

## 1. 原始陈述

原始 26E 报告第 10 节“静态检查结果”表写：

| 检查 | G12 |
|---|---:|
| `FAIL:` 断言 | 28 |

该数字被 26E 报告第 7 节及 26E SHA 清单备注“28 FAIL assertions”引用。

---

## 2. 实际核验结果

以 26E 时点的 G12 原始文件为唯一依据逐行统计：

- 文件：`infrastructure/db/postgres_security_acceptance.sql`
- 26E/修正前 SHA-256：`683c6da00383dc4c843f5a8005533c321efb84ec609ba87ef436f53fd4d9fbd6`
- 大小：24,669 bytes
- `RAISE EXCEPTION 'FAIL...'` 实际出现次数：**27**

26F 独立只读审计已记录该差异（26F-P1-03）。结论：**原始 26E 报告中的“28”是报告统计错误，不是 G12 文件缺陷，也不是验收范围遗漏。**

---

## 3. 26G 修复后的数量变化

26G 按创始人授权为 G12 增加两项逐函数 ACL 断言：

1. 21 个允许函数逐一确认 `gcos_app` 有效 EXECUTE=true；
2. 6 个禁止函数逐一确认 `gcos_app` 有效 EXECUTE=false。

因此 26G 修正后 G12 中 `RAISE EXCEPTION 'FAIL...'` 数量为 **29**：

- 27 项：26E 时点已有断言；
- 2 项：26G 新增的逐函数 ACL 正反断言（循环体各 1 处 `RAISE`）。

修正后文件：

- SHA-256：`335a98838bfae79e00a032027cf77faf7fa5dd1669222c77fa50fffb54a5ca2f`
- 大小：27,357 bytes

---

## 4. 保留的原始证据

| 文件 | 角色 | 大小 | SHA-256 |
|---|---|---:|---|
| `docs/recovery/post-zip-history/26E_SECURITY_PATCH_FINALIZATION_REPORT.md` | 被勘误原件（未修改） | 9,784 | `ba481d24a69e877452dc96ef683fa8839e760497e0fa3e8ff83fc5fe8ce30139` |
| `GCOS_BACKUP_SYSTEM/26E_SECURITY_PATCH_SHA256.csv` | 26E 原始清单（未修改） | 1,266 | `742a81ebc22cc6485450543866d58eeca57bcd6e32220be99fd8f1129a2792e0` |
| `infrastructure/db/postgres_security_acceptance.sql`（26E 时点） | 统计依据原件 | 24,669 | `683c6da00383dc4c843f5a8005533c321efb84ec609ba87ef436f53fd4d9fbd6` |
| 本勘误文件 | 新增记录 | 见 26G SHA 清单 | 见 26G SHA 清单 |

---

## 5. 边界声明

- 未连接数据库，未执行 SQL、Migration、G12 或任何测试；
- 未修改原始 26E 报告、26E SHA 清单或任何 26B–26F 原始报告；
- 本勘误不改变 27 函数矩阵、五个 Owner 设计或方案 A 列级 SELECT 权限；
- 本勘误不表示 PostgreSQL Runtime PASS，不构成数据库执行授权。
