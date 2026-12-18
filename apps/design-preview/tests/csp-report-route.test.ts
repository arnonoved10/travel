import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "../app/api/csp-report/route";
import { buildContentSecurityPolicy } from "../next.config";

function req(body: string, ip = "203.0.113.7") {
  return new Request("http://localhost/api/csp-report", { method: "POST", body, headers: { "x-forwarded-for": ip } });
}

describe("איסוף דיווחי CSP", () => {
  afterEach(() => vi.restoreAllMocks());

  it("מקבל דיווח בפורמט הישן ובפורמט החדש ורושם תקציר", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const legacy = await POST(req(JSON.stringify({ "csp-report": { "violated-directive": "img-src", "blocked-uri": "https://x.test/a.png", "document-uri": "https://app.test/" } })));
    expect(legacy.status).toBe(204);
    const modern = await POST(req(JSON.stringify([{ type: "csp-violation", body: { effectiveDirective: "script-src", blockedURL: "https://y.test/s.js", documentURL: "https://app.test/map" } }])));
    expect(modern.status).toBe(204);
    expect(warn).toHaveBeenCalledTimes(2);
    expect(String(warn.mock.calls[1]?.[1])).toContain("script-src");
  });

  it("מתעלם מגוף לא תקין או גדול מדי בלי לקרוס", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect((await POST(req("not json", "203.0.113.8"))).status).toBe(204);
    expect((await POST(req("x".repeat(20_000), "203.0.113.8"))).status).toBe(204);
    expect(warn).not.toHaveBeenCalled();
  });

  it("מגביל קצב לכל כתובת", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    let last = 0;
    for (let i = 0; i < 61; i++) last = (await POST(req("{}", "203.0.113.9"))).status;
    expect(last).toBe(429);
  });

  it("המדיניות מפנה את הדיווחים לנקודה הזו", () => {
    const csp = buildContentSecurityPolicy({ supabaseUrl: undefined, isDev: false });
    expect(csp).toContain("report-uri /api/csp-report");
    expect(csp).toContain("report-to csp-endpoint");
  });
});
