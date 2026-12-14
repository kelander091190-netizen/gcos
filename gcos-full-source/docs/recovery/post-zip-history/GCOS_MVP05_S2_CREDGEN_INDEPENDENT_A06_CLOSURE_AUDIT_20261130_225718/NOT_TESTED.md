# NOT TESTED 清单

本轮独立审计未执行以下项目，不因离线 75/75 PASS 或动态探针结果作任何通过推断：

- 真实 PostgreSQL 连接、真实 psycopg2 驱动、真实 SQL 执行结果。
- 真实 `COMMIT` 不确定结果、连接断开、网络分区、数据库重启。
- 连接池或代理下的会话级 advisory lock 语义（U-23 / 4d）。
- 真实 `repr(conn)` 输出与 `7g` 相关泄露场景。
- R-43：`pg_hba` 允许 credgen 主机登录 ROLE-A/目标库。
- R-44：ROLE-A 连接配额与维护窗口。
- 真实 T-08 独立进程认证（测试使用固定测试 Adapter 路径，不是生产 Adapter）。
- 真实凭证生成、发布、同步、轮换、主机文件权限与操作系统层残留。
- 真实 NTFS 原子替换、磁盘写满、断电、进程强杀下 Journal/RecoveryEvidence 的字节级持久化行为。
- 真实 Windows 命名互斥体在跨会话、服务账户和权限边界下的行为。
- 生产环境崩溃恢复演练与人工恢复 SOP 的执行。
- 本轮 V3 清单中最终修复报告 SHA 不一致的外部改写来源与责任链；仅观察到 mtime 晚于清单且存在 Markdown 格式化特征，未做取证归因。
