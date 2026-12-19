# 本地证据写入异常说明

本轮出现两类本地问题，均与数据库业务状态无关：

1. 首次前置检查的预期 SHA 常量抄录错误：0014a Down 文件预期值多写一个前缀字符，导致 `MIGRATION_SHA_PRECHECK_FAILED`。已核对 `MIGRATION_SHA256_COMPARISON.csv` 原文后修正；首次结果保留为 `PREFLIGHT_RESULTS_ATTEMPT1.json` / `PREFLIGHT_META_ATTEMPT1.txt`。这是断言错误，文档与源文件无误。
2. 后续前置检查写出 `PREFLIGHT_RESULTS*.json` / `FROZEN_SHA_PRECHECK*.csv` 时遇到本机文件写入权限异常；脚本已改为新文件名输出，但仍未在失败前保存完整管理连接结果。数据库侧未因此重试、未修改、未清理。

结论：正式封锁依据是 `AUTH_ATTEMPT_CATEGORY.txt` 与 `PRECHECK_STOP_SUMMARY.json`；本地写文件异常不得表述为数据库失败，也不得用于推断认证成功。
