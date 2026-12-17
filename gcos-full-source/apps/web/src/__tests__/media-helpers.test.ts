import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { analyticsQuery, asRecord, ATTEMPT_STATUSES, buildIsoWindow, canReconcile, DISTRIBUTION_STATUSES, formatDateTime, formatDay, formatMinorMoney, itemsOf, percent, recentWindowDates, reconcilePayload, retentionActionsAllowed, sourceLabel, statusLabel, statusTone } from "@/lib/media-format";
import { errorMessage, idempotencyKey, isRateLimitedCode, queryString } from "@/lib/media-api";

describe("Media pure helpers", () => {
  it("formats CNY minor units", () => expect(formatMinorMoney(12345)).toBe("¥123.45"));
  it("formats string minor units", () => expect(formatMinorMoney("100")).toBe("¥1.00"));
  it("renders missing money as dash", () => expect(formatMinorMoney(null)).toBe("—"));
  it("rejects invalid money", () => expect(formatMinorMoney("oops")).toBe("—"));
  it("maps successful states to green", () => expect(statusTone("SUCCEEDED")).toBe("green"));
  it("maps dead letters to red", () => expect(statusTone("DEAD_LETTER")).toBe("red"));
  it("maps retry wait to amber", () => expect(statusTone("RETRY_WAIT")).toBe("amber"));
  it("maps unknown status to slate", () => expect(statusTone(undefined)).toBe("slate"));
  it("distinguishes mock source", () => { expect(sourceLabel("MOCK")).toContain("Mock"); expect(sourceLabel("MOCK_ADAPTER")).toContain("Mock"); });
  it("distinguishes store source", () => expect(sourceLabel("GCOS_STORE")).toBe("GCOS 店铺"));
  it("formats dates", () => expect(formatDateTime("2026-01-02T03:04:05Z")).toContain("2026"));
  it("handles invalid dates", () => expect(formatDateTime("invalid")).toBe("—"));
  it("validates day keys", () => expect(formatDay("2026-01-02")).toBe("2026-01-02"));
  it("rejects invalid day keys", () => expect(formatDay("nope")).toBe("—"));
  it("computes percentages safely", () => expect(percent(1, 4)).toBe("25.00%"));
  it("handles zero denominator", () => expect(percent(1, 0)).toBe("0.00%"));
  it("normalizes records", () => expect(asRecord([])).toEqual({}));
  it("extracts items", () => expect(itemsOf({ items: [1] })).toEqual([1]));
  it("returns empty for wrong shape", () => expect(itemsOf({ rows: [] })).toEqual([]));
  it("builds query string without empty values", () => expect(queryString({ q: "a b", page: 2, status: "" })).toBe("?q=a+b&page=2"));
  it("returns empty query", () => expect(queryString({})).toBe(""));
  it("generates valid idempotency keys", () => expect(idempotencyKey()).toMatch(/^[A-Za-z0-9._:-]{8,128}$/));
  it("keeps UNKNOWN_RESULT neutral and explicitly pending", () => {
    expect(statusTone("UNKNOWN_RESULT")).toBe("amber");
    expect(statusLabel("UNKNOWN_RESULT")).toBe("结果待核对");
  });
  it("never labels UNKNOWN_RESULT as success or failure", () => {
    expect(statusLabel("UNKNOWN_RESULT")).not.toMatch(/成功|失败/);
  });
  it("exposes every audited distribution state", () => {
    expect(DISTRIBUTION_STATUSES).toEqual(expect.arrayContaining(["DRAFT", "PUBLISHING", "UNKNOWN_RESULT"]));
  });
  it("labels publishing and fenced attempts", () => {
    expect(statusLabel("PUBLISHING")).toBe("发布中");
    expect(statusLabel("FENCED")).toBe("已被新代次隔离");
  });
  it("enables reconcile only when server requires it", () => {
    expect(canReconcile({ reconciliation_required: true })).toBe(true);
    expect(canReconcile({ reconciliation_required: false })).toBe(false);
    expect(canReconcile(null)).toBe(false);
  });
  it("blocks retention mutations while pending business decision", () => {
    expect(retentionActionsAllowed({ enabled: false, decision_status: "PENDING_BUSINESS_DECISION" })).toBe(false);
  });
  it("blocks retention mutations when enabled but unapproved", () => {
    expect(retentionActionsAllowed({ enabled: true, decision_status: "PENDING_BUSINESS_DECISION" })).toBe(false);
  });
  it("allows retention mutations only after approval and enablement", () => {
    expect(retentionActionsAllowed({ enabled: true, decision_status: "APPROVED" })).toBe(true);
    expect(retentionActionsAllowed({ enabled: true, decision_status: "BUSINESS_DECISION_RECORDED" })).toBe(true);
    expect(retentionActionsAllowed({ enabled: false, decision_status: "BUSINESS_DECISION_RECORDED" })).toBe(false);
  });
  it("explains idempotency conflicts with request id", () => {
    const message = errorMessage({ ok: false, error: { code: "MEDIA_IDEMPOTENCY_CONFLICT", message: "conflict", request_id: "rid-1", retryable: false } });
    expect(message).toContain("幂等键");
    expect(message).toContain("rid-1");
  });
  it("builds a real analytics time query", () => expect(queryString({ days: 14, from: "2026-12-01", to: "2026-12-14" })).toBe("?days=14&from=2026-12-01&to=2026-12-14"));
  it("renders UNKNOWN_RESULT as pending in the detail page", () => {
    const page = readFileSync(resolve(__dirname, "../app/dashboard/media/distributions/[id]/page.tsx"), "utf8");
    expect(page).toContain("结果待核对");
    expect(page).toContain("不计为成功或失败");
    expect(page).not.toContain("UNKNOWN_RESULT && <ConfirmButton");
  });
  it("renders audited attempt columns", () => {
    const page = readFileSync(resolve(__dirname, "../app/dashboard/media/distributions/[id]/page.tsx"), "utf8");
    for (const field of ["attempt_no", "generation", "idempotency_key", "external_request_id", "external_status", "adapter_name"]) expect(page).toContain(field);
  });
  it("uses the finalized 10-value distribution vocabulary", () => {
    expect([...DISTRIBUTION_STATUSES]).toEqual(["DRAFT", "QUEUED", "PROCESSING", "PUBLISHING", "RETRY_WAIT", "SUCCEEDED", "FAILED", "CANCELLED", "DEAD_LETTER", "UNKNOWN_RESULT"]);
    expect(DISTRIBUTION_STATUSES).not.toContain("PUBLISHED");
  });
  it("uses the 6-value attempt vocabulary without PUBLISHING", () => {
    expect([...ATTEMPT_STATUSES]).toEqual(["PROCESSING", "SUCCEEDED", "FAILED", "TIMEOUT", "UNKNOWN", "FENCED"]);
    expect(ATTEMPT_STATUSES).not.toContain("PUBLISHING");
  });
  it("separates TIMEOUT from UNKNOWN at attempt level", () => {
    expect(statusLabel("TIMEOUT")).toBe("本次调用超时");
    expect(statusLabel("UNKNOWN")).toBe("结果待核对");
    expect(statusLabel("TIMEOUT")).not.toBe(statusLabel("UNKNOWN"));
  });
  it("never uses PUBLISHED as a status value in merchant media pages", () => {
    for (const rel of ["distributions/page.tsx", "distributions/[id]/page.tsx", "analytics/page.tsx", "growth/page.tsx", "attribution/page.tsx", "leads/page.tsx"]) {
      const source = readFileSync(resolve(__dirname, `../app/dashboard/media/${rel}`), "utf8");
      expect(source).not.toMatch(/["'`]PUBLISHED["'`]/);
    }
  });
  it("validates reconcile payloads mirroring the server DTO", () => {
    const ok = reconcilePayload({ resolution: "SUCCEEDED", external_id: " post-1 ", note: " 已人工确认发布成功 " });
    expect(ok).toEqual({ ok: true, body: { resolution: "SUCCEEDED", note: "已人工确认发布成功", external_id: "post-1" } });
    expect(reconcilePayload({ resolution: "FAILED", note: "确认失败" })).toEqual({ ok: true, body: { resolution: "FAILED", note: "确认失败" } });
    expect(reconcilePayload({ resolution: "PUBLISHED", note: "已确认" }).ok).toBe(false);
    expect(reconcilePayload({ resolution: "SUCCEEDED", note: "ab" }).ok).toBe(false);
    expect(reconcilePayload({ resolution: "SUCCEEDED", note: "x".repeat(501) }).ok).toBe(false);
    expect(reconcilePayload({ resolution: "SUCCEEDED", note: "bad\u0000note" }).ok).toBe(false);
    expect(reconcilePayload({ resolution: "SUCCEEDED", external_id: "bad id!", note: "valid note" }).ok).toBe(false);
  });
  it("explains fencing rejection on reconcile", () => {
    const message = errorMessage({ ok: false, error: { code: "MEDIA_FENCING_REJECTED", message: "fenced", request_id: "rid-f", retryable: false } });
    expect(message).toContain("fencing");
    expect(message).toContain("rid-f");
  });
  it("explains state conflicts", () => {
    const message = errorMessage({ ok: false, error: { code: "MEDIA_STATE_CONFLICT", message: "conflict", request_id: "rid-s", retryable: false } });
    expect(message).toContain("当前状态不允许");
  });
  it("recognises every rate-limit code naming variant", () => {
    for (const code of ["MEDIA_RATE_LIMITED", "RATE_LIMITED", "MEDIA_PUBLIC_RATE_LIMITED", "HTTP_429", "rate_limited"]) {
      expect(isRateLimitedCode(code)).toBe(true);
    }
    expect(isRateLimitedCode("MEDIA_STATE_CONFLICT")).toBe(false);
    expect(isRateLimitedCode(null)).toBe(false);
  });
  it("renders rate limited errors without crashing and keeps code + request_id", () => {
    for (const code of ["MEDIA_RATE_LIMITED", "RATE_LIMITED", "HTTP_429"]) {
      const message = errorMessage({ ok: false, error: { code, message: "Too many requests", request_id: "rid-rl", retryable: true } });
      expect(message).toContain(code);
      expect(message).toContain("限流");
      expect(message).toContain("rid-rl");
    }
  });
  it("renders an unknown or missing error code safely", () => {
    const renamed = errorMessage({ ok: false, error: { code: "MEDIA_SOMETHING_NEW", message: "new code", request_id: "rid-x", retryable: false } });
    expect(renamed).toContain("MEDIA_SOMETHING_NEW");
    expect(renamed).toContain("rid-x");
    const broken = errorMessage({ ok: false, error: { message: "no code", request_id: "", retryable: false } } as unknown as Parameters<typeof errorMessage>[0]);
    expect(broken).toContain("UNKNOWN_ERROR");
  });
  it("sends either days or a complete from/to pair for analytics", () => {
    expect(analyticsQuery({ days: 14 })).toBe("?days=14");
    expect(analyticsQuery({ from: "2026-12-01T00:00:00.000Z", to: "2026-12-14T23:59:59.999Z" })).toBe("?from=2026-12-01T00%3A00%3A00.000Z&to=2026-12-14T23%3A59%3A59.999Z");
    expect(() => analyticsQuery({ from: "2026-12-01T00:00:00.000Z" })).toThrow();
    expect(() => analyticsQuery({ to: "2026-12-14T23:59:59.999Z" })).toThrow();
    expect(() => analyticsQuery({ days: 7, from: "2026-12-01T00:00:00.000Z", to: "2026-12-14T23:59:59.999Z" })).toThrow();
  });
  it("builds an inclusive UTC ISO window from date inputs", () => {
    expect(buildIsoWindow("2026-12-01", "2026-12-14")).toEqual({ ok: true, from: "2026-12-01T00:00:00.000Z", to: "2026-12-14T23:59:59.999Z" });
    expect(buildIsoWindow("", "2026-12-14").ok).toBe(false);
    expect(buildIsoWindow("2026-12-14", "2026-12-01").ok).toBe(false);
    expect(buildIsoWindow("nope", "2026-12-01").ok).toBe(false);
  });
  it("derives default growth window dates in UTC", () => {
    expect(recentWindowDates(7, new Date("2026-12-16T10:00:00Z"))).toEqual({ startDate: "2026-12-10", endDate: "2026-12-16" });
  });
  it("wires distribution draft, queue and reconcile to real endpoints", () => {
    const list = readFileSync(resolve(__dirname, "../app/dashboard/media/distributions/page.tsx"), "utf8");
    const detail = readFileSync(resolve(__dirname, "../app/dashboard/media/distributions/[id]/page.tsx"), "utf8");
    expect(list).toContain('"queue"');
    expect(list).toContain("DISTRIBUTION_STATUSES.map");
    expect(list).toContain("idempotent_replay");
    expect(detail).toContain("/reconcile");
    expect(detail).toContain("reconcilePayload");
    expect(detail).toContain("SUCCEEDED");
    expect(detail).toContain("本次调用明确超时");
    expect(detail).toContain("ATTEMPT_STATUSES.map");
    expect(detail).not.toContain("UNKNOWN_RESULT && <ConfirmButton");
  });
  it("wires tracking link expiry and enable/disable PATCH", () => {
    const page = readFileSync(resolve(__dirname, "../app/dashboard/media/attribution/page.tsx"), "utf8");
    expect(page).toContain("expires_at");
    expect(page).toContain("`/tracking-links/${row.id}`");
    expect(page).toContain('"PATCH"');
    expect(page).toContain("is_active: next");
    expect(page).toContain("410 LINK_GONE");
  });
  it("wires lead retention policy as fail-closed read-only panel", () => {
    const page = readFileSync(resolve(__dirname, "../app/dashboard/media/leads/page.tsx"), "utf8");
    const kit = readFileSync(resolve(__dirname, "../components/media/MediaKit.tsx"), "utf8");
    expect(page).toContain("/leads/retention-policy");
    expect(page).toContain("RetentionPolicyPanel");
    expect(page).toContain("duplicate_of_lead_id");
    expect(page).toContain("duplicate_count");
    expect(page).toContain("需业务决策");
    expect(page).not.toContain('/leads/retention-policy", "PATCH"');
    expect(kit).toContain("PENDING_BUSINESS_DECISION");
    expect(kit).toContain("auto_expire_enabled");
    expect(kit).toContain("auto_anonymize_enabled");
  });
  it("wires analytics from/to window, window echo and dedupe fields", () => {
    const page = readFileSync(resolve(__dirname, "../app/dashboard/media/analytics/page.tsx"), "utf8");
    expect(page).toContain("analyticsQuery");
    expect(page).toContain("buildIsoWindow");
    expect(page).toContain("deduplicated_events");
    expect(page).toContain("raw_events");
    expect(page).toContain("dedup_key");
    expect(page).toContain("metadata.event_idempotency_key");
    expect(page).toContain("MOCK_ADAPTER");
  });
  it("wires growth funnel and lead sources with explicit from/to", () => {
    const page = readFileSync(resolve(__dirname, "../app/dashboard/media/growth/page.tsx"), "utf8");
    const kit = readFileSync(resolve(__dirname, "../components/media/MediaKit.tsx"), "utf8");
    expect(page).toContain("/growth/funnel");
    expect(page).toContain("/growth/lead-sources");
    expect(page).toContain("analyticsQuery");
    expect(page).toContain("FunnelPanel");
    expect(page).toContain("LeadSourcesPanel");
    expect(page).not.toContain("rate_from_previous");
    expect(kit).toContain("conversion_rate");
    expect(kit).toContain("mock_events");
    expect(kit).toContain("stages");
  });
  it("uses the authoritative money contract for USD (2 decimals) and JPY (0 decimals)", () => {
    expect(formatMinorMoney(12345, "USD")).toBe("$123.45");
    expect(formatMinorMoney(12345, "JPY")).toBe("¥12,345");
    expect(formatMinorMoney(12345, "KWD")).toMatch(/KWD\s12\.345/);
  });
  it("fails closed on missing/invalid currency and invalid amounts", () => {
    expect(formatMinorMoney(12345, "")).toBe("金额未提供");
    expect(formatMinorMoney(12345, null as unknown as string)).toBe("金额未提供");
    expect(formatMinorMoney(12345, "ZZZ")).toBe("金额未提供");
    expect(formatMinorMoney(1.5, "USD")).toBe("金额未提供");
    expect(formatMinorMoney(-100, "USD")).toBe("金额未提供");
  });
  it("delegates money presentation instead of dividing by a hard-coded 100", () => {
    const source = readFileSync(resolve(__dirname, "../lib/media-format.ts"), "utf8");
    expect(source).toContain("formatMoney");
    expect(source).not.toMatch(/\/\s*100\b/);
    expect(source).not.toContain("Intl.NumberFormat");
  });
});
