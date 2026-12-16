import { describe, expect, it } from "vitest";
import { asRecord, formatDateTime, formatDay, formatMinorMoney, itemsOf, percent, sourceLabel, statusTone } from "@/lib/media-format";
import { idempotencyKey, queryString } from "@/lib/media-api";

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
});
