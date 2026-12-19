# 12 — Git 交付与差异核查

## 1. 交付分支与基线

- 仓库：`kelander091190-netizen/gcos`
- 执行分支：`delivery/internal-closure-full-source-20261219`
- R1.2 起始 HEAD：`f9582bcbcaf7bc80bd711f6555c940310bc386cd`
- `main`：`aeeb3afde795c2aa420bf9b8df99c031f2bffa6c`
- 本地克隆：`C:\Users\Administrator\gcos_git_work\gcos_remediation_clone`
- Git 源码子树：`gcos-full-source/`

## 2. 纪律

- 未修改 `main`。
- 未强推、未重写历史、未合并 PR、未部署。
- 推送前重新核对远端 delivery HEAD；如发现新增提交先分析，不覆盖。
- 提交为追加式 commit。

## 3. 差异核查方法

R1.2 源码、文档与证据从权威工作区同步到 Git 克隆后，以 `git diff --name-status` 为权威差异。`11_SOURCE_CHANGE_MANIFEST.csv` 由该差异直接生成，逐行核对：

- 条目数一致。
- 缺失项为 0，额外项为 0。
- 顺序完全一致。

核对结果保存于 `evidence/manifest_verification.log`。证据 `.log` 因仓库 `.gitignore` 默认排除，按 R1.1 既有做法用 `git add -f` 显式纳入版本控制。

## 4. 提交与推送结果

全部为追加式提交，未使用 amend、rebase、force push 或历史重写：

```text
0672b884bf1363934a3bb2bc9c6e30f1667f7fa8  Phase38 R1.2 real business metering and quota closure
  63 files changed, 22362 insertions(+), 215 deletions(-)
```

推送轨迹：

```text
f9582bcb..0672b884  delivery/internal-closure-full-source-20261219 -> delivery/internal-closure-full-source-20261219
```

## 5. 远端核对

- 远端 delivery HEAD：`0672b884bf1363934a3bb2bc9c6e30f1667f7fa8`
- 本地 delivery HEAD：同上
- 远端 `main`：`aeeb3afde795c2aa420bf9b8df99c031f2bffa6c`，未变化
- 工作区 clean：`git status --short` 为空

后续如出现仅用于修正文档一致性的追加提交，不改变源码、迁移、测试、验收结论或上述功能交付验证点；当前最终 HEAD 以 `git ls-remote --heads origin delivery/internal-closure-full-source-20261219` 为准。R1.2 的功能交付验证点为 `0672b884bf1363934a3bb2bc9c6e30f1667f7fa8`；其后 `246cc412d538d2555c592f4e753ee3838bc6041d` 仅补充 Git 交付证据与哈希记录。

