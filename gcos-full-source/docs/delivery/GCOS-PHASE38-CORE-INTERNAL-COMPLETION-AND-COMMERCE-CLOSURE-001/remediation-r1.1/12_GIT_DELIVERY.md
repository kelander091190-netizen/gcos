# 12 — Git 交付与差异核查

## 1. 交付分支与基线

- 仓库：`kelander091190-netizen/gcos`
- 执行分支：`delivery/internal-closure-full-source-20261219`
- 基线 HEAD：`b6fd090c1cb38b8a791bc34e07a660e5041c6c32`
- `main`：`aeeb3afde795c2aa420bf9b8df9c031f2bffa6c`
- 本地克隆：`C:\Users\Administrator\gcos_git_work\gcos_remediation_clone`
- Git 源码子树：`gcos-full-source/`

## 2. 纪律

- 未修改 `main`。
- 未强推。
- 未重写历史。
- 未合并 PR。
- 推送前重新核对远端 delivery HEAD；如发现新增提交，先分析再追加，不覆盖。
- 提交为追加式 commit。

## 3. 差异核查方法

R1.1 源码与文档从权威工作区同步到 Git 克隆后，以以下方式核对：

```bash
git diff --name-status b6fd090c1cb38b8a791bc34e07a660e5041c6c32..HEAD
git diff --stat b6fd090c1cb38b8a791bc34e07a660e5041c6c32..HEAD
```

`11_SOURCE_CHANGE_MANIFEST.csv` 由实际 Git 差异生成，包含：

- `ADDED`：本轮新增文件。
- `MODIFIED`：本轮修改文件。
- 路径均相对仓库根，包含 `gcos-full-source/` 前缀。

核对脚本输出保存于 `evidence/manifest_vs_git_check.log`。

## 4. `postgres-unified.repository.ts` 争议结论

任务书要求解释 R1 文档称该文件未修改、但 Git diff 显示修改的矛盾。真实结论：

- 相对 R1 前后基线 `ed857230..HEAD`：diff 为空。
- Git blob：前后均为 `c6ec7008bf2bd2301ec01d89a7dd7cdb48475cc4`。
- 工作区与 Git clone 工作树 SHA-256：均为 `d9aef7a5ae1f8f093e3539d7bc02bd11d8b0a489bcb46abffc1222d59a56e092`。
- 相对 `main`：状态为 `A`，因为 delivery 分支整体新增了 R1 源码体系。

因此两种表述对应不同比较基准，不是文件被 R1.1 改动，也不是篡改 Git 历史。

## 5. 提交与推送结果

全部为追加式提交，未使用 amend、rebase、force push 或历史重写：

```text
6ecbe77f78ef3fcf476ad0dcfa11a31cb14c8485  Phase38 R1.1 authoritative commerce closure remediation
  75 files changed, 24202 insertions(+), 88 deletions(-)
e308b467fc8a9089c9298694d7e10059c22bd8d2  Add R1.1 Git delivery evidence and finalize manifest
  4 files changed, 58 insertions(+), 3 deletions(-)
e536b0fe5642d3c403b290e135194916c47396ad  Record final R1.1 manifest versus Git verification
  1 file changed, 4 insertions(+), 3 deletions(-)
```

推送轨迹：

```text
b6fd090c..6ecbe77f  delivery/internal-closure-full-source-20261219 -> delivery/internal-closure-full-source-20261219
6ecbe77f..e308b467  delivery/internal-closure-full-source-20261219 -> delivery/internal-closure-full-source-20261219
e308b467..e536b0fe  delivery/internal-closure-full-source-20261219 -> delivery/internal-closure-full-source-20261219
```

功能交付验证点核对：

- 远端 delivery HEAD：`e536b0fe5642d3c403b290e135194916c47396ad`
- 本地 delivery HEAD：同上
- 远端 `main`：`aeeb3afde795c2aa420bf9b8df99c031f2bffa6c`，未变化

后续如出现仅用于修正文档一致性的追加提交，不改变源码、迁移、测试、验收结论或上述功能交付验证点；当前最终 HEAD 以 `git ls-remote --heads origin delivery/internal-closure-full-source-20261219` 为准。完整命令与原始输出见 `evidence/git_delivery.log`。
