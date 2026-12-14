# D-23 / D-24 创始人决策证据登记

- 任务编号：`GCOS-MVP05-S2-CREDGEN-PG-PREPARATION-CONSOLIDATION-001`
- 登记性质：**FOUNDER DECISION EVIDENCE REGISTRATION（对话决策证据登记）**
- 登记对象：D-23、D-24
- 结论：

```text
D-23: FOUNDER APPROVED
D-24: FOUNDER APPROVED
EVIDENCE CLASS: CONVERSATION DECISION RECORD
SIGNED FILE: NOT PRESENT — NOT FABRICATED
```

---

## §1 登记原则

1. 本登记只记录创始人已作出的决策，不重新解释、修改、扩大或缩小决策内容。
2. 本轮明确区分：
   - **对话批准**：创始人在对话任务书/决策记录中明确批准，且后续任务反复以该批准为依据执行；
   - **独立签署文件**：带创始人签名、签署日期、独立文件名的正式签署证据。
3. D-23 / D-24 按创始人对话批准登记为 `FOUNDER APPROVED`，但**没有独立签署文件**；不得伪造签署文件、签名、日期或签署行为。
4. 不修改 D-21～D-24 冻结决策原文，不代填主文件签署栏，不填写 `GCOS_LOCK_KEY` 栏位。
5. 不得再次要求创始人对 D-23 / D-24 重复批准。

---

## §2 D-23 决策证据

### 2.1 决策内容

| 项 | 登记值 |
|---|---|
| 决策编号 | D-23 |
| 状态 | **FOUNDER APPROVED** |
| 固定库 | `GCOS_LOCK_DB = gcos_mvp05_s2_test` |
| 固定锁 Key | `GCOS_LOCK_KEY = 5135035219162842436` |
| 锁方案 | PostgreSQL session advisory lock；固定库、固定 Key；同一直连会话持锁；获取/释放次数受控 |
| 覆盖方式 | 对话明确批准并写入后续实施任务书的“必须采用的创始人决策”与“固定配置” |
| 证据类别 | 对话决策记录 + 历史报告 + 已实现源码 |

### 2.2 对话证据摘录一

来源：当前会话逐字记录 `1e16c140-4afd-480b-8f3d-5119c130c4eb.jsonl`，第 `16241` 行，时间 `2026-11-30T19:23:50.881+08:00`，任务 `GCOS-MVP05-S2-D21-D24-IMPLEMENTATION-READINESS-CLOSURE-001`。

逐字摘录：

```text
二、必须采用的创始人决策
D-21：选择 A，psycopg2.connect(password=...)，接受 R-42-A 风险，严格执行 SEC-14。
D-22：只允许人工恢复，禁止自动恢复。
D-23：GCOS_LOCK_DB=gcos_mvp05_s2_test，GCOS_LOCK_KEY=5135035219162842436。
D-24：接受发布前候选凭证认证与发布后独立进程 T-08 两次认证及对应暴露风险。
以上决策不得重新解释、修改或扩大。
```

摘录文本 SHA-256：`970812BADE2A721C4E2DBF1F7D346F4344A63ADFACE3416EA17B0A5C4C540781`

### 2.3 对话证据摘录二

来源：同一逐字记录第 `16350` 行，时间 `2026-11-30T19:38:00.077+08:00`，任务 `GCOS-MVP05-S2-CREDGEN-SOURCE-IMPLEMENTATION-001`。

逐字摘录：

```text
一、创始人决策依据
以下决策均已由创始人在对话中明确批准，不得再次要求本人签署内部文件：
D-21：选择 A，使用 psycopg2.connect(password=...)；接受 R-42-A 风险；执行 SEC-14。
D-22：只允许人工恢复，禁止自动恢复。
D-23：GCOS_LOCK_DB=gcos_mvp05_s2_test；GCOS_LOCK_KEY=5135035219162842436。
D-24：发布前候选凭证认证 + 发布后独立进程 T-08，两次认证及相应风险均已批准。
应保留现有独立签署证据及对话决策证据，不得将冻结主文件签署栏为空误判为创始人未批准。
```

摘录文本 SHA-256：`424759B010487FA90C5A1DE0ABF4DC339021DDD8DC5FD17AE5FB7E7E2738C5C2`

### 2.4 历史报告与实现证据

- `GCOS_MVP05_S2_D21_D24_READINESS_CLOSURE_REPORT.md`：历史 SHA `BF6B298FA08B1EA518DC176BB7E0A64C38BA9C07232297D103284EAE9C08410B`；曾因“正式签署记录缺失”把 D-23 记为未签署，这属于签署文件层面的历史状态，不否定后续对话批准。
- `GCOS_MVP05_S2_CREDGEN_SOURCE_IMPLEMENTATION_REPORT.md`：历史 SHA `8E815FEFC939A04F931D8BE504DBF0AE38DA512BF23C018508AF1D328F40278B`；记录“按任务要求，采纳对话中已批准的 D-21 A / D-22 / D-23 / D-24 决策；不把冻结主文件签署栏为空误判为未批准”。
- `scripts/credgen/credgen.py`：当前 SHA `688E71A5928847DE3ADA5BDEEBCD55B2D7EFFC2896ED6E01A19E74F29C028D6B`，已把固定库与固定 Key 作为代码常量，并拒绝外部覆盖。
- `scripts/credgen/production_adapter.py`：当前 SHA `B96FD01F8A62EFB1B3E56BD8B31EF64877609881ED5E243D31D1FEEE194ED938`，固定库常量与 `psycopg2.connect(password=...)` 静态实现存在。

### 2.5 判定

```text
D-23 DECISION STATUS: FOUNDER APPROVED
D-23 SIGNED FILE STATUS: NOT PRESENT
D-23 IMPLEMENTATION STATUS: STATICALLY IMPLEMENTED — RUNTIME NOT VERIFIED
```

---

## §3 D-24 决策证据

### 3.1 决策内容

| 项 | 登记值 |
|---|---|
| 决策编号 | D-24 |
| 状态 | **FOUNDER APPROVED** |
| 批准内容 | 发布前候选凭证认证检查 + 发布后独立进程 T-08 正式认证检查 |
| 认证次数 | 两次；预检与 T-08 各一次 |
| 风险接受 | 两次认证对应的暴露风险已在对话中明确批准 |
| 证据类别 | 对话决策记录 + 历史报告 + 已实现源码 |
| 边界 | 本登记不执行真实认证，不发布真实凭证 |

### 3.2 对话证据摘录

与 §2.2 / §2.3 同一两行逐字记录，关键句为：

```text
D-24：接受发布前候选凭证认证与发布后独立进程 T-08 两次认证及对应暴露风险。
```

```text
D-24：发布前候选凭证认证 + 发布后独立进程 T-08，两次认证及相应风险均已批准。
```

对应摘录 SHA 分别为：

- `970812BADE2A721C4E2DBF1F7D346F4344A63ADFACE3416EA17B0A5C4C540781`
- `424759B010487FA90C5A1DE0ABF4DC339021DDD8DC5FD17AE5FB7E7E2738C5C2`

### 3.3 历史报告与实现证据

- `GCOS_MVP05_S2_CREDGEN_SOURCE_IMPLEMENTATION_REPORT.md`：记录 D-24 两次认证边界已落实为代码路径，且 T-08 不得由 credgen 内部调用。
- `PIR005_INDEPENDENT_AUDIT_REPORT.md`：历史 SHA `40CBFE805E41F17B73A38DE51FEF8B71646F6680930CE9C9528BBFABFC51A6A`；确认 A-P4-01 / A-P4-02 关闭，认证计数离线验证为 `precheck 1→1→1`、`T-08 0→0→0`，但这不是真实认证。
- `scripts/credgen/t08_auth_gate.py`：当前 SHA `135275BBD51DD90BD8AA995A547F4778DCD937CF9257BFB33909BD5B30AC894B`，独立入口静态存在。

### 3.4 判定

```text
D-24 DECISION STATUS: FOUNDER APPROVED
D-24 SIGNED FILE STATUS: NOT PRESENT
D-24 IMPLEMENTATION STATUS: STATICALLY IMPLEMENTED — REAL T-08 NOT TESTED
```

---

## §4 与 D-21 签署状态的区分

D-21 存在独立签署内容证据：

- 文件：`GCOS_MVP05_S2_D21_FOUNDER_SIGNED_CONTENT_20261130.txt`
- SHA-256：`65E639AC23D4A29587A92ADE72E5ABF148560F961765EB1E1E1E145520EAFE38`
- 该证据包含创始人署名与日期，并明确“D-24 必须独立审议和签署”。

本登记不推翻该历史事实。D-24 的后续批准来源于创始人在对话任务书中的明确批准，而不是对 D-21 签署文件的改写。登记结果必须同时保留两条事实：

```text
D-21: SIGNED CONTENT PRESENT + FOUNDER APPROVED
D-23: FOUNDER APPROVED VIA CONVERSATION / NO SIGNED FILE
D-24: FOUNDER APPROVED VIA CONVERSATION / NO SIGNED FILE
```

---

## §5 禁止与停止声明

本登记未执行：

- 修改冻结决策主文件、DL-01、保护脚本或 Rev5 原件；
- 伪造 D-23 / D-24 签名、签署日期或独立签署文件；
- 再次要求创始人重复批准 D-23 / D-24；
- PostgreSQL 连接、SQL、Migration、Docker 操作；
- 安装依赖、修改源码、修改数据库或凭证；
- 真实 T-08 认证或真实凭证发布。

登记完成，后续只按本任务包中的专项授权执行。
