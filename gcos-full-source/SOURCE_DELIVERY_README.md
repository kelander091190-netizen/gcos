# GCOS 完整源码交付（2026-12-14）

本目录为 GCOS 全栈完整源码快照，来源于唯一权威工作区。

## 目录结构

- `apps/api/src` — 后端 NestJS 源码（568 TS 文件，约 91k 行）
- `apps/web/src` — 前端 Next.js 源码（178 文件，约 32k 行）
- `apps/worker/src` — Worker 源码
- `packages` — 共享契约包（含冻结的 payment-state-machine.ts）
- `infrastructure` — 数据库 Migration 与基础设施
- `scripts` / `tests` / `baseline` — 脚本、测试、基线
- `docs` — 文档与验收报告（Markdown/文本，已排除截图证据）

## 已排除

node_modules、dist/构建产物、.next* 缓存、zip/tar.gz 压缩包、图片/日志等非源码二进制。

## 状态声明

COMMERCIAL_RELEASE = NOT_READY。本交付为源码快照，非商业发布。
