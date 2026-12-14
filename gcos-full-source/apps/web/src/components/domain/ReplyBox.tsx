"use client";

import { useState } from "react";
import { Send, AlertCircle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/primitives";
import { apiPost, DEMO_MODE } from "@/lib/api-client";
import { API_PATHS, fillPath } from "@/lib/api-endpoints";
import { describeError } from "@/lib/errors";

/**
 * 工单回复框。契约：POST /merchant/ops/tickets/:id/reply 与 /buyer/ops/tickets/:id/reply。
 * 未配置后端时如实返回连接失败，不插入本地假回复。
 */
export function ReplyBox({
  scope,
  ticketId,
}: {
  scope: "merchant" | "platform" | "buyer";
  ticketId: string;
}) {
  const [text, setText] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "error">("idle");
  const [err, setErr] = useState<{ code: string; message: string; requestId: string } | null>(null);

  const path =
    scope === "merchant"
      ? fillPath(API_PATHS.ops.merchant_ops_tickets_id_reply_post, { id: ticketId })
      : scope === "buyer"
        ? fillPath(API_PATHS.ops.buyer_ops_tickets_id_reply_post, { id: ticketId })
        : null;

  async function send() {
    if (!text.trim()) return;
    if (!path) {
      setErr({
        code: "NOT_SUPPORTED",
        message: "平台侧工单回复接口未在契约中定义，无法发送。",
        requestId: "client",
      });
      setState("error");
      return;
    }
    setState("sending");
    setErr(null);
    const res = await apiPost(path, { body: text.trim() });
    if (res.ok) {
      setText("");
      setState("idle");
      return;
    }
    setErr({
      code: res.error.code,
      message: describeError(res.error.code, res.error.message).message,
      requestId: res.error.request_id,
    });
    setState("error");
  }

  return (
    <div>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={4}
        maxLength={2000}
        placeholder="输入回复内容…"
        className="w-full resize-none rounded-lg border border-surface-line p-3 text-[13px] outline-none transition focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
      />
      <div className="mt-2 flex items-center justify-between">
        <span className="text-[10.5px] text-slate-400">{text.length} / 2000</span>
        <Button size="sm" onClick={send} disabled={!text.trim() || state === "sending"}>
          {state === "sending" ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> 发送中
            </>
          ) : (
            <>
              <Send className="h-3.5 w-3.5" /> 发送回复
            </>
          )}
        </Button>
      </div>
      {state === "error" && err && (
        <div className="mt-2 rounded-lg border border-red-200 bg-red-50 p-2.5">
          <div className="flex items-start gap-1.5 text-[11px] text-red-800">
            <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" />
            <div>
              <div>{err.message}</div>
              <div className="mt-0.5 font-mono text-[10px] text-red-500">
                {err.code} · {err.requestId}
              </div>
            </div>
          </div>
        </div>
      )}
      {DEMO_MODE && (
        <p className="mt-2 text-[10.5px] leading-5 text-slate-400">
          演示构型：未配置后端时发送会返回真实连接失败，不会在本地伪造回复记录。
        </p>
      )}
    </div>
  );
}
