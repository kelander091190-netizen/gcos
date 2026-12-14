# GCOS Website Builder W1 · 正式 Git 归档授权

**任务编号：** GCOS-W1-FORMAL-ARCHIVE  
**任务范围：** W1-A + W1-B + W1-C  
**授权性质：** 创始人正式授权 Git Commit 与 Annotated Tag  
**当前验收状态：** ACCEPTED WITH PRODUCTION CONDITIONS

## 一、归档目标

将以下三个阶段作为一个完整产品阶段正式归档：

- W1-A：Website Builder 后端与发布基础设施
- W1-B：可视化网站编辑器
- W1-C：公开网站渲染器与 P3 收尾

归档后，W1 进入正式关闭状态。

MinIO 和 ClamAV 真实环境验证仍为生产上线前强制条件，不得将其标记为完成。

## 二、归档前必须执行的检查

首先只读检查：

1. 当前分支、HEAD、Git 状态。
2. 历史 10 个 Tag 是否完整。
3. W1-A/B/C 所有修改文件和未跟踪文件。
4. 所有 W1-A/B/C 交付报告、独立审计报告、收尾报告及验收证据。
5. Migration 0011、0012 是否完整。
6. 是否存在密钥、真实支付凭证、个人隐私、临时文件、调试日志、缓存、构建产物。
7. 冻结文件是否有非授权修改。
8. 是否存在 W1 之外的其他开发内容。

不得直接执行 `git add .`。

## 三、归档文件处理规则

### 必须归档

- W1-A/B/C 正式源码。
- W1-A/B/C 对应测试。
- Migration 0011、0012 及对应 down migration。
- Website Builder 正式设计文档。
- W1-A、W1-B、W1-C 交付报告。
- W1-B、W1-C 独立审计报告。
- W1-C P3 收尾报告。
- 正式验收所需的截图及证据。

### 不得归档

- `.env`、密钥、真实支付凭证。
- `node_modules`、`.next`、`dist`、缓存。
- 临时数据库文件、临时测试数据。
- 与 W1 无关的临时文件。
- 未经确认的个人隐私数据。

如果无法判断某个未跟踪文件是否属于 W1，先停止归档并报告，不要擅自删除或提交。

## 四、冻结文件保护

以下内容不得修改：

- M0 冻结架构文件。
- PRD v2.2。
- M1-A.1 已关闭基线。
- M1-A.2 未授权事项。
- W0 最终设计决策。
- Migration 0011、0012 的既有内容。

不新增 Migration，不执行数据库结构变更。

## 五、Git 归档要求

归档前再次运行：

- API 测试。
- Web 测试。
- Shared / Contracts 测试。
- Typecheck。
- Lint。
- Build。
- `verify:baseline`。

如遇到既有 `scan-core` 无测试文件导致的全量测试退出码 1，保留原始记录，不得修改无关代码。

全部归档内容检查通过后：

1. 仅 Stage 已确认的 W1 文件。
2. 检查完整 Staged Diff。
3. 检查是否存在密钥、临时文件及无关修改。
4. 创建正式 Git Commit。
5. 创建 Annotated Tag：

   `v0.6.0-website-builder-w1`
6. 验证 Tag 指向新 Commit。
7. 验证新 Commit 的父提交、文件清单和变更范围。
8. 验证历史 10 个 Tag 全部保留。
9. 验证工作区干净。

## 六、严格禁止

- 不 Push。
- 不配置或添加 Remote。
- 不 Reset、Rebase、Force Push。
- 不修改业务代码。
- 不顺手修复其他历史问题。
- 不开发 W2。
- 不接入真实支付。
- 不修改 MinIO/ClamAV 测试环境制造 PASS。

## 七、最终交付报告

必须提供：

1. 最终 Commit SHA。
2. 父 Commit SHA。
3. Annotated Tag 名称及 Tag Object SHA。
4. 历史 Tag 数量与完整性。
5. 归档文件数量及分类。
6. 实际提交的 Migration 清单。
7. 测试结果。
8. 冻结文件校验结果。
9. Git 工作区状态。
10. 未归档文件及原因。
11. MinIO/ClamAV 生产上线前遗留事项。

完成后停止，不开始下一阶段。

**本次授权只覆盖 W1-A/B/C 正式归档，不授权其他开发或历史重构。**
