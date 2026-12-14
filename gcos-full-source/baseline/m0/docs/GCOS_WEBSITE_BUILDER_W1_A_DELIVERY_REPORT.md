# GCOS Website Builder W1-A — 安全边界专项只读核验

**任务编号：** GCOS-WEBSITE-W1-A-SECURITY-CHECK  
**任务性质：** 创始人验收前专项核验  
**授权等级：** 只读  
**目标：** 核验 W1-A 新增的 SECURITY DEFINER、公共索引、RLS 和不可变机制是否存在安全缺陷。

## 一、严格权限边界

本轮只允许：

- 阅读代码和 Migration。
- 阅读数据库函数、触发器、权限和策略定义。
- 执行只读 SQL 查询。
- 执行现有只读测试或安全检查。
- 输出核验结果。

明确禁止：

- 修改任何文件。
- 修改数据库结构或数据。
- 新增 Migration。
- 修改 W0 设计。
- 修改测试代码。
- 修复问题。
- Commit / Tag / Push。
- 清理或移动任何未跟踪文件。

发现问题时只报告，不要自行修复。

## 二、重点核验内容

### 1. SECURITY DEFINER 函数

检查 `0011_website_builder.sql` 中全部新增 SECURITY DEFINER 函数：

- 是否固定安全的 `search_path`。
- 是否对数据库对象使用明确的 Schema 限定。
- 是否存在动态 SQL 注入风险。
- 函数 Owner 是否具有必要且最小的权限。
- 是否错误地向 PUBLIC 或不必要角色开放 EXECUTE。
- 是否能被普通商户通过直接调用函数绕过业务权限。
- 是否可能借助函数修改其他 Tenant 的业务数据。
- 是否存在依赖调用者可控 Session 参数、客户端 tenant_id 或不可信上下文的情况。

重点判断：SECURITY DEFINER 是否仅用于完成必要的公共索引同步，而没有形成通用 RLS 绕过入口。

### 2. public_website_index

核验：

- 是否只包含公开访问所必需的最小字段。
- 是否可能泄漏商户邮箱、内部文件路径、私有商品信息或其他业务数据。
- 未发布、已取消发布、无有效 Release 的网站是否无法通过索引访问。
- Website slug 修改后索引是否正确同步。
- Website 删除或状态变化后索引是否正确处理。
- Release 指针变化与索引更新是否处于同一事务。
- 普通商户是否可以直接写入、伪造或篡改公共索引。
- 是否存在跨 Tenant 索引覆盖或越权修改的可能。

### 3. RLS 与关联完整性

核验 6 张业务表：

- RLS ENABLE + FORCE 是否全部生效。
- `gcos_app` 是否仍为 NOSUPERUSER / NOBYPASSRLS。
- Tenant 策略是否使用可信服务端 Tenant 上下文。
- 复合 FK 是否真正阻止跨 Tenant 关联。
- Website、Page、Theme、Version、Release、Publish 之间是否可能形成跨 Tenant 引用。
- `website_release.pages` JSONB 中的 page_id / version_id 是否在服务端发布时进行完整归属校验。
- `website_publish` 的 current_release_id / previous_release_id 是否可能指向其他 Website 或 Tenant 的 Release。

### 4. 不可变机制

核验：

- Version 和 Release 是否都具备数据库级 UPDATE / DELETE 保护。
- 普通应用角色无法通过修改 immutable 字段绕过保护。
- Trigger 是否覆盖 UPDATE 和 DELETE。
- 是否存在 TRUNCATE、权限配置或其他普通商户可利用的绕过方式。
- 发布事务是否可能在创建 Version 后留下不完整 Release。

### 5. 商品与文件引用

核验：

- 商品 ID 是否经过 Tenant 和 Store 归属校验。
- 价格是否只从真实 Product 数据读取。
- 无效商品引用是否只产生 Warning 并在公开渲染时跳过。
- file_object ID 是否校验 Tenant 归属和文件状态。
- 是否存在直接暴露 MinIO 私有对象地址的路径。

## 三、问题分级

请按以下级别报告：

- **P0：** 可导致跨租户数据泄漏、任意越权写入、严重权限绕过。
- **P1：** 可能导致公共索引伪造、发布状态不一致、不可变机制被绕过。
- **P2：** 设计或边界问题，暂未构成直接安全漏洞。
- **P3：** 非阻断性改进建议。

每个问题必须提供：

1. 具体文件与函数 / SQL 对象。
2. 触发条件。
3. 实际影响。
4. 是否可以被普通商户角色利用。
5. 是否阻断 W1-A 验收。

没有发现的问题明确写 PASS，不要为了凑报告而制造问题。

## 四、交付结果

只提交一份简明核验结果：

- SECURITY DEFINER：PASS / FAIL
- Public Index：PASS / FAIL
- RLS 与复合关联：PASS / FAIL
- Version / Release 不可变：PASS / FAIL
- 商品与文件引用：PASS / FAIL
- P0 / P1 / P2 / P3 问题清单
- 是否建议正式验收 W1-A
- 当前 Git HEAD 与工作区状态是否保持不变

**核验结束立即停止，等待创始人决定。不得自行修复或归档。**
