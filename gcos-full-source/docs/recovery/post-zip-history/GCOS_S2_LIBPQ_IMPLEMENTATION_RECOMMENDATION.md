# libpq 绑定实施方案 — 唯一推荐

| 项 | 值 |
|---|---|
| 任务编号 | `GCOS-MVP05-S2-LIBPQ-BINDING-FEASIBILITY-001` |
| 推荐方案 | **P-1：`psycopg2-binary==2.9.13`（独立 venv）** |
| 解除的阻塞 | `S2B-BLK-1` |
| 未解除的阻塞 | `S2B-BLK-2`（契约级，绑定无关，须创始人单独处置） |
| 状态 | `PASS — BINDING OPTION SELECTED FOR FOUNDER REVIEW` |

> 本文件**只给一个**推荐方案。
> 本文件**不执行**任何安装，**不修改**任何文件，**不连接**任何数据库。
> 需创始人批准的事项全部列于 §3，授权项留空。

---

## §1 唯一推荐

**在独立 Python 虚拟环境中安装 `psycopg2-binary==2.9.13`（cp313-win_amd64 wheel，SHA-256 锁定），通过其公开导出的 `psycopg2.extensions.encrypt_password()` 调用官方 `PQencryptPasswordConn`，显式传入 `algorithm="scram-sha-256"`，复用 S2-b 事务所在连接。**

调用形态（示意，**本次未执行**）：

```python
import psycopg2, psycopg2.extensions

verifier = psycopg2.extensions.encrypt_password(
    password,                       # 明文，来自 SRC-2 APP_PASSWORD，全程不落盘
    "gcos_app",                     # 目标角色
    conn,                           # 复用现有连接（scope）
    "scram-sha-256",                # 显式算法：零额外 SQL、不受 GUC/事务状态影响
)
```

**四个不可省略的约束**：

| 编号 | 约束 | 违反后果 |
|---|---|---|
| R-1 | `algorithm` 必须显式传 `"scram-sha-256"` | 传 `None` 会触发 `show password_encryption`，且事务中止时会失败 |
| R-2 | 永不使用 `algorithm="md5"` | md5 分支在 `conn=NULL` 时存在空指针解引用缺陷（`psycopgmodule.c:455-459`） |
| R-3 | `scope` 必须是当前事务所在的同一连接对象 | 换连接会脱离事务，`SET LOCAL` 失效，无法保证同事务 |
| R-4 | SQL 必须构造完整文本后单参数 `execute(text)` | 参数化形式会切到扩展协议，utility 语句不接受参数，且破坏逐字契约 |

---

## §2 为什么是它（三条，均为已核实事实）

### §2.1 变更面最小

- **1 个包，0 依赖，0 编译**。PyPI 元数据 `requires_dist = None`；官方描述原文："a stand-alone package, not requiring a compiler or external libraries"。
- 不触碰 GCOS 生产依赖树：不改 `package.json`、不改 `package-lock.json`、不进 `apps/api/node_modules`。
- 相对 P-2 少 2 个包；相对 P-3 少一整套工具链与系统级安装。

### §2.2 最易审计

审计者只需确认**一处**调用点：

```c
/* psycopgmodule.c:441 */
encrypted = PQencryptPasswordConn(conn->pgconn,
    Bytes_AS_STRING(password), Bytes_AS_STRING(user),
    algorithm != Py_None ? Bytes_AS_STRING(algorithm) : NULL);
```

外加 `:424-425` 的 md5 旁路（我们禁用）与 `:464` 的释放点。**无需审阅任何生成代码**（P-2 需审 2.0 MB 的 Cython 生成件），**无自写密码学代码**（P-3 需审自写 C 与构建脚本）。

### §2.3 能力无短板

| 需求 | P-1 是否满足 |
|---|---|
| 真调官方 `PQencryptPasswordConn` | 是（`VERIFIED`，`:441`） |
| 显式 `scram-sha-256` | 是（`VERIFIED`） |
| 复用现有连接 | 是（`scope` 接受 connection/cursor） |
| 加密路径零额外 SQL | 是（显式算法时 libpq 不发语句） |
| 返回值已释放 | 是（绑定内 `PQfreemem`） |
| 保持 `ALTER ROLE ... WITH PASSWORD` 逐字契约 | 是（绑定不介入 SQL 文本） |
| 不需要编译器 / 宿主 libpq | 是 |

---

## §3 需创始人批准的环境变更（逐项）

> 以下 C-1 ~ C-4 是**实施所必需**；C-5 ~ C-7 是**建议同步决定**项。
> **本文件不代为勾选，全部留空待批。**

### C-1 创建独立 Python 虚拟环境【必需】

| 项 | 内容 |
|---|---|
| 变更 | 在项目根之外新建工具目录与 venv，例如 `E:\AI智能\2026-11-27-22-41-29\GCOS_TOOLS\s2cred\.venv` |
| 影响面 | 新增约 10 MB 磁盘；不改系统 PATH；不改系统 Python 全局 site-packages；不改任何 GCOS 应用目录 |
| 可逆性 | 完全可逆（删除目录即恢复） |
| 替代方案 | 不建 venv 而用 `pip install --target=<dir>`；不推荐（隔离性弱于 venv） |
| 为何必须 | 避免污染宿主全局 Python，保证工具可整体丢弃 |

### C-2 安装 `psycopg2-binary==2.9.13`【必需】

| 项 | 内容 |
|---|---|
| 变更 | 在该 venv 内安装**唯一** wheel：`psycopg2_binary-2.9.13-cp313-cp313-win_amd64.whl` |
| 字节数 | `2,767,914` |
| SHA-256 | `691da68ae5dd7c3ac77514357d35ece7b1ba8b5f3e6c92735198aa6159c355c8` |
| 影响面 | 仅影响该 venv；不改变 GCOS 应用运行环境 |
| 可逆性 | 完全可逆 |
| 必须同时施加的安装纪律 | `--only-binary=:all:`（禁止回退到 sdist 编译）、`--require-hashes`（强制哈希校验）、`--no-deps`（该包无依赖，显式禁止任何附加拉取） |

### C-3 新增工具自有的依赖锁文件【必需】

| 项 | 内容 |
|---|---|
| 变更 | 新建 `requirements-s2.lock.txt`（置于工具目录，**不是** `apps/api`），内容为固定版本 + 哈希 |
| 影响面 | 新增 1 个文本文件；**不修改** `package.json` / `package-lock.json` / 任何既有锁文件 |
| 可逆性 | 完全可逆 |
| 为何必须 | 生产依赖树由 npm 锁；Python 工具必须有等价的锁定手段，否则不可复现 |

### C-4 允许工具进程以只读方式使用既有管理凭据连接数据库【必需，但属既有授权的延伸】

| 项 | 内容 |
|---|---|
| 变更 | 无新增端口/网络变更：容器已映射 `127.0.0.1:55432 -> 5432`，宿主可直连，**不需要 `docker exec` 传密** |
| 影响面 | 无 |
| 可逆性 | 不适用 |
| 边界 | 管理凭据的来源与读取方式属 S2-b 设计 `E-2` 范畴，**本文件不定义、不批准** |

### C-5 `S2B-BLK-2` 事务内 GUC 抑制【建议决定，非必需】

| 项 | 内容 |
|---|---|
| 候选措施 | 在同一事务内、`ALTER` 之前执行 `SET LOCAL pg_stat_statements.track_utility = off;` 与 `SET LOCAL track_activities = off;` |
| 依据 | `pgss.c:1122-1123` 的 `pgss_track_utility` 判定在语句执行时读取；`pgstat_report_activity` 在 `track_activities=off` 时直接返回 |
| 权限要求 | 两个 GUC 均为超级用户级（`SUSET`），需以超级用户身份执行 |
| 前置条件 | 必须先探测 GUC 是否存在（未 preload 的 `pg_stat_statements` 会使 `SET LOCAL` 报 "unrecognized configuration parameter"），需按 S2A 的"条件化扩展抑制"模式分支处理 |
| **不得声称** | 该措施**不能**消除 `log_statement=ddl` 与 `log_min_error_statement` 的日志暴露，也**不能**覆盖 `pgaudit` 与外部采集 |
| 决定 | ☐ 批准　☐ 不批准（接受残留风险）　☐ 暂缓 |

### C-6 日志参数核验【建议决定】

| 项 | 内容 |
|---|---|
| 内容 | 执行前只读确认 `log_statement`、`log_min_error_statement` 实际取值，并书面记录 |
| 为何 | 二者语义已确证覆盖 `ALTER`（`ddl`）与失败语句（默认 `ERROR`），但**实际取值本次不可知** |
| 变更 | 只读查询，无配置变更 |
| 决定 | ☐ 批准　☐ 不批准 |

### C-7 备份策略对 venv 的处理【建议决定】

| 项 | 内容 |
|---|---|
| 问题 | `GCOS-PERMANENT-BACKUP-POLICY-001` 要求完整备份；venv 内含二进制，逐轮备份会显著增大体积 |
| 建议 | 备份 `requirements-s2.lock.txt` 与工具源码（足以重建），venv 本体是否入备由创始人决定 |
| 红线 | **不得**因该决定而漏备工具源码或锁文件 |
| 决定 | ☐ 源码+锁文件入备、venv 不入备　☐ 全部入备　☐ 暂缓 |

---

## §4 安装纪律（形态说明，本次未执行）

```text
# 仅示意，禁止在未获批准前执行
python -m venv <TOOL_DIR>\.venv
<TOOL_DIR>\.venv\Scripts\python.exe -m pip install ^
    --only-binary=:all: --require-hashes --no-deps ^
    -r <TOOL_DIR>\requirements-s2.lock.txt
```

`requirements-s2.lock.txt` 内容形态：

```text
psycopg2-binary==2.9.13 \
    --hash=sha256:691da68ae5dd7c3ac77514357d35ece7b1ba8b5f3e6c92735198aa6159c355c8
```

**不做的三件事**：
1. 不 `pip install psycopg2-binary`（不带 hash，不可复现）；
2. 不 `pip install psycopg2`（sdist，需编译器，当前不可行）；
3. 不 `pip install psycopg2-binary --upgrade`（会引入未审版本）。

---

## §5 安装后必须完成的验收（把 `UNKNOWN` 关掉）

| 编号 | 验收项 | 方法 | 通过标准 |
|---|---|---|---|
| A-1 | wheel 完整性 | 安装后核对 `pip show` 版本 == 2.9.13，并比对 wheel 文件 SHA-256 | 与 §3 C-2 完全一致 |
| A-2 | 内置 libpq 版本 | `psycopg2.__libpq_version__` 与 `psycopg2.extensions.libpq_version()` | 数值 ≥ 100000（即 ≥ libpq 10），并**书面记录具体值** |
| A-3 | 符号真实可用 | 在不连接数据库的前提下，仅导入模块并确认 `encrypt_password` 存在且签名含 4 个参数 | 导入成功、签名匹配 |
| A-4 | 不产生验证器 | **本步骤不得调用 `encrypt_password`** | 无任何验证器生成 |
| A-5 | 环境隔离 | 确认 `sys.prefix` 指向 venv，而非系统 Python | 隔离成立 |

**A-2 未通过（< 100000）时的处置**：立即停止，回到本报告重新选型；**不得**在旧 libpq 上尝试其它算法。

**A-4 的意义**：即便完成安装，"生成真实验证器"仍属**未授权动作**，需在 S2-b 单独授权后方可执行。本任务不因安装而获得该权限。

---

## §6 对 S2-b 既有设计文档的影响（不改冻结文件，仅声明需修订处）

| S2-b 文档 | 受影响条款 | 影响性质 |
|---|---|---|
| `S2B_SECRET_TRANSPORT_SPEC.md` | 以 `psql` 为载体描述的命令流（通道、`-1`、`ON_ERROR_STOP`、退出码表） | **载体变更**：由 `psql` 改为 Python + psycopg2；退出码表需按 Python 异常映射重写 |
| `S2B_SECRET_TRANSPORT_SPEC.md` | CH-1/CH-2/CH-3 三通道分离 | **保留**：三通道分离原则不变，仅实现手段变化 |
| `S2B_SECRET_TRANSPORT_SPEC.md` | SQL 构造唯一拼接点 | **保留**：仍为唯一拼接点，但"拼接"发生在 Python 侧 |
| `S2B_LIBPQ_VERIFIER_DESIGN.md` | C ABI 定义、`PQencryptPasswordConn` 调用序列 | **部分失效**：改由绑定调用；ABI 层描述降级为"绑定内部实现说明" |
| `S2B_LIBPQ_VERIFIER_DESIGN.md` | 验证器格式校验正则 V-1..V-7 | **保留**：仍然必需（纵深防御） |
| `S2B_LIBPQ_VERIFIER_DESIGN.md` | 内存生命周期表（无 zeroization 声明） | **需扩充**：新增 Python `str`/`bytes` 的生命周期与"无 zeroization"事实 |
| `S2B_SECURITY_RISK_MATRIX.md` | C2 通道评级 `UNKNOWN` | **必须更正**：升级为"机制 VERIFIED（原始文本落盘）" |
| `GCOS_APP_CREDENTIAL_SYNC_IMPLEMENTATION_DRAFT_S2B.md` | P0/P1 阶段步骤 | **需重写**为 Python 流程；`E-1..E-6` 进入条件不变 |

**声明**：上述均为"需修订"，本次**未修改任何 S2-b 文件**。修订本身需另立任务授权。

---

## §7 `S2B-BLK-2` 处置选项（由创始人选择，本文件不推荐）

> 前提事实（`VERIFIED`）：`ALTER ROLE ... PASSWORD '<验证器>'` 的**原始文本**会被写入 `pg_stat_statements` 文本文件并跨重启保留；执行期在 `pg_stat_activity.query` 完整可见。规范化文本**不适用**（utility 路径 `jstate == NULL`）。是否真的发生取决于目标库是否加载该扩展（`UNKNOWN`，须按已启用假设处理）。

| 选项 | 内容 | 消除哪些暴露 | 残留暴露 | 代价 |
|---|---|---|---|---|
| **B-1 接受残留风险** | 不新增 GUC 变更，执行后立即轮换该验证器所属身份的使用面 | 无 | `pg_stat_statements` 落盘、`pg_stat_activity`、日志、`pgaudit`、外部采集 | 需书面接受"验证器长期留在统计文本文件" |
| **B-2 事务内 GUC 抑制** | C-5 两项 `SET LOCAL` + C-6 只读核验 | `pg_stat_statements`、`pg_stat_activity` | 日志（`log_statement=ddl` / 失败语句）、`pgaudit`、外部采集 | 需超级用户级 GUC 变更；需 GUC 存在性探测分支；实现复杂度上升 |
| **B-3 改契约（不推荐，且本任务禁止）** | 放弃 `ALTER ROLE ... WITH PASSWORD` 逐字契约 | — | — | **违反冻结契约，不予考虑** |

**必须说清的一句话**：任何选项都**不能**让验证器"零暴露"。B-2 只是把两张最容易查询的表关掉，**日志面仍然敞开**。

**验证器暴露与明文暴露的区别（不可混淆）**：明文暴露 = 直接获得可用口令；验证器暴露 = 获得可离线字典攻击的材料，攻击者仍需网络访问与口令强度不足两个前提。二者严重度不同，但**都不是零**。

---

## §8 若创始人不批准 P-1 的替代路径

| 情形 | 替代 | 代价 |
|---|---|---|
| 不接受二进制 wheel | 改装 `psycopg 3.3.9 [binary]`（同为二进制，问题未解）或先装工具链从 sdist 构建 `psycopg2` | 后者需系统级安装编译器 + libpq 开发件 |
| 不接受引入 Python | 改 P-3 自编 C | 需系统级安装工具链与 libpq，改动面最大 |
| 不接受任何新增运行时 | **无可行路径**：Node `pg@8.23.1` 无验证器构建 API（`lib/crypto/` 仅 `sasl.js`/`cert-signatures.js`/`utils.js`），不自行实现 SCRAM 即无法生成验证器 | 只能回到 S2-a 路线，而该路线已因 `S2B-BLK-1`/`BLK-3` 终止 |

---

## §9 停止声明

- 本文件为**方案提交**，不是实施记录。
- 未安装任何软件，未创建任何 venv，未下载任何 wheel，未修改任何依赖文件。
- 未连接数据库，未生成验证器，未执行 SQL。
- 未修改 `REVIEW-002` / `REVIEW-003` / 任何冻结文件或历史报告。
- **任务在此停止，等待创始人审阅。**
- 最终状态：`PASS — BINDING OPTION SELECTED FOR FOUNDER REVIEW`
