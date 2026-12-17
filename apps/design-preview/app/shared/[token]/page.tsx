import type { Metadata } from "next";
import { createClient } from "@supabase/supabase-js";
import { readSupabasePublishableKey, readSupabaseUrl } from "@/lib/supabase/env";
import { isValidShareToken, parseSharedTripSnapshot, type SharedTripSnapshot } from "../../cloud-sync/share";
import { SharedTripView, SharedTripUnavailable } from "./shared-trip-view";

// טיול פרטי ששותף בקישור — לא לאינדקס במנועי חיפוש, לא לשלוח referrer.
export const metadata: Metadata = {
  title: "טיול משותף — Trip Master",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

type Outcome = { kind: "ok"; snapshot: SharedTripSnapshot } | { kind: "not-found" } | { kind: "not-configured" } | { kind: "error" };

/**
 * קריאה ציבורית (role anon) — רק דרך get_shared_trip (security definer),
 * שמחזירה את התמונה רק לטוקן מדויק שלא בוטל. אין גישה ישירה לטבלה.
 */
async function fetchSharedTrip(token: string): Promise<Outcome> {
  if (!isValidShareToken(token)) return { kind: "not-found" };
  const url = readSupabaseUrl();
  const key = readSupabasePublishableKey();
  if (!url || !key) return { kind: "not-configured" };
  try {
    const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
    const { data, error } = await sb.rpc("get_shared_trip", { p_token: token });
    if (error) {
      console.error("[shared] get_shared_trip failed:", error.message);
      return { kind: "error" };
    }
    const snapshot = parseSharedTripSnapshot(data);
    return snapshot ? { kind: "ok", snapshot } : { kind: "not-found" };
  } catch (err) {
    console.error("[shared] fetch failed:", err);
    return { kind: "error" };
  }
}

export default async function SharedTripPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const outcome = await fetchSharedTrip(token);
  if (outcome.kind === "ok") return <SharedTripView snapshot={outcome.snapshot} />;
  return <SharedTripUnavailable reason={outcome.kind} />;
}
