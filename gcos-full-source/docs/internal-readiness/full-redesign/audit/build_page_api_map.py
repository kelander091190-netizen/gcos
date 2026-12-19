#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Static, evidence-based page -> API -> service -> permission mapping.

Read-only. Does not execute, modify or infer business facts beyond what is
literally present in source. Used for deliverables 1/2/3 of the full redesign.
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
WEB = ROOT / "apps/web/src/app"
API = ROOT / "apps/api/src"
OUT = ROOT / "docs/internal-readiness/full-redesign/audit"

# API controller endpoints actually declared in the authoritative backend.
endpoints = {}
for p in API.rglob("*.controller.ts"):
    src = p.read_text(encoding="utf-8", errors="ignore")
    ctrl = re.search(r"@Controller\(['\"]([^'\"]+)", src)
    if not ctrl:
        continue
    base = ctrl.group(1)
    for m in re.finditer(r"@(Get|Post|Patch|Put|Delete)\((?:['\"]([^'\"]*)['\"])?\)", src):
        endpoints.setdefault(f"/{base}/{m.group(2) or ''}".rstrip("/"), set()).add(m.group(1).upper())

# Client modules and the functions the pages actually call.
client_funcs = {}
for p in (ROOT / "apps/web/src/lib").glob("*.ts"):
    if "api" not in p.name.lower():
        continue
    src = p.read_text(encoding="utf-8", errors="ignore")
    client_funcs[p.stem] = sorted(set(re.findall(r"export (?:async )?function\s+(\w+)", src)))

def group(route):
    if route.startswith("/platform"): return "platform_admin"
    if route.startswith("/dashboard"): return "merchant_console"
    if route.startswith(("/s/", "/cart/", "/checkout/", "/order/", "/pay/", "/orders", "/refunds", "/support", "/notifications")): return "buyer"
    if route.startswith("/w/"): return "w3_public_site"
    return "public_marketing"

def permissions(src):
    hits = []
    for token, label in [
        ("SessionGuard", "session_guard"),
        ("BuyerSessionGuard", "buyer_session_guard"),
        ("withTenant", "tenant_scoped"),
        ("PlatformRole", "platform_role"),
        ("requireRole", "role_check"),
        ("permission", "permission_check"),
        ("StepUp", "step_up"),
    ]:
        if token in src: hits.append(label)
    return sorted(set(hits)) or ["public_or_client_only"]

pages = []
for p in WEB.rglob("page.tsx"):
    rel = p.relative_to(WEB).as_posix()
    if rel.endswith("/page.tsx"): rel = rel[:-9]
    route = "/" + ("" if rel in (".", "") else rel)
    route = re.sub(r"\[([^\]]+)\]", r":\1", route)
    src = p.read_text(encoding="utf-8", errors="ignore")
    imports = sorted(set(re.findall(r"from\s+['\"]([^'\"]*(?:api|Api)[^'\"]*)['\"]", src)))
    calls = sorted(set(re.findall(r"\b(\w*(?:Api|api)\w*)\.\w+\(", src)))
    forms = len(re.findall(r"<form\b", src))
    buttons = len(re.findall(r"<button\b", src))
    submits = len(re.findall(r"requestSubmit|type=[\"']submit[\"']|onClick=", src))
    loading = "loading" in src or "spinner" in src
    empty = "ui-empty" in src or "暂无" in src or "empty" in src.lower()
    error = "alert-error" in src or "ui-error" in src or "catch" in src
    client_mods = sorted({Path(i).stem for i in imports})
    exposed = sorted({f for m in client_mods for f in client_funcs.get(m, [])})
    pages.append({
        "route": route,
        "group": group(route),
        "file": str(p.relative_to(ROOT)).replace("\\", "/"),
        "apiImports": imports,
        "apiClientModules": client_mods,
        "apiFunctionsDeclaredInImportedClients": exposed,
        "clientCallSites": calls,
        "ui": {
            "forms": forms, "buttons": buttons, "eventHandlers": submits,
            "hasLoadingState": loading, "hasEmptyState": empty, "hasErrorState": error,
        },
        "permissionHints": permissions(src),
    })
pages.sort(key=lambda x: x["route"])

result = {
    "generated_by": "static source audit; no runtime mutation",
    "routeCount": len(pages),
    "apiControllerEndpointCount": len(endpoints),
    "groups": {g: sum(1 for p in pages if p["group"] == g) for g in sorted({p["group"] for p in pages})},
    "pages": pages,
    "apiEndpoints": {k: sorted(v) for k, v in sorted(endpoints.items())},
}
(OUT / "PAGE_API_PERMISSION_MAP.json").write_text(
    json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
)

lines = [
    "# GCOS 全站页面 / API / 权限静态映射",
    "",
    "本文件由源码静态扫描生成，不执行业务、不写数据库。",
    "",
    f"- 路由数：{result['routeCount']}",
    f"- API controller 端点数：{result['apiControllerEndpointCount']}",
    "- 分组：" + "、".join(f"{k} {v}" for k, v in result["groups"].items()),
    "",
    "| 路由 | 分组 | API 客户端 | 表单 | 按钮 | 事件 | 加载/空/错误 | 权限线索 |",
    "|---|---|---|---:|---:|---:|---|---|",
]
for p in pages:
    ui = p["ui"]
    lines.append(
        f"| `{p['route']}` | {p['group']} | {', '.join(p['apiClientModules']) or '—'} | "
        f"{ui['forms']} | {ui['buttons']} | {ui['eventHandlers']} | "
        f"{'Y' if ui['hasLoadingState'] else '-'}/{'Y' if ui['hasEmptyState'] else '-'}/{'Y' if ui['hasErrorState'] else '-'} | "
        f"{', '.join(p['permissionHints'])} |"
    )
(OUT / "PAGE_API_PERMISSION_MAP.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
print(json.dumps({"routes": result["routeCount"], "endpoints": result["apiControllerEndpointCount"], "groups": result["groups"]}, ensure_ascii=False))
