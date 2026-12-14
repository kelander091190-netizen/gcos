# GCOS Python 环境准备回滚说明

本任务没有修改系统 Python、全局 pip、数据库、Credgen 源码或冻结决策。回滚范围仅限本任务新建的隔离环境与 `.venvs/.gitignore` 防护文件。本轮**未执行任何回滚或删除**。

## 1. 最小可逆回滚：禁用 venv

推荐先重命名，保留可恢复性：

```text
E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/.venvs/credgen-pg312
```

改名示例：

```text
.venvs/credgen-pg312.disabled-20261201
```

运行前确认没有进程占用该 venv 内的 Python 或 DLL。重命名后，任何仍旧指向原路径的脚本都会立即失效，从而暴露需要调整的引用。

## 2. 仅卸载依赖

如果只想移除包但保留 venv：

```bash
"E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/.venvs/credgen-pg312/Scripts/python.exe" -m pip uninstall -y psycopg2-binary
```

该命令只影响隔离 venv，不影响系统 Python。执行后可用：

```bash
"E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/.venvs/credgen-pg312/Scripts/python.exe" -m pip show psycopg2-binary
```

预期为未找到包。

## 3. 完全移除隔离环境

仅在创始人明确批准后执行。建议先把整个目录移入回收站或备份位置，不要直接永久删除：

```text
E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/.venvs/credgen-pg312
```

不要删除 `I:/GCOS` 中任何备份快照，也不要删除其他 `.venvs` 内容。

## 4. Git 防护文件

本任务创建：

```text
E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/.venvs/.gitignore
```

内容：

```text
*
!.gitignore
```

如需撤销防护，仅在确认未来不会初始化 Git 或不会误提交 venv 内容时删除该文件。

## 5. 证据保留

以下目录包含可复核证据，回滚环境时建议保留：

```text
docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDGEN_PYTHON_ENV_PREP_001/
```

包括官方 wheel、wheel 元数据、requirements、安装日志、离线验证日志、离线测试日志和 runner。删除这些证据会使本任务的 SHA 与审计链失效。

## 6. 系统级回滚

不需要。未修改：

```text
C:/Users/Administrator/AppData/Local/Programs/Python/Python312
系统 PATH
全局 pip
```
