#!/usr/bin/env python3
"""Phase36/37 final delivery GitHub commit via the authenticated WorkBuddy GitHub MCP proxy.

Reads the 9 authoritative files from the E workspace byte-exact, re-checks remote
main HEAD against the baseline gate, pushes them in ONE commit via push_files,
then verifies the new commit's parent and every remote file's SHA256.

No E source is modified. Fail-closed on any HEAD drift or hash mismatch.
"""
import base64
import hashlib
import json
import os
import sys
import urllib.error
import urllib.request
from datetime import datetime

WS = "E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127"
OWNER = "kelander091190-netizen"
REPO = "gcos"
BRANCH = "main"
BASELINE = "9f4213a636a880f1033dc6eab9bdb9202ece195e"
COMMIT_MSG = "Add Phase36/37 unified finalization: engineering gate, product acceptance and delivery package"

FILES = [
    "docs/internal-readiness/phase36-37/PHASE36_ENGINEERING_GATE_REPORT.md",
    "docs/internal-readiness/phase36-37/PHASE37_PRODUCT_ACCEPTANCE_MATRIX.md",
    "docs/internal-readiness/phase36-37/PHASE37_PRODUCT_ACCEPTANCE_REPORT.md",
    "docs/internal-readiness/phase36-37/GCOS_FINAL_MASTER_GAP_REGISTER.md",
    "docs/internal-readiness/phase36-37/F_QA_AUDIT/08_INDEPENDENT_FINAL_AUDIT.md",
    "docs/internal-readiness/phase36-37/F_QA_AUDIT/02_TEST_EXECUTION_LOG.md",
    "docs/internal-readiness/phase36-37/FINAL_DELIVERY/01_GAP_CLOSURE_AND_BLOCKERS.md",
    "docs/internal-readiness/phase36-37/FINAL_DELIVERY/02_FINAL_DELIVERY_SUMMARY.md",
    "docs/internal-readiness/phase36-37/FINAL_DELIVERY/MANIFEST.sha256",
]


def sha256_bytes(b):
    return hashlib.sha256(b).hexdigest()


class MCP:
    def __init__(self):
        d = json.loads(os.environ["CODEBUDDY_MCP_CONFIG"])
        g = d["mcpServers"]["github"]
        self.url = g["url"]
        self.hdrs = dict(g["headers"])
        self.sid = None
        self.rid = 0

    def call(self, method, params):
        self.rid += 1
        hdrs = dict(self.hdrs)
        hdrs["Content-Type"] = "application/json"
        hdrs["Accept"] = "application/json, text/event-stream"
        if self.sid:
            hdrs["mcp-session-id"] = self.sid
        body = {"jsonrpc": "2.0", "id": self.rid, "method": method, "params": params}
        req = urllib.request.Request(self.url, data=json.dumps(body).encode(), headers=hdrs, method="POST")
        try:
            r = urllib.request.urlopen(req, timeout=180)
        except urllib.error.HTTPError as e:
            raise RuntimeError(f"HTTP {e.code}: {e.read().decode()[:800]}")
        raw = r.read().decode()
        new_sid = r.headers.get("mcp-session-id")
        if new_sid:
            self.sid = new_sid
        obj = None
        for line in raw.splitlines():
            if line.startswith("data: "):
                obj = json.loads(line[6:])
        if obj is None:
            try:
                obj = json.loads(raw)
            except Exception:
                raise RuntimeError(f"non-JSON MCP response: {raw[:500]}")
        if "error" in obj:
            raise RuntimeError(f"MCP error: {json.dumps(obj['error'])[:800]}")
        return obj["result"]

    def tool(self, name, arguments):
        res = self.call("tools/call", {"name": name, "arguments": arguments})
        # unwrap text content
        texts = []
        for c in res.get("content", []):
            if c.get("type") == "text":
                texts.append(c["text"])
        return "\n".join(texts) if texts else res

    def init(self):
        self.call("initialize", {
            "protocolVersion": "2024-11-05",
            "capabilities": {},
            "clientInfo": {"name": "security-lead-final-delivery", "version": "1.0"},
        })


def main():
    log = []
    def P(msg):
        print(msg, flush=True)
        log.append(msg)

    m = MCP()
    m.init()
    P("MCP session initialized")

    # 1) Precondition gate: remote main HEAD must equal baseline
    head_txt = m.tool("get_commit", {"owner": OWNER, "repo": REPO, "sha": "main", "detail": "none"})
    cur_head = json.loads(head_txt)["sha"]
    P(f"remote main HEAD (pre) = {cur_head}")
    if cur_head != BASELINE:
        P(f"ABORT: HEAD drifted from baseline {BASELINE}; no push performed")
        return 2

    # 2) Read all 9 files byte-exact and verify local SHA256
    payloads = []
    local_hashes = {}
    for rel in FILES:
        full = os.path.join(WS, rel.replace("/", os.sep))
        with open(full, "r", encoding="utf-8", newline="") as f:
            content = f.read()
        b = content.encode("utf-8")
        h = sha256_bytes(b)
        local_hashes[rel] = h
        payloads.append({"path": rel, "content": content})
        P(f"local  {h}  {len(b)}B  {rel}")
    # MANIFEST self-hash recorded
    P(f"MANIFEST.sha256 self SHA256 = {local_hashes[FILES[-1]]}")

    # 3) Push all 9 in ONE commit
    P(f"pushing {len(payloads)} files, one commit ...")
    push_res = m.tool("push_files", {
        "owner": OWNER, "repo": REPO, "branch": BRANCH,
        "files": payloads, "message": COMMIT_MSG,
    })
    P("push_files result: " + push_res[:600])

    # 4) Post gate: new HEAD and parent
    new_head_txt = m.tool("get_commit", {"owner": OWNER, "repo": REPO, "sha": "main", "detail": "stats"})
    nh = json.loads(new_head_txt)
    new_sha = nh["sha"]
    parents = [p["sha"] for p in nh.get("parents", [])]
    P(f"remote main HEAD (post) = {new_sha}")
    P(f"parents = {parents}")

    # 5) Verify each remote file SHA256
    ok = True
    results = []
    for rel in FILES:
        try:
            raw = m.tool("get_file_contents", {"owner": OWNER, "repo": REPO, "path": rel, "sha": new_sha})
            # tool may return raw content string or JSON with content field
            cand = raw
            try:
                j = json.loads(raw)
                if isinstance(j, dict) and "content" in j:
                    cand = j["content"]
                    if j.get("encoding") == "base64":
                        cand = base64.b64decode(cand).decode("utf-8")
            except Exception:
                pass
            rb = cand.encode("utf-8")
            rh = sha256_bytes(rb)
            match = (rh == local_hashes[rel])
            results.append((rel, local_hashes[rel], rh, len(rb), match))
            P(f"remote {'OK ' if match else 'BAD'} {rh} {len(rb)}B {rel}")
            if not match:
                ok = False
        except Exception as e:
            P(f"remote ERROR {rel}: {e}")
            ok = False

    parent_ok = BASELINE in parents
    P(f"parent_ok={parent_ok} files_ok={ok} new_sha={new_sha}")

    out = os.path.join(WS, "docs", "internal-readiness", "phase36-37", "FINAL_DELIVERY", "_github_push_result.json")
    with open(out, "w", encoding="utf-8") as f:
        json.dump({
            "committedAt": datetime.now().astimezone().isoformat(),
            "baselineHead": BASELINE,
            "preHead": cur_head,
            "newSha": new_sha,
            "newShortSha": new_sha[:7],
            "parents": parents,
            "parentOk": parent_ok,
            "filesOk": ok,
            "localHashes": local_hashes,
            "remoteResults": [
                {"path": r[0], "local": r[1], "remote": r[2], "bytes": r[3], "match": r[4]}
                for r in results
            ],
            "pushResult": push_res[:2000],
            "log": log,
        }, f, ensure_ascii=False, indent=2)
    P(f"result json written: {out}")
    return 0 if (parent_ok and ok and new_sha != cur_head) else 3


if __name__ == "__main__":
    raise SystemExit(main())
