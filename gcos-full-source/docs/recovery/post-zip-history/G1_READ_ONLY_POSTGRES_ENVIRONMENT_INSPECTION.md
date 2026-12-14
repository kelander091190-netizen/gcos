# G1 — 隔离 PostgreSQL 环境只读检查报告

- 文件：`G1_READ_ONLY_POSTGRES_ENVIRONMENT_INSPECTION.md`
- 任务：`GCOS-MVP05-S2-G1-READ-ONLY-POSTGRES-ENVIRONMENT-INSPECTION-001`
- 日期：2026-11-28
- 授权人：GCOS 创始人
- 授权状态：APPROVED
- 授权依据：创始人明确回复“批准 A”
- 类型：READ-ONLY ENVIRONMENT AND DATABASE STATE INSPECTION
- 前置任务：26I-A1
- 最终状态：**PASS — READ-ONLY ENVIRONMENT INSPECTION COMPLETE**

> 本 PASS 仅表示本轮只读检查完成。它不表示 Migration、G12、T1–T12 通过，不表示应用连接已验证，不表示 CartModule 已切换，也不自动进入 B 阶段。

---

## 一、授权范围与边界遵守

### 1.1 本轮允许

- 只读检查 Docker daemon 状态；
- 只读检查现有 PostgreSQL 测试容器；
- 核对容器名称、ID、镜像 digest、运行状态、健康状态、端口绑定；
- 只读检查数据卷是否存在及其关联关系；
- 使用现有测试环境连接配置，只读确认数据库是否可连接；
- 只读检查数据库名称、版本、Schema、表、索引、约束、RLS 与 Migration 状态；
- 只读核对 24 号任务失败后的数据库残留状态；
- 保存命令输出、检查结果和 SHA-256 证据。

### 1.2 严格禁止事项与本轮状态

| 禁止事项 | 本轮状态 |
|---|---|
| 执行 0001–0015 Migration | 未执行 |
| 执行 G12 | 未执行 |
| 执行 T1–T12 | 未执行 |
| 执行 INSERT/UPDATE/DELETE/TRUNCATE/CREATE/ALTER/DROP | 未执行 |
| 启动、停止、重启、重建容器 | 未执行 |
| 创建、删除、清理、修改数据卷 | 未执行 |
| 修改 Docker Compose 文件 | 未执行 |
| 修改应用源码、数据库配置、环境变量、密码 | 未执行 |
| 切换 CartModule | 未执行 |
| 连接生产/云端/非指定隔离数据库 | 未执行 |
| 输出、复制或写入明文数据库密码 | 未执行 |
| 修改历史审计报告或既有 Migration 文件 | 未执行 |
| 修改、删除、清理备份 | 未执行 |

数据库会话中设置了 `default_transaction_read_only = on`，所有 SQL 均为目录只读查询。

---

## 二、检查时间与目标标识

| 项目 | 值 |
|---|---|
| 检查开始本地时间 | `2026-11-28T15:39:58+08:00` |
| Docker 环境检查窗口 | `2026-11-28T07:40:18Z` — `2026-11-28T07:40:20Z` |
| 数据卷检查窗口 | `2026-11-28T07:40:25Z` — `2026-11-28T07:40:26Z` |
| 数据库只读检查窗口 | `2026-11-28T07:40:48Z` — `2026-11-28T07:40:49Z` |
| 目标容器 | `gcos-mvp05-s2-pg16-test` |
| 目标数据库 | `gcos_mvp05_s2_test` |
| 检查连接角色 | `gcos_test_admin` |
| 凭证来源 | 容器内 `/docker-entrypoint-initdb.d/db.env`，来自只读 bind mount |
| 凭证输出 | 未打印、未复制、未写入报告或日志 |

---

## 三、G1-01 Docker 环境检查结果

### 3.1 命令与证据

证据日志：`GCOS_BACKUP_SYSTEM/G1_READ_ONLY_DOCKER_ENV.log`

实际执行的只读命令主要包括：

```text
docker version --format '{{.Client.Version}}|{{.Server.Version}}'
docker info --format '{{.ServerVersion}}|{{.Name}}|{{.OperatingSystem}}'
docker ps -a --filter 'name=gcos-mvp05-s2' --format ...
docker ps -a --filter 'name=gcos' --format ...
docker image inspect postgres:16.6 --format ...
docker inspect gcos-mvp05-s2-pg16-test --format <selected fields>
```

### 3.2 检查结果

| 检查项 | 结果 |
|---|---|
| Docker daemon | 可用，`docker version` Client/Server 均为 `29.9.3` |
| Docker context/name | `docker-desktop` |
| Docker OS | Docker Desktop |
| 目标容器是否存在 | 是 |
| 容器 ID | `7078212b61c2e4aad78d33ab6807ae6e3ce73236500b0b1680f06bec9edf6273` |
| 容器短 ID | `7078212b61c2` |
| 镜像 | `postgres:16.6` |
| 镜像 RepoDigest | `postgres@sha256:557fea37a744d5f4c8faab304b0a90858b53ab119735a88c131fd19dab802f36` |
| 镜像 ID | `sha256:557fea37a744d5f4c8faab304b0a90858b53ab119735a88c131fd19dab802f36` |
| 状态 | `running` |
| 健康状态 | `healthy` |
| `docker ps` 显示 | `Up 3 hours (healthy)` |
| 端口绑定 | `127.0.0.1:55432 -> 5432/tcp` |
| 是否绑定公网地址 | 否；HostIp 为 `127.0.0.1` |
| RestartPolicy | `no` |
| 标签 | `gcos.ephemeral=true`，`gcos.project=GCOS`，`gcos.purpose=mvp05-s2-cart-pg16-test` |
| 其他同名/疑似相关容器 | 未发现；`docker ps -a --filter name=gcos` 仅返回目标容器 |

### 3.3 结论

G1-01 PASS。当前 Docker daemon 可用，目标容器存在且正在健康运行，端口仅绑定本地回环地址，镜像 digest 与 23 号报告记录一致。

---

## 四、G1-02 数据卷检查结果

### 4.1 命令与证据

证据日志：`GCOS_BACKUP_SYSTEM/G1_READ_ONLY_VOLUME.log`

实际执行的只读命令主要包括：

```text
docker volume ls --filter 'name=gcos-mvp05-s2'
docker volume inspect gcos-mvp05-s2-pg16-test-data --format <selected fields>
docker inspect gcos-mvp05-s2-pg16-test --format '{{json .Mounts}}'
```

### 4.2 检查结果

| 检查项 | 结果 |
|---|---|
| 数据卷是否存在 | 是 |
| 卷名 | `gcos-mvp05-s2-pg16-test-data` |
| Driver | `local` |
| Mountpoint | `/var/lib/docker/volumes/gcos-mvp05-s2-pg16-test-data/_data` |
| Labels | `null` |
| 是否关联目标容器 | 是 |
| 容器内挂载点 | `/var/lib/postgresql/data` |
| RW | true |
| Mode | `z` |
| 绑定挂载 | `/run/desktop/mnt/host/c/Users/Administrator/.gcos_pg16_env` → `/docker-entrypoint-initdb.d`，`ro`，RW=false |

### 4.3 结论

G1-02 PASS。目标数据卷存在并挂载到目标 PostgreSQL 数据目录；凭证 bind mount 为只读。本轮未挂载、卸载、清理或修改任何卷。

---

## 五、G1-03 数据库连接检查结果

### 5.1 连接方式

仅在目标容器 `running|healthy` 且数据库服务已运行时连接。使用容器内既有凭证配置：

```text
docker exec -i gcos-mvp05-s2-pg16-test sh -c \
  '. /docker-entrypoint-initdb.d/db.env; export PGPASSWORD="$POSTGRES_PASSWORD"; \
   psql -X -v ON_ERROR_STOP=1 -U gcos_test_admin -d gcos_mvp05_s2_test -At'
```

说明：

- 命令文本不包含明文密码；
- 环境变量仅来源于容器内既有只读配置；
- 未修改连接配置；
- 未连接应用账号；
- 未连接生产、云端或未知数据库；
- 数据库会话设置 `default_transaction_read_only = on`；
- 会话回报 `READ_ONLY_SESSION|on`。

### 5.2 连接结果

| 检查项 | 结果 |
|---|---|
| 数据库连接 | 成功 |
| `DB_EXIT` | 0 |
| 当前数据库 | `gcos_mvp05_s2_test` |
| 当前连接角色 | `gcos_test_admin` |
| PostgreSQL 版本 | `PostgreSQL 16.6 (Debian 16.6-1.pgdg120+1) on x86_64-pc-linux-gnu, compiled by gcc (Debian 12.2.0-14) 12.2.0, 64-bit` |

### 5.3 结论

G1-03 PASS。目标数据库可连接，版本为 PostgreSQL 16.6，连接角色与历史迁移管理角色一致。

---

## 六、G1-04 数据库与 Schema 检查结果

### 6.1 命令与证据

证据日志：`GCOS_BACKUP_SYSTEM/G1_READ_ONLY_DB_STATE.log`

只读 SQL 查询覆盖：

- `pg_namespace`：public schema；
- `pg_tables`：业务表与迁移表；
- `pg_indexes`：索引；
- `pg_constraint`：约束；
- `pg_proc`：函数；
- `pg_trigger`：非内部触发器；
- `pg_class.relrowsecurity` / `relforcerowsecurity`：RLS；
- `pg_policies`：策略；
- `to_regclass()`：指定对象存在性；
- `pg_roles`：角色存在性。

### 6.2 public schema 与对象清单

| 检查项 | 结果 |
|---|---|
| public schema | 存在 |
| public schema owner | `pg_database_owner` |
| public schema 是否为空 | 是 |
| 表数量 | 0 |
| 索引数量 | 0 |
| 约束数量 | 0 |
| public schema 函数数量 | 0 |
| 非内部触发器数量 | 0 |
| RLS 记录 | 无业务表，因此无 RLS 行 |
| Policy 记录 | 无 |
| Migration 记录表 | 未发现 `gcos_migration%` 表 |

### 6.3 指定对象存在性

| 对象 | 结果 |
|---|---|
| `public.product` | ABSENT |
| `public.cart` | ABSENT |
| `public.cart_item` | ABSENT |
| `public.public_store_index` | ABSENT |
| `public.public_website_index` | ABSENT |
| `product_id_store_tenant_uq` 约束 | count=0 |
| `cart_active_buyer_uq` 约束 | count=0 |
| `gcos_tenant_id()` 函数 | count=0 |
| `gcos_app` 角色 | exists=false |
| `gcos_test_app` 角色 | exists=true |
| `gcos_test_admin` 角色 | exists=true |

### 6.4 24 号任务失败后的实际残留状态

| 项目 | 结果 |
|---|---|
| 24 号失败后是否留下 `public.product` | 否 |
| 是否留下 cart/cart_item | 否 |
| 是否留下 0014 索引/约束/策略/RLS | 否 |
| 是否留下 0014a `product_id_store_tenant_uq` | 否 |
| 是否留下任何 public schema 业务对象 | 否 |
| 当前状态是否与 24 号“事务已回滚、public schema 仍为空”一致 | 是 |

### 6.5 结论

G1-04 PASS。当前目标数据库 public schema 为空，没有发现 24 号失败后的业务对象残留，也没有发现 0014/0014a 的已应用痕迹。

---

## 七、G1-05 Migration 状态检查结果

### 7.1 判定口径

本轮不根据文件存在、账本登记或历史报告推断 Migration 已执行。Migration 实际状态必须由数据库对象和数据库内 Migration 记录共同证明。

本轮分别记录：

| 维度 | 本轮结果 |
|---|---|
| 文件已登记 | 26I-A1 已确认账本注册 17 个 UP 步骤；0015 Up/Down 已登记 |
| 数据库实际存在对应对象 | 否；public schema 为空，无 0001–0015 业务对象 |
| Migration 执行记录是否存在 | 否；未发现 `gcos_migration%` 表，也无任何 applied 记录可查 |
| 是否能够确认事务回滚 | 当前 catalog 与历史 24 号报告一致，未发现残留；事务内部历史由 24 号报告证明 |
| 是否存在状态不一致 | 未发现数据库内部不一致；“文件登记但未执行”属于执行前正常状态 |

### 7.2 17 步 UP 的数据库实际状态

| step | migration_id | 数据库实际对象状态 | 数据库执行记录 |
|---:|---|---|---|
| 1 | `0001_auth_tenant` | 未发现 tenant/gcos_app 相关对象；`gcos_app` 角色不存在 | 无 |
| 2 | `0002_store` | 未发现 store 对象 | 无 |
| 3 | `0003_file_object` | 未发现 file object 对象 | 无 |
| 4 | `0004_product` | `public.product` ABSENT | 无 |
| 5 | `0005_file_scan_security` | 未发现相关对象 | 无 |
| 6 | `0006_orders_delivery` | 未发现 order/delivery/public_store_index 对象 | 无 |
| 7 | `0007_platform_admin` | 未发现平台函数/表对象 | 无 |
| 8 | `0008_platform_owner_uniqueness` | 未发现相关约束 | 无 |
| 9 | `0009_platform_owner_lifecycle` | 未发现相关函数 | 无 |
| 10 | `0010_platform_owner_audit_identity` | 未发现相关函数/约束 | 无 |
| 11 | `0011_website_builder` | 未发现 website/public_website_index 对象 | 无 |
| 12 | `0012_website_public_index_acl` | 未发现索引表或 ACL 对象 | 无 |
| 13 | `0013_quote_fee` | 未发现 quote/fee 对象 | 无 |
| 14 | `0013_quote_access_write.patch` | 未发现 patched finalize 对象 | 无 |
| 15 | `0014a_cart_guard_fix` | `product_id_store_tenant_uq` count=0 | 无 |
| 16 | `0014_cart` | cart/cart_item ABSENT | 无 |
| 17 | `0015_security_definer_owner_hardening` | 未发现 27 函数 Owner/ACL 变更痕迹 | 无 |

### 7.3 结论

G1-05 PASS。当前数据库处于未初始化状态，17 步 UP 均未在数据库中执行。账本文件登记与数据库实际状态已分别记录；未发现把“文件登记”误认为“数据库已执行”的证据冲突。

---

## 八、未能核验或不在本轮范围的项目

| 项目 | 状态 | 原因 |
|---|---|---|
| 明文数据库密码值 | NOT INSPECTED | 授权禁止输出、复制或写入明文密码 |
| 应用账号 `gcos_app` 连接能力 | NOT VERIFIABLE | `gcos_app` 角色当前不存在；应用连接门禁属于 G5 |
| 24 号失败事务内部日志细节 | HISTORICAL EVIDENCE ONLY | 当前 catalog 只能证明无残留；事务过程以 24 号报告和原始日志为准 |
| 数据卷内部文件级内容 | NOT INSPECTED | 本轮仅进行 Docker 层只读检查，不读取数据库物理文件 |
| 其他数据库或容器 | NOT INSPECTED | 授权仅限指定隔离测试环境 |
| Migration 执行 | NOT RUN | 本任务明确禁止 |
| G12 / T1–T12 | NOT RUN | 本任务明确禁止 |

上述项目均不构成 G1 只读检查失败的缺失项。

---

## 九、是否具备进入下一阶段的环境条件

### 9.1 环境判断

当前环境具备进入后续授权判断的条件：

- Docker daemon 可用；
- 目标容器存在、running、healthy；
- 镜像 digest 与历史记录一致；
- 端口仅绑定 `127.0.0.1:55432`；
- 数据卷存在并关联目标容器；
- 目标数据库可连接；
- 目标 public schema 为空；
- 未发现 24 号失败后的残留对象；
- 未发现不明 Migration 执行状态；
- 未发现需要修复环境、启动服务、修改配置或写入数据库的前置条件。

### 9.2 授权边界

这不等同于 B 阶段授权。

若创始人明确批准 B，可从当前空库状态进入完整 17 步 UP Migration。若未获批准，数据库侧保持停止。

本轮未自动进入 B，未执行任何 Migration。

---

## 十、证据文件与 SHA-256

本轮保存的证据日志：

| 文件 | 大小(bytes) | SHA-256 |
|---|---:|---|
| `GCOS_BACKUP_SYSTEM/G1_READ_ONLY_DOCKER_ENV.log` | 1,617 | `472b21a44c700fa7a453d8d1c13b3a2493e379efedf0b9d97e3374d0124c8ad0` |
| `GCOS_BACKUP_SYSTEM/G1_READ_ONLY_VOLUME.log` | 834 | `bc4caa2800547505a391f568686603a398f48380027643ea307dd31cefcc5ebb` |
| `GCOS_BACKUP_SYSTEM/G1_READ_ONLY_DB_STATE.log` | 1,084 | `05489fc38f71c48af73ca117df706ff1109147d2771900eaf941ccc93dcace2e` |

本轮新增交付文件：

1. `docs/recovery/post-zip-history/G1_READ_ONLY_POSTGRES_ENVIRONMENT_INSPECTION.md`
2. `GCOS_BACKUP_SYSTEM/G1_READ_ONLY_POSTGRES_SHA256.csv`

新增文件 SHA-256 以 `G1_READ_ONLY_POSTGRES_SHA256.csv` 为准；CSV 自引用行按既有规则留空，避免循环引用。

---

## 十一、最终状态

**PASS — READ_ONLY ENVIRONMENT INSPECTION COMPLETE**

该状态仅表示：

- 只读环境检查完成；
- 容器、卷、数据库连接与数据库状态已实际核验；
- 24 号失败后的残留状态已核验；
- 当前数据库未初始化，适合在明确授权后进入完整 17 步 UP；
- 未发现需要停止并请求修复的异常状态。

该状态不表示：

- Migration 已执行；
- G12 已执行；
- T1–T12 已通过；
- Cart/Quote 集成已通过；
- 应用连接门禁已通过；
- CartModule 已切换。

---

## 十二、最终停止条件

完成 G1 后立即停止。

- 不自动进入 B 阶段；
- 不执行 17 个 Migration；
- 不执行 G12；
- 不执行 T1–T12；
- 不切换 CartModule；
- 不修改源码、密码、容器、数据卷或备份；
- 等待创始人下一步授权。

**AUTHORIZATION: READ-ONLY A ONLY. NO MIGRATION EXECUTION AUTHORIZED.**
