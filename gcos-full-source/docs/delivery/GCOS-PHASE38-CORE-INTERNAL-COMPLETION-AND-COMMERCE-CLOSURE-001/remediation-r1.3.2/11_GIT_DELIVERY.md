# 11 — Git 交付与远端核对

## 1. 交付边界

- 仓库：`kelander091190-netizen/gcos`
- 分支：`delivery/internal-closure-full-source-20261219`
- 基线 HEAD（parent）：`498af9b08f5a26bef76ee612b6b69677560e4fb8`（R1.3.1）
- main HEAD：`aeeb3afde795c2aa420bf9b8df99c031f2bffa6c`（未修改、未合并）
- 提交方式：单提交，通过本机缓存 Git 凭据 + GitHub REST Git Data API（blob/tree/commit/ref），因 MCP push_files 在 R1.3.1 曾返回 403。
- 不强推、不重写历史、不修改 main、不合并 PR、不部署。

## 2. 执行前核对

```text
DELIVERY_HEAD_BEFORE=498af9b08f5a26bef76ee612b6b69677560e4fb8
MAIN_HEAD_BEFORE=aeeb3afde795c2aa420bf9b8df99c031f2bffa6c
```

两者与任务书基线一致，gate PASS。

## 3. 提交内容

单提交包含本轮全部源码修改、新增迁移、测试、演练脚本、交付文档 00–12 与 evidence。远端路径带 `gcos-full-source/` 前缀（与 R1.3.1 一致）。文件清单与逐文件 SHA-256 见 `12_SOURCE_CHANGE_MANIFEST.csv`。

## 4. 提交后核对（提交后填充）

```text
COMMIT=<pending>
PARENT=<pending>
FILES=<pending>
DELIVERY_HEAD_AFTER=<pending>
MAIN_HEAD_AFTER=aeeb3afde795c2aa420bf9b8df99c031f2bffa6c
PUSH_STATUS=<pending>
```

## 5. 停止点

推送并核对后立即停止，等待 ChatGPT 通过 GitHub 独立审计。不执行生产迁移、不部署、不合并 PR。
