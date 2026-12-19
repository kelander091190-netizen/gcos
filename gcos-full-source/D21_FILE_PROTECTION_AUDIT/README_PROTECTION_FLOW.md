# D-21 决策包防改写保护流程

**任务编号**：`GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-D21-ANTI-REWRITE-PROTECTION-001`
**授权**：创始人书面批准（LIMITED CONTROLLED FILE-INTEGRITY PROTECTION IMPLEMENTATION）
**性质**：文件完整性保护，**不是**决策签署或凭证实施授权。

---

## 1. 保护对象

- 主档：`docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDENTIAL_FOUNDER_DECISION_PACKAGE_001/GCOS_MVP05_S2_CREDENTIAL_FOUNDER_DECISION_PACKAGE_001.md`
- 登记：`.../GCOS_MVP05_S2_CREDENTIAL_DECISION_SHA256.csv` 的 **DL-01**

主档已设为**只读**。请知悉：**Windows 只读属性不是安全边界**，不能阻止所有程序或高权限进程写入；它只是提示性防护。真正的控制是下面的写前门禁、结构检查和受控发布。

---

## 2. 标准流程（所有命令在 `D21_FILE_PROTECTION_AUDIT/` 下执行）

```bash
python gcos_d21_integrity.py preflight          # P2：读 DL-01，与主档 SHA 逐位比较；不一致 exit 2
python gcos_d21_integrity.py prepare-work       # 生成独立工作副本并做结构检查
# 只在 work/ 副本上工作，绝不在主档上直接编辑
python gcos_d21_integrity.py check              # P3：17 项结构检查（从实际文件内容派生判据）
python gcos_d21_integrity.py prepare-candidate  # 生成候选文件与候选清单到 staging/
python gcos_d21_integrity.py publish --confirm  # P4：显式发布；先备份原件、再原子替换、发布后复核
python gcos_d21_integrity.py restore --confirm  # 需要时从 recovery/ 恢复，证据副本不会被消耗
python gcos_d21_integrity.py audit              # P5：查看审计记录数
```

**发布规则**：工作副本未通过检查 → 禁止发布；候选文件与候选清单不匹配 → 禁止发布；发布前必须保留原主档与原 DL-01 的可恢复副本；发布时**不直接覆盖**正式 DL-01，而是用候选清单在受控发布动作中替换；任一环节失败立即 STOP，**不自动重试、不自动修复**。

---

## 3. 审计记录为什么是"一条记录一个文件"

本环境实测：**新建文件首次写入后即被外部进程持有，第二次 `open(...,"a")` 必然 `PermissionError`**（与 `backup_log.ndjson` 同型）。为同时满足"追加式"与"不得静默覆盖/清理历史记录"，采用：

- `audit/AUDIT_NNNN_<OP>_<时间戳>.json`：每条记录一个**独占创建、不可变**文件；
- `audit/INTEGRITY_AUDIT.ndjson`：首条 PROTECT 记录，保留原样不动；
- 只新增，不覆盖、不清理。

每条记录含：任务编号、操作时间、操作文件、修改前 SHA、修改后 SHA、检查结果、发布结果、恢复结果。**不含任何密码、API Key 或凭证**。

---

## 4. 能力边界

1. 只读属性可被高权限进程或持有写句柄的程序绕过。
2. 写前门禁只在**流程被遵守时**有效；绕过脚本的外部写入只能由下一次 `preflight` 事后发现。
3. 结构检查能发现"解析—序列化"类改写特征（表格重排、转义、实体、§3.1 表格化），但不能证明没有发生语义级、无结构变化的内容替换——所以还要比对 SHA-256。
4. 本保护**不改变**编辑器/插件/同步工具配置，也未启用 Windows 全局审计；根因仍未确认（见取证报告 `MULTIPLE PLAUSIBLE CAUSES — UNRESOLVED`）。

---

## 5. 禁止事项（沿用授权第二节）

不得修改 D-21 决策内容、D-22/D-23/D-24、Rev3/Rev4/Rev5、三份 ERRATA、历史快照或备份；不得删除备份；不得修改 editor_sdk / Prettier / 插件 / 同步工具 / 系统设置；不得启用 Windows 全局审计；不得执行数据库 / SQL / Migration / 应用源码操作；不得填 `GCOS_LOCK_KEY`；不得代替创始人签署。
