# Windows 持久性 NOT TESTED 清单

本轮不宣称解决真实断电级原子性。以下项目保持 NOT TESTED：

1. 文件 `flush()` 与 `os.fsync()` 在 Windows/NTFS 上对不同缓存层的实际持久化行为。
2. `os.replace()` 的目录级原子性在进程强杀、断电、磁盘写满条件下的表现。
3. 目录元数据持久化；本实现未执行目录 fsync/FlushFileBuffers。
4. Journal、RecoveryEvidence、receipt、目标文件之间的跨文件持久化顺序。
5. 真实 Windows/NTFS 断电与进程强杀后的恢复一致性。
6. 真实 PostgreSQL/psycopg2 与真实 COMMIT 不确定结果。
7. 真实 T-08 独立进程认证与真实凭证生成、发布、同步或轮换。
8. 具备全部文件写权限的攻击者同时改写目标、Journal、Evidence 与 receipt 的场景。

receipt 与 Evidence 的摘要均为本地自校验，不是数字签名。离线 Fake Adapter 测试 PASS 不得替代上述环境验证。
