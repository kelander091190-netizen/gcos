# Phase 3 执行前门禁：工作区路径核实

任务：`GCOS-COMMERCIAL-V1-PHASE3-OPERATIONAL-CLOSURE-001`

核验时间：2026-12-04 02:13 GMT+8

## 1. 权威路径判定

唯一 PRIMARY WORKSPACE：

```text
<AUTHORITY_WORKSPACE>
```

依据：

- `AGENTS.md` §雙區域工作與備份制度，第 52 行明确写为上述路径。
- `GCOS_BACKUP_SYSTEM/config.json` 的 `workspace_full`、`source_apps`、`source_packages`、`source_infrastructure`、`source_scripts`、`source_tests`、`source_root_files`、`website_next`、`postzip_history` 均指向上述路径。
- 当前 `<BACKUP_ROOT>/_backup_system/CURRENT.json` 指向 `GCOS_BACKUP_20261204_011116`，该备份为 Phase 2 前置基线，来源为上述 E 盘工作区。
- Phase 2 最终交付报告同样使用上述路径。

## 2. 与 `E:/GCOS_WORKSPACE_20261127` 的关系核实

只读 PowerShell 结果：

```text
Path          : <AUTHORITY_WORKSPACE>
Exists        : True
FullName      : <AUTHORITY_WORKSPACE>
LinkType      :
Target        :
Attributes    : Directory
CreationTime  : 2026-11-27T23:04:25.1699725+08:00
LastWriteTime : 2026-12-04T02:05:36.7594645+08:00

Path          : E:\GCOS_WORKSPACE_20261127
Exists        : False
FullName      :
LinkType      :
Target        :
Attributes    :
CreationTime  :
LastWriteTime :
```

补充枚举 E 盘根目录下所有名称含 `GCOS` 的目录：

```text
E_ROOT_GCOS_DIRS:
（空）
```

结论：

- `E:/GCOS_WORKSPACE_20261127` 当前不是可解析目录，不是 junction / symlink，也没有指向权威工作区的 Target。
- 未发现可证明两者为同一目录、硬链接、junction、symlink 或已迁移路径的文件系统证据。
- 不得将两者视为等价。Phase 3 只在 `<AUTHORITY_WORKSPACE>` 开发。
- 历史文档中的 `E:/GCOS_WORKSPACE_20261127` 仅按旧记录/简写处理，不作为当前开发路径。

## 3. 备份区关系

- BACKUP AREA：`<BACKUP_ROOT>`，仅备份，禁止开发。
- POLICY-004：`GCOS-INFRA-DUAL-AREA-BACKUP-POLICY-004`，`retention=20`，`CHAT-TRIGGERED BACKUP: DISABLED`。
- CURRENT：`GCOS_BACKUP_20261204_011116`，目录存在。
- 普通报告、对话、任务书、ADR、文档、测试结果不创建新完整备份包。
- 实际代码变更允许创建新完整备份包；必须先验证 SHA、ZIP CRC、恢复抽样与完整性，成功后更新 CURRENT。
- 备份失败立即停止代码变更；不删除历史备份，不绕过备份门禁。

GATE RESULT: PASS
