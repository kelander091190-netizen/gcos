# PARTIAL 56 项唯一 ID 对账 — GCOS-UNIFIED-INTERNAL-CAPABILITY-CLOSURE-001

- 生成时间：2026-12-14
- 数据源：`docs/internal-readiness/phase36-37/PHASE37_PRODUCT_ACCEPTANCE_MATRIX.md`（唯一权威原始矩阵）
- 方法：脚本解析矩阵 136 行，按每行的**最终状态列**判定唯一状态，与初判报告 `PARTIAL_56_CLASSIFICATION.md` 做差集。
- 性质：只读对账。未修改源码/DB/Migration/配置。

---

## 1. 对账结论（摘要）

| 口径 | 数量 | 说明 |
|---|---:|---|
| 官方 PARTIAL | 56 | Phase37 验收报告/矩阵状态汇总 |
| 矩阵按最终状态解析出的 PARTIAL | 56 | **= 50（基线 PARTIAL）+ 6（基线 NOT_IMPLEMENTED / 总账 FIX 后标 PARTIAL）** |
| 初判报告 `PARTIAL_56_CLASSIFICATION.md` 收录 | 54 | 缺 2 项、多收 0 项净差 -2 |
| 缺失的 2 项 | STORE-006、STORE-007 | 初判报告完全遗漏 |

**根因**：初判报告的生成脚本按 `XXX-000` 标准编号 + 关键词匹配证据列生成条目，STORE-006 / STORE-007 两行因证据列格式差异未被匹配，故漏收。SUB-001~004、FIN-005、OPS-006 六项虽写"基线 NOT_IMPLEMENTED"，但总账 FIX 后最终状态列为 PARTIAL，初判脚本正确收录了它们——这部分无问题。

---

## 2. 缺失的 2 项（补入）

| ID | 需求 | 矩阵最终状态 | 缺口原文 | 证据列摘要 |
|---|---|---|---|---|
| **STORE-006** | SEO 与搜索 | PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE37） | 部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成 | 见矩阵第 6 列（源码/API），待逐项行号级实证 |
| **STORE-007** | 品牌主题 | PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE37） | 部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成 | 见矩阵第 6 列（源码/API），待逐项行号级实证 |

> 这 2 项归入 Frontend/W3 领域（店铺前台能力），待 frontend-lead / w3-lead 行号级实证后补入 `PARTIAL_56_CLASSIFICATION.md`。

---

## 3. 56 项唯一状态裁决表（每 ID 一个状态）

矩阵最终状态列解析出的 56 个 PARTIAL 唯一 ID：

```
ADM-002, ADM-003, ADM-005, ADM-006,
AN-001, AN-002, AN-003,
AUTH-001, AUTH-002, AUTH-004, AUTH-005, AUTH-006, AUTH-007, AUTH-008,
BUY-010,
CAT-004, CAT-005,
FEE-006,
FILE-006,
FIN-003, FIN-004, FIN-006,
GEO-006,
NOT-002,
ONB-001, ONB-002, ONB-004, ONB-005,
OPS-001, OPS-002,
ORD-005, ORD-009, ORD-010,
PAY-003, PAY-008, PAY-014,
SEC-001, SEC-002, SEC-003, SEC-004, SEC-005, SEC-006, SEC-007,
STORE-006, STORE-007,
SUP-001, SUP-002, SUP-003,
TEN-003, TEN-004,
SUB-001, SUB-002, SUB-003, SUB-004,
FIN-005, OPS-006
```
计数：50（基线 PARTIAL）+ SUB-001~004 + FIN-005 + OPS-006（6 项基线 NOT_IMPLEMENTED/FIX 后 PARTIAL）= **56**。

---

## 4. 与 IMPLEMENTED_NOT_VERIFIED 8 项的重复统计核查

| 项 | 矩阵最终状态 | 是否计入 PARTIAL | 结论 |
|---|---|---|---|
| FEE-007 | IMPLEMENTED_NOT_VERIFIED | 否 | 与 PARTIAL 无重复 |
| NOT-003 | IMPLEMENTED_NOT_VERIFIED | 否 | 与 PARTIAL 无重复 |
| OPS-003 | IMPLEMENTED_NOT_VERIFIED | 否 | 与 PARTIAL 无重复 |
| ORD-007 | IMPLEMENTED_NOT_VERIFIED | 否 | 与 PARTIAL 无重复 |
| TEN-007 | IMPLEMENTED_NOT_VERIFIED | 否 | 与 PARTIAL 无重复 |

注：官方口径的 5 项（FEE-007/NOT-003/OPS-003/ORD-007/TEN-007）在矩阵里明确标 `IMPLEMENTED_NOT_VERIFIED`，与 PARTIAL 56 项**不重叠**。初判报告中这 5 项被归入 `UNIFIED_136_BASELINE.md` 的 A 类，未混入 PARTIAL 分类表——无重复统计问题。剩余 3 项 IMPLEMENTED_NOT_VERIFIED 待 qa-lead 从验收报告核出（矩阵中另有：注册、资料 settings/profile、多页/W3 pages、属性面板、大数据量渲染、会话过期等候选，最终以 qa-lead 报告为准）。

---

## 5. 边界声明

- 本对账只读，未改任何源码/Migration/DB/配置/冻结文件。
- 最终唯一状态以矩阵最终状态列为准，未强行调整矩阵使其符合某个数字。
- `COMMERCIAL_RELEASE = NOT_READY` 不变。
- 本表提交 ChatGPT 独立审查，审查前不进入代码实施。
