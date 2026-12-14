# P0-A-R2 运行态入口核查报告

- 任务编号：`GCOS-POST-E-P0-A-R2-RUNTIME-SECURITY-VERIFICATION-001`
- 证据时间 UTC：`2026-12-05T10:02:25Z`

## 1. 结论

```text
STATIC_ENTRYPOINT_STATUS: PASS
RUNTIME_ENTRYPOINT_VERIFICATION: BLOCKED
RUNTIME_BOOTSTRAP_OBSERVED: FAIL
NODE_DIST_MAIN_STARTED: YES
APPLICATION_CONTEXT_READY: NO
API_LISTEN_REACHED: NO
HISTORICAL_DIST_REFERENCED: NO
```

当前 `apps/api/dist` 的静态入口与 R1 安全产物一致，正式启动脚本仍是 `node dist/main.js`，历史 dist 未被启动脚本引用。但隔离启动 `node dist/main.js` 后，NestJS 在解析 `PaymentInternalController` 依赖时失败，应用上下文未就绪，无法完成 R2 所要求的实际运行态入口与 DI 证据验证。

## 2. 当前 dist 清单与 R1 对齐

已生成全量文件 SHA-256 清单：

```text
docs/security/p0-a-resolve-unknown-containment/evidence/P0_A_R2_DIST_FILE_SHA256.txt
SHA-256: c123f7ea5e71306c90599b6bddfa48e2af356eab758ef9168a3b803dac9cf418
```

核验结果：

| 项目 | 值 |
|---|---|
| `apps/api/dist` 文件数 | `1004` |
| R1 关键产物核对 | `8/8` 与当前 dist 实际哈希一致 |
| `dist/main.js` SHA-256 | `e964bc7a4bc8e909980baac6889e0c882112e6e19503986cb4fb72ab7c02d371` |
| `dist/refund/refund.service.js` SHA-256 | `4e85bbdfdf3c51103507ff74eed19e1527779b70ef81247798de1a65ca85ce11` |
| fail-closed adapter SHA-256 | `cbbc3b158ba756ad90f02e15fb47919da521d061e60a8e00cf092ed2194f5a9e` |
| order-binding adapter SHA-256 | `af8e1d025ba509795b5e14b0aee37a7887f6b917e735b2a568f533c8aca3b4e1` |

### R1 哈希清单文档转录错误

`P0_A_R1_ARTIFACT_HASH_MANIFEST.md` 中 `refund/refund-unknown-evidence.js` 的哈希多写了一个 `9`：

```text
R1 清单：b99a40a12f4d890994a05d328f1a7b5784f53bc75994d60298329b7cfcc5c24a9
当前实际：b99a40a12f4d890994a05d328f1a7b5784f53bc7594d60298329b7cfcc5c24a9
```

当前 dist 实际哈希与 R1 当时构建输出一致，属于 R1 文档转录错误，不构成 dist 漂移。本任务未修改 R1 清单，记录为独立文档勘误建议。

## 3. 启动脚本与进程管理配置

| 文件 | 内容 |
|---|---|
| `apps/api/package.json` | `"start": "node dist/main.js"`；`"dev": "nest start --watch"`；`"build": "nest build"` |
| `apps/worker/package.json` | `"start": "node dist/main.js"`，属于 worker 包，不是 API 入口 |
| `apps/web/package.json` | `"start": "next start -p ${WEB_PORT:-3000}"` |
| 根 `package.json` | 无 API 启动脚本，仅有 build/test/typecheck/lint/verify/health |

发现的 Compose 配置仅包含 PostgreSQL、Redis、MinIO、ClamAV 基础设施，没有以 `dist/main.js` 启动 API 的服务定义。未发现 PM2、Supervisor、systemd 或 Procfile 形式的 API 启动配置。

## 4. 历史 dist 引用

在 `apps`、`scripts`、`infrastructure` 的配置与代码中检索：

```text
dist_pre_final_20261204
dist_pre_p0a_r1_20261205
```

结果：无匹配。二者均未作为启动入口引用。

## 5. 启动前进程与端口

- 未发现 GCOS API `dist/main.js` 进程。
- 端口 `3000/3001/3002/8080/8081` 未发现监听。
- 隔离端口 `43901` 启动前空闲。
- 隔离启动失败后复查：`43901` 未占用，未留下 `dist/main.js` 进程。

## 6. 实际隔离启动尝试

使用 `apps/api` 工作目录，以 `node dist/main.js` 启动，并通过 `NODE_OPTIONS=--require` 加载隔离探针。探针只替换 `pg` / `ioredis` / `bullmq` 网络客户端，避免连接任何 DB/Redis；没有修改 dist、源码、测试、DI 注册或 Provider 配置。

实际观察到 NestJS 日志：

```text
[NestFactory] Starting Nest application...
[InstanceLoader] ... dependencies initialized ...
[ExceptionHandler] Nest can't resolve dependencies of the
PaymentInternalController (?, PAYMENT_RECOVERY_WORKER) ...
```

进程 Exit Code：`1`。运行态探针输出文件未生成，因为 `NestFactory.create()` 未成功返回应用实例。

证据：

```text
docs/security/p0-a-resolve-unknown-containment/evidence/P0_A_R2_BOOTSTRAP_FAILURE.txt
SHA-256: 712a2c1d2de1081e052b24a0874cd444b36061ef5f76f64394cc9a9749e4e432
```

## 7. 边界说明

- 本任务真实执行了 `node dist/main.js`，但未获得可运行的 NestJS 应用上下文。
- 因此不得把静态模块图、编译产物检查或编译 harness 测试描述为完整 NestJS 运行态 PASS。
- 启动失败根因不是网络隔离，而是当前编译产物/源码中的 DI 缺陷；本任务不修复。
