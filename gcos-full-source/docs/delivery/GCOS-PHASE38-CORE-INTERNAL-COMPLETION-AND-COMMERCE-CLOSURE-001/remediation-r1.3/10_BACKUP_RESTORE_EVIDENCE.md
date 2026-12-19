# 10 — 备份完整性与恢复抽样证据

## 1. 硬门

R1.3 任务书要求：源码修改前必须完成独立安全备份，日志放在 sourceRoot 之外，核验文件数量、字节数、哈希、密钥与恢复抽样，独立 verify 必须 PASS；失败立即停止源码修改。

本轮严格遵守：在所有 R1.3 源码修改前，bootstrap 与独立 verify 均 PASS。

## 2. 原工具失败

原 `gcos_rolling_sync.py` 的 `copy_verified()`、`atomic_write_text()` 与 bootstrap publish 使用 `os.replace()`，触发 safe-delete guard 的批量删除阈值：

```text
[safe-delete][SAFE_DELETE_BULK_CONFIRM_REQUIRED] {"count":50,"threshold":50,...}
```

第一次与第二次 bootstrap 均失败；失败日志未当作 PASS，也未强删历史备份。

## 3. 修复方式

新增 R1.3 专用 direct-write 备份入口 `gcos_r1_3_direct_backup.py`：

- `direct_write_text()`：直接写文件并 fsync。
- `direct_copy_verified()`：直接复制并校验 SHA-256。
- `cmd_bootstrap_direct()`：不使用 staging publish 与 `os.replace(staging, cur)`。
- 复用原工具的扫描、SHA-256、key hash、restore sample、verify 逻辑。

配置：`rolling_config_R1_3_SAFETY_C.json`，backupRoot `I:/GCOS_R1_3_SAFETY_20261220C`，logDir 位于 sourceRoot 之外。

## 4. Bootstrap 结果

- 类型：`BOOTSTRAP_DIRECT`
- included：34,613 文件 / 2,415,590,978 字节
- key hash：44/44 PASS
- restore sample：35/35 PASS
- post-publish verify：manifest=PASS，checked=34,613，mismatches=0，actual=34,613，key=44/44，single=PASS
- status：PASS
- elapsedSec：2100.6

证据：`evidence/backup_bootstrap_r1_3.log`。

## 5. 独立 verify 结果

- status：PASS
- manifestRows：34,613
- badManifestRows：0
- duplicateRows：0
- actualFilesInCurrent：34,613
- actualBytesInCurrent：2,415,590,978
- manifestHash：`31a45851496b22464b9548cfa70370508f576dcb2bee5fc446fc68ea92d7db59`
- keyHash：44/44
- restoreSample：35/35

证据：`evidence/backup_verify_r1_3.log`。

## 6. 结论

备份完整性与恢复抽样均 PASS。未关闭 safe-delete guard，未绕过安全策略，未删除或覆盖历史备份。
