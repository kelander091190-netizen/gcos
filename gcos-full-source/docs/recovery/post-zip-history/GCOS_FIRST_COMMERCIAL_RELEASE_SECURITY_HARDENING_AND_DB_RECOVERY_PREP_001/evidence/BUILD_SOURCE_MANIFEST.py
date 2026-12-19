from __future__ import annotations

import difflib
import hashlib
from pathlib import Path

WORKSPACE = Path(r"<AUTHORITY_WORKSPACE>")
BACKUP = Path(
    r"<BACKUP_ROOT>/GCOS_BACKUP_20261201_154459/project_workspace/GCOS_WORKSPACE_20261127"
)
DELIVER = WORKSPACE / (
    "docs/recovery/post-zip-history/"
    "GCOS_FIRST_COMMERCIAL_RELEASE_SECURITY_HARDENING_AND_DB_RECOVERY_PREP_001"
)

EXPECTED_CHANGED = {
    "apps/api/src/app.module.ts",
    "apps/api/src/auth/auth.controller.ts",
    "apps/api/src/common/api-error.ts",
    "apps/api/src/config.ts",
    "apps/api/src/main.ts",
    "apps/api/src/order/order.service.ts",
    "apps/api/src/order/public-order.controller.ts",
    "apps/api/src/platform/platform-auth.controller.ts",
    ".env.example",
}
EXPECTED_ADDED = {
    "apps/api/src/common/deployment-environment.test.ts",
    "apps/api/src/common/deployment-environment.ts",
    "apps/api/src/common/rate-limit/rate-limit-rule.ts",
    "apps/api/src/common/rate-limit/rate-limit-store.ts",
    "apps/api/src/common/rate-limit/rate-limit-tokens.ts",
    "apps/api/src/common/rate-limit/rate-limit.guard.ts",
    "apps/api/src/common/rate-limit/rate-limit.module.ts",
    "apps/api/src/common/rate-limit/rate-limit.test.ts",
    "apps/api/src/common/rate-limit/redis-rate-limit.store.ts",
}

CATEGORY = {
    "apps/api/src/config.ts": "Mock 支付 / 环境默认 Fail Closed",
    "apps/api/src/order/order.service.ts": "Mock 支付 Fail Closed",
    "apps/api/src/auth/auth.controller.ts": "Cookie Secure + 注册/登录限流",
    "apps/api/src/platform/platform-auth.controller.ts": "Cookie Secure + 平台登录限流",
    "apps/api/src/common/api-error.ts": "限流错误码",
    "apps/api/src/app.module.ts": "限流模块接线",
    "apps/api/src/main.ts": "TRUST_PROXY 显式配置",
    "apps/api/src/order/public-order.controller.ts": "公开订单/支付限流",
    ".env.example": "安全配置说明",
    "apps/api/src/common/deployment-environment.ts": "环境分类统一入口",
    "apps/api/src/common/deployment-environment.test.ts": "环境分类单测",
    "apps/api/src/common/rate-limit/rate-limit-rule.ts": "限流规则与 key 构造",
    "apps/api/src/common/rate-limit/rate-limit-store.ts": "限流存储接口",
    "apps/api/src/common/rate-limit/rate-limit-tokens.ts": "限流 DI token",
    "apps/api/src/common/rate-limit/redis-rate-limit.store.ts": "Redis Lua 原子计数",
    "apps/api/src/common/rate-limit/rate-limit.guard.ts": "全局限流守卫",
    "apps/api/src/common/rate-limit/rate-limit.module.ts": "限流模块",
    "apps/api/src/common/rate-limit/rate-limit.test.ts": "限流单测",
}


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def line_count(path: Path) -> int:
    data = path.read_bytes()
    if not data:
        return 0
    return data.count(b"\n") + (0 if data.endswith(b"\n") else 1)


def scan_scope() -> tuple[set[str], set[str], set[str]]:
    roots = ["apps/api/src"]
    extras = [".env.example"]
    current: set[str] = set()
    before: set[str] = set()
    for root in roots:
        cp, bp = WORKSPACE / root, BACKUP / root
        current |= {
            str(p.relative_to(WORKSPACE)).replace("\\", "/") for p in cp.rglob("*") if p.is_file()
        }
        before |= {
            str(p.relative_to(BACKUP)).replace("\\", "/") for p in bp.rglob("*") if p.is_file()
        }
    for rel in extras:
        if (WORKSPACE / rel).exists():
            current.add(rel)
        if (BACKUP / rel).exists():
            before.add(rel)
    added = current - before
    removed = before - current
    changed = {
        rel
        for rel in current & before
        if sha256(WORKSPACE / rel) != sha256(BACKUP / rel)
    }
    return changed, added, removed


changed, added, removed = scan_scope()
if changed != EXPECTED_CHANGED:
    raise SystemExit(f"UNEXPECTED_CHANGED={sorted(changed ^ EXPECTED_CHANGED)}")
if added != EXPECTED_ADDED:
    raise SystemExit(f"UNEXPECTED_ADDED={sorted(added ^ EXPECTED_ADDED)}")
if removed:
    raise SystemExit(f"UNEXPECTED_REMOVED={sorted(removed)}")

ordered = sorted(EXPECTED_CHANGED | EXPECTED_ADDED)
rows = []
diff_parts = [
    "# SOURCE DIFF AFTER SECURITY HARDENING",
    f"TASK: GCOS-FIRST-COMMERCIAL-RELEASE-SECURITY-HARDENING-AND-DB-RECOVERY-PREP-001",
    f"BEFORE_SNAPSHOT: {BACKUP}",
    "",
]
for rel in ordered:
    cur = WORKSPACE / rel
    old = BACKUP / rel
    before_sha = sha256(old) if old.exists() else "ABSENT"
    after_sha = sha256(cur)
    before_lines = line_count(old) if old.exists() else 0
    after_lines = line_count(cur)
    rows.append(
        f"| `{rel}` | {CATEGORY[rel]} | "
        f"{'MODIFIED' if old.exists() else 'ADDED'} | "
        f"{before_sha[:16]}... | {after_sha[:16]}... | "
        f"{before_lines} → {after_lines} |"
    )
    old_lines = old.read_text(encoding="utf-8").splitlines(keepends=True) if old.exists() else []
    new_lines = cur.read_text(encoding="utf-8").splitlines(keepends=True)
    diff_parts.append(f"--- a/{rel}")
    diff_parts.append(f"+++ b/{rel}")
    diff_parts.extend(
        difflib.unified_diff(
            old_lines,
            new_lines,
            fromfile=f"a/{rel}",
            tofile=f"b/{rel}",
            n=3,
        )
    )
    diff_parts.append("")

manifest = [
    "# 源码差异清单",
    "",
    "## 1. 范围与基线",
    "",
    "- 任务：`GCOS-FIRST-COMMERCIAL-RELEASE-SECURITY-HARDENING-AND-DB-RECOVERY-PREP-001`",
    "- 修改前基线：`<BACKUP_ROOT>/GCOS_BACKUP_20261201_154459/project_workspace/GCOS_WORKSPACE_20261127`",
    "- 工作区：`<AUTHORITY_WORKSPACE>`",
    "- 对比范围：`apps/api/src/**` 与 `.env.example`",
    "- 对比结果：新增 9、修改 9、删除 0；未发现范围外源码变化。",
    "- 完整哈希见 `SHA256SUMS.txt`；逐行 diff 见 `evidence/SOURCE_DIFF_AFTER.diff`。",
    "",
    "## 2. 文件清单",
    "",
    "| 文件 | 类别 | 状态 | 修改前 SHA-256（截断） | 修改后 SHA-256（截断） | 行数 |",
    "|---|---|---|---|---|---|",
    *rows,
    "",
    "## 3. 禁止范围核对",
    "",
    "- `cart/`、`quote/` 目录：未修改。",
    "- `checkout`、`ledger`、`refund`、`provider` 独立源码目录：当前源码树中不存在；也未新增相关文件。",
    "- `order/order.service.ts` 的变化仅限 Mock 支付调用门禁；未改变订单领域、金额、支付 Provider 或结算逻辑。",
    "- `db/**` 配置源码与 DB 配置修复权威清单：本轮未修改；由独立静态核验复验。",
    "- 未新增运行时依赖；`package.json` 与 `pnpm-lock.yaml` 未修改。",
    "",
    "## 4. 结论",
    "",
    "SOURCE_CHANGE_SCOPE: PASS",
    "",
]
(DELIVER / "SOURCE_CHANGE_MANIFEST.md").write_text("\n".join(manifest), encoding="utf-8")
(DELIVER / "evidence" / "SOURCE_DIFF_AFTER.diff").write_text(
    "\n".join(diff_parts), encoding="utf-8"
)
print(f"CHANGED={len(changed)} ADDED={len(added)} REMOVED={len(removed)}")
print("SOURCE_CHANGE_SCOPE=PASS")
