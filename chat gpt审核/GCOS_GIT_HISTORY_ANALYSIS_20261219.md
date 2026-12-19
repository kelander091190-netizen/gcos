# GCOS Git 历史分析报告（2026-12-19）

性质：**只读研究**。本轮未执行任何 git 写操作（无 commit / push / merge / rebase / force-push / 删分支 / 重新初始化）。所有结论基于本地只读 git 命令 + GitHub MCP 只读查询。

---

## 0. 结论先行

- **无共同祖先属实**：远端 `main` 与交付分支 `delivery/internal-closure-full-source-20261219` 是两条各自独立、分别重建的 git 历史，根提交不同，没有任何共享 commit。
- **根因**：不是普通分叉，而是**同一项目（GCOS）的两份独立快照历史**。main 的历史起点是一份"审计报告包"，交付分支的历史起点是一份"完整源码快照"，作者身份、起点时间、顶层目录结构均不同。
- **本地 `git merge-base main ...` 失败的直接原因**：本地工作副本是**浅克隆**且**根本没有 main 引用/对象**（`fatal: Not a valid object name main`），并非单纯的"无共同祖先"。GitHub 端比较的 "No common ancestor" 才是真实的历史结论。
- **推荐**：以 main 为 base 新建分支，把 `gcos-full-source/` 作为**纯新增顶层目录**一次性叠加提交；不动 main、不强推、不丢失任何文件（详见第 5 节）。

---

## 1. merge-base 结论与根提交

### 1.1 本地实测

```
git -C <GIT_CLONE> merge-base main delivery/internal-closure-full-source-20261219
→ fatal: Not a valid object name main   （exit 128）
```

- 本地 `show-ref` 仅有 4 个引用：3 个 `refs/heads/delivery/*` + 1 个 `refs/remotes/origin/delivery/full-source-20261214`。**没有任何 main 引用**。
- 本地 `.git/shallow` 内容为 `44cbb566f8ed6ceab5faa504637c022e5deb584e`，`rev-parse --is-shallow-repository` = `true`。即本地是**浅克隆**，历史被人为截断。
- 因浅克隆，`rev-list --max-parents=0 delivery/...` 返回 `44cbb566`（"本地可见伪根"），但 `cat-file -p 44cbb566` 显示其真实父提交为 `c71b4b9985fefb29edcc48c21c6387170c0360e9`（远端存在，本地对象缺失）。**`44cbb566` 不是交付分支的真实根。**

### 1.2 远端真实根提交（经 GitHub MCP 逐链回溯确认）

| 分支 | 真实根提交 SHA | 根提交时间(UTC) | 根提交标题 | 根提交性质 |
|---|---|---|---|---|
| `main` | `d50b6009bb8c3252e5a02658207695d252281a47` | 2026-12-11 15:55:54 | GCOS Phase28 A/F independent audit handoff package (36 files, redacted) | 审计报告包（源码仅作为 `evidence/before_snapshot/*` 证据存在） |
| `delivery/internal-closure-full-source-20261219` | `8a16a20ee95d49de159a8c7b4344b1f809206724` | 2026-12-14 15:37:40 | GCOS full source snapshot 2026-12-14: complete monorepo (apps/packages/infra/docs) under gcos-full-source/ | 完整源码 monorepo 快照 |

两条链以各自根提交为起点单独 list_commits 均只返回 1 条，确认二者都是**无父提交**（真正根）。**结论：无 merge-base，无共同祖先。**

---

## 2. 两分支历史来源对比表

| 维度 | `main` | `delivery/internal-closure-full-source-20261219` |
|---|---|---|
| 远端 HEAD | `aeeb3afde795c2aa420bf9b8df99c031f2bffa6c` (2026-12-14 01:13 UTC, FINAL-CLOSEOUT-ERRATA) | `ecfa93a7520cc04ac0dda1c4bf1afa93d6d30163` (2026-12-19 00:44 UTC, publish full GCOS source tree) |
| 真实根提交 | `d50b6009` (2026-12-11) | `8a16a20e` (2026-12-14) |
| 提交数（远端完整链） | 约 41 条，时间跨度 12-11 ~ 12-14 | 约 62 条，时间跨度 12-14 ~ 12-19（本地浅克隆可见 49 条） |
| 主要作者身份 | `gcos-audit-delivery@users.noreply.github.com`、`gcos-delivery@local.invalid`、`kelander091190-netizen` | `delivery@gcos.local`、`gcos@local`、`kelander091190-netizen` |
| 历史主题 | Phase28~Phase37 审计交接、closeout、同步报告（**以审计/文档为主**） | Phase E → 内部全量闭环 → 全源码快照 → 财务/身份/安全修复（**以源码交付为主**） |
| 顶层树结构 | `.gitattributes`, `00~06_*.md` 审计文档, `apps/`, `docs/`, `evidence/`, `infrastructure/`, `phase29/`, `phase30/`, `phase31/`, `scripts/` | `gcos-full-source/`（完整 monorepo，9893 文件）+ `chat gpt审核/`（审计证据，22 文件） |
| 源码存放路径 | **顶层 `apps/api`、`apps/web`** | **`gcos-full-source/apps/{api,web,worker}`**（嵌套在子目录下） |
| 同一源码比对 | `apps/api/src/common/api-error.ts` blob = `6092e7d4…` | `gcos-full-source/apps/api/src/common/api-error.ts` blob = `d7e35630…`（内容同源但更新，多出 STEP_UP_003 binding/audit、AUDIT-5.1 target binding、ORDER_PAYMENT_PATH_CONFLICT、OPS_DEPENDENCY_UNAVAILABLE、POLICY_NOT_ALLOWED 等错误码） |

整体历史形状：`git log --all --graph` 显示为**一条线性链**（交付分支本地 49 提交串成单线，无 merge 节点），main 在本地不可见；两条链在时间上并行推进、无交叉。

---

## 3. "无共同祖先"根因判断

**判断：历史被重建 + 两份独立快照，而非真正的分叉。** 依据：

1. **起点性质不同**：main 的第一笔是"Phase28 审计交接包（脱敏 36 文件）"，源码只以证据形式出现；交付分支的第一笔是"完整 monorepo 全源码快照（gcos-full-source/）"。两者不是从同一份代码库分出，而是分别**重新初始化**了自己的提交链。
2. **作者身份不同**：main 早期用 `gcos-audit-delivery@users.noreply.github.com` / `gcos-delivery@local.invalid`；交付分支早期用 `delivery@gcos.local` / `gcos@local`。不同身份 = 不同 git 提交环境。
3. **源码同源但版本不同**：`api-error.ts` 两边结构高度一致（同一错误码体系），但交付分支含更多新错误码 → 同一项目源码的两个不同演进版本，交付分支是更晚更完整的快照。
4. **交付分支内部自证**：交付链上的提交消息反复出现 "main commit 5070641f / 064c17b1 / 819d1240 / 819d1240…"，而这些 SHA 实际上就在**交付分支自己的链上**（如 `5070641f` 已确认属于交付分支历史）。说明交付分支是从一条"曾被称作 main 的本地历史"重新导出/快照来的，与 GitHub 现存的 main（Phase28 起的审计包历史）是**两条平行重建的历史线**。
5. **本地浅克隆放大了问题**：本地 `.git/shallow` 把交付分支截断在 `44cbb566`，连交付分支自己的真实根 `8a16a20e` 都看不到，直接导致本地无法进行任何跨分支历史运算。

---

## 4. 风险评估

| 风险类型 | 说明 | 等级 |
|---|---|---|
| **覆盖风险** | 若把 `gcos-full-source/` 的内容搬进 main 的顶层 `apps/`，会用交付版源码覆盖 main 版 `apps/`（`api-error.ts` blob 已不同），造成 main 基线被改写 | 高 |
| **重复风险** | 若两处都保留（main 的 `apps/` + 新增 `gcos-full-source/apps/`），将出现两套 apps 源码并存，构建/引用/审计口径可能混乱 | 中（需明确取舍） |
| **丢失风险** | main 独有的 `phase29/`、`phase30/`、`phase31/`、顶层 `00~06_*.md` 审计文档、`evidence/` 与交付分支 `docs/internal-readiness/*` 并非一一对应；简单替换会丢失 main 的历史证据文件 | 高 |
| **浅克隆风险** | 本地 `.git/shallow` 缺失父对象，任何基于本地历史的 rebase/merge 会因缺对象失败，甚至产生错误结论 | 高 |
| **移动 main 风险** | 若 checkout 到 main 后操作，可能误改/误推 main（团队契约要求 main 冻结） | 高 |

---

## 5. 推荐的后续安全合并方案（本轮只出方案，不执行）

### 方案 A（推荐）：以 main 为 base 新建分支，把 `gcos-full-source/` 作为**纯新增目录**叠加一次提交

原理：main 的源码在顶层 `apps/`，交付源码在 `gcos-full-source/apps/`，**路径不冲突**。把交付分支的两个顶层目录整体 `checkout -- <path>` 到新分支，git 会把它们作为**纯新增（A）**写入暂存区，main 原有文件零改动、零删除。

```bash
cd <GIT_CLONE>

# 前置：补全本地历史（只读 fetch，不改任何分支；解除浅克隆 + 补 main 引用）
git fetch --unshallow origin || git fetch origin
git fetch origin main:refs/remotes/origin/main

# 1) 以远端 main 为基线新建交付分支（不 checkout main、不动 main）
git checkout -b delivery/internal-closure-rebased-20261219 origin/main

# 2) 把交付分支的顶层目录整体叠加为新增（纯 A，不覆盖 main 的 apps/）
git checkout delivery/internal-closure-full-source-20261219 -- gcos-full-source
git checkout delivery/internal-closure-full-source-20261219 -- "chat gpt审核"

# 3) 校验：确认只有新增、无修改(M)/删除(D) main 文件
git diff --cached --name-status | grep -E '^(M|D|R)'   # 期望：空
git diff --cached --name-status | grep -E '^A' | wc -l # 期望：9915（交付分支跟踪文件总数）
git status --short

# 4) 一次全新提交（父节点 = main HEAD，从此 main 成为合法祖先）
git commit -m "delivery: overlay full GCOS source snapshot + ChatGPT audit folder onto main baseline 20261219"

# 5) 首次推送新分支（非强推）
git push -u origin delivery/internal-closure-rebased-20261219
```

**保证条款**：
- **不动 main**：全程基于 `origin/main` 建新分支，不 checkout 本地 main、不 push main。
- **不强推**：新分支首次 `git push -u`，无 `--force`。
- **不丢失文件**：`git checkout <branch> -- <path>` 引入交付分支全部 9915 个跟踪文件；第 3 步校验确保 main 原有文件零 M/D。
- **不覆盖**：main 的 `apps/` 与 `gcos-full-source/apps/` 路径不同，文件级不冲突。

**已知取舍（需团队确认）**：方案 A 会保留两套 apps 源码（main 旧版 + 交付新版）。这是为"零丢失"做的有意设计。若要求只保留一套源码，需在**内容层**额外决策以哪套为准，这已超出 git 历史操作范畴。

### 备选方案 B（保留完整历史，不推荐作为交付）：`--allow-unrelated-histories` 合并

`git merge --allow-unrelated-histories delivery/internal-closure-full-source-20261219` 可把 62 个提交历史整体引入 main 历史图，但因路径不同，合并结果同样是两套 apps 并存，且会引入大量证据日志中间提交，污染交付主干。仅作"必须保留完整历史"时的选项。

### 不推荐方案 C：rebase 重写交付分支

`git rebase --onto main <root> delivery/...` 属于历史重写，叠加浅克隆缺父对象，风险最高，明确不推荐。

---

## 6. 只读声明

本报告全程仅使用只读命令：`git rev-parse / status / merge-base / rev-list / cat-file / ls-tree / show-ref / for-each-ref / remote -v / log` 与 GitHub MCP 的 `list_branches / get_commit / get_file_contents / list_commits`。**未对任何仓库执行写操作**，未改动工作区文件，未 commit、push、merge、rebase、force-push、删除分支或重新初始化仓库。所有变更方案仅停留在建议层面，待团队审批后再执行。
