import { isRateLimited } from "../../../lib/rate-limit";

/**
 * איסוף דיווחי הפרה של Content-Security-Policy-Report-Only (ר'
 * docs/review-2026-12/csp-plan.md). פתוח בלי התחברות — דיווחים מגיעים גם
 * ממסכי ההתחברות. לא שומר דבר: רק רושם תקציר ללוג של השרת (Vercel), כדי
 * לדעת מה ייחסם לפני המעבר לאכיפה. מוגבל בגודל ובקצב לכל כתובת.
 */
const MAX_BODY_BYTES = 16 * 1024;

type Summary = { directive?: string; blocked?: string; page?: string };

function summarize(entry: unknown): Summary | null {
  if (!entry || typeof entry !== "object") return null;
  const record = entry as Record<string, unknown>;
  // report-uri הישן: { "csp-report": {...} }; Reporting API: [{ type, body: {...} }]
  const body = (record["csp-report"] ?? record.body ?? record) as Record<string, unknown>;
  const pick = (...keys: string[]) => {
    for (const key of keys) {
      const value = body[key];
      if (typeof value === "string") return value.slice(0, 300);
    }
    return undefined;
  };
  return {
    directive: pick("effectiveDirective", "effective-directive", "violated-directive"),
    blocked: pick("blockedURL", "blocked-uri"),
    page: pick("documentURL", "document-uri"),
  };
}

export async function POST(request: Request) {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (isRateLimited(`csp-report:${ip}`, 60, 60_000)) return new Response(null, { status: 429 });

  const text = await request.text().catch(() => "");
  if (!text || text.length > MAX_BODY_BYTES) return new Response(null, { status: 204 });
  try {
    const parsed: unknown = JSON.parse(text);
    const entries = Array.isArray(parsed) ? parsed : [parsed];
    for (const entry of entries.slice(0, 20)) {
      const summary = summarize(entry);
      if (summary) console.warn("[csp-report]", JSON.stringify(summary));
    }
  } catch {
    // גוף לא תקין — מתעלמים בשקט.
  }
  return new Response(null, { status: 204 });
}
