# SECURITY TEST REPORT

状态：**PASS_WITH_GAPS（数据库隔离/权限/事务安全实测通过；依赖漏洞与文件魔数/扫描链路仍开放）**

## 1. 已执行安全验证

### 1.1 数据库隔离与最小权限（隔离 PG16，角色 `gcos_app` NOSUPERUSER NOBYSSRLS）

证据：`evidence/db/unified_0056_0057_verify.log`（PASS=86 FAIL=0）。

- **伪装防护**：无 GUC → 三表 0 行；仅 platform_scope 或仅 actor → 0 行；旧单 GUC `app.platform_context='1'` → 0 行（后门无效）。
- **跨租户**：租户 A 读/改租户 B 的 `order_access`（0 行 / 权限拒绝）、`ops_dispute`（仅见自己 1 行；跨租户 UPDATE 0 行且库值不变）、`ops_dispute_evidence`（仅本租户 + 本争议平台证据）。
- **伪造写入**：租户 A 插入 `tenant_id=B` 争议被 RLS WITH CHECK 拒绝；向 B 争议插证据被拒绝；租户/买家写 `PLATFORM/SYSTEM` 证据被拒绝。
- **买家分支**：`app.user_id=buyer-1` 仅见自有 NULL-tenant 争议与证据；`buyer-2` 0 行；买家不能见租户争议；可向自有争议追加 BUYER 证据。
- **平台分支**：双 GUC 可见全部 3 争议/4 证据/2 order_access；可向租户争议写 PLATFORM 证据。
- **最小授权**：`gcos_app` 对 `order_access` 的 UPDATE/DELETE 被撤销（permission denied，T17–T18）；无 `ops_dispute` DELETE 授权（T19）。
- **Definer 函数**：owner=`gcos_platform_definer_rls`（BYPASSRLS、NOLOGIN），`prosecdef=t`，`search_path=pg_catalog, public, pg_temp`；PUBLIC 无 EXECUTE，仅 `gcos_app` 有；仅返回 `(tenant_id, order_id)`；非法输入（错 token/非 64 hex/空单号）返回 0 行。
- **事务本地性**：事务内切换 GUC 立即生效于新租户；COMMIT 后本地 GUC 自动清除（再次查询 0 行）；ROLLBACK 不留证据行。
- **权限矩阵**：0057 恢复 0033+0050 终态（`16,15,10,7,2`），SUPPORT/VIEWER 无 `platform:refund:resolve` 等高位权限；SRE 仅 2 位。

### 1.2 应用层安全

- 任务中心路由权限位静态/反射测试 6 项通过（读=`platform:order:read`，写=`platform:refund:resolve`；与 0057 SQL 交叉断言）。
- 分页严格校验消除 `Number()` 隐式转换/`Infinity`/科学计数等异常输入进入 SQL 参数（39 项 DTO 测试）。
- 任务状态修改与审计同事务：审计失败/COMMIT 失败均整体回滚，不产生虚假成功审计（20 项单测覆盖）。
- 冻结安全边界文件未改动（`session.guard.ts`、`platform.guard.ts`、`payment-state-machine.ts`）。

### 1.3 依赖与文件安全核查（开放项）

- 依赖：`pnpm audit --json` → 705 依赖，**critical 3 / high 18 / moderate 31 / low 6**，exit 1；未修复（`DEPENDENCY_SECURITY_REVIEW.md`）。
- 文件：未发现魔数检测实现；扫描链路依赖 MinIO/ClamAV 外部服务，本环境未运行 → 外部阻断（`FILE_SECURITY_REVIEW.md`）。

## 2. 未执行/无法执行的安全测试

- 真实 HTTP 越权测试（未启动 API 进程做会话级 403/401 冒烟；依赖守卫逻辑未改，权限位由单测与 SQL 矩阵交叉验证）。
- 日志/密钥泄漏扫描、依赖 SCA 白名单、渗透测试不在本轮。
- 文件上传恶意样本/EICAR 扫描测试受 MinIO/ClamAV 外部阻断。

## 3. 结论

数据库与已改应用路径安全验证通过；依赖漏洞（3C/18H）与文件扫描缺口未修复，故 `SECURITY_STATUS = PASS_WITH_GAPS`，`COMMERCIAL_RELEASE_STATUS = NOT_IMPLEMENTED`（不满足商业发布门禁）。
