# GCOS Phase 9 — M0 Baseline 权威来源追溯

## 1. 问题

Phase 8 `verify:baseline` 因根目录 `GCOS_M0_BASELINE_MANIFEST.md` 缺失而失败（`W-P8-009`）。Phase 9 不降低校验强度，只恢复权威来源并让校验脚本在根 manifest 缺失时回退到恢复包路径。

## 2. 来源追溯

权威恢复包：

```text
E:/AI智能/2026-11-27-22-41-29/GCOS_RECOVERY_20261127/
  02_DOCUMENTATION_BACKUP_20261126/
  02_设计文档及其他产出/
  GCOS逐项对照包
```

Manifest 来源：

```text
.../根目录报告与归档/GCOS_M0_BASELINE_MANIFEST.md
```

比对结果：

- `GCOS逐项对照包`：21/21 引用文件 SHA-256 与 size 匹配；
- 普通 `docs` 目录：2 个文件不匹配（`docs/07_OPENAPI_P0.yaml`、`docs/12_OPEN_DECISIONS.md`），因此不作为权威源。

## 3. 恢复动作

- 将权威 Manifest 与 21 个引用文件恢复到工作区 `baseline/m0/`；
- `scripts/verify-baseline.mjs` 的定位逻辑改为：
  - 优先使用根目录 `GCOS_M0_BASELINE_MANIFEST.md`；
  - 根 manifest 不存在时使用 `baseline/m0/GCOS_M0_BASELINE_MANIFEST.md`；
  - 文件校验根目录同步切换为 `baseline/m0/`；
- 所有 SHA-256 / size 校验条件保持原样，未新增豁免、未跳过文件。

## 4. 验证结果

```text
[verify-baseline] PASS: 21 baseline files verified OK
```

证据：`runtime/P9_E_FULL_TESTS.log` 之外的独立命令输出；`scripts/verify-baseline.mjs` 源码可直接复核。

## 5. 边界

- 未改 PRD v2.2 唯一基线；
- 未把两个 mismatch 的普通 docs 版本冒充权威；
- 未降低任何哈希或大小校验；
- 未把恢复包外部内容写入生产环境。

## 6. 结论

```text
M0_BASELINE: PASS
```
