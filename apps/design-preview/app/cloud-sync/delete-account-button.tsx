"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { COLOR } from "../shared";
import { cloudUserId, deleteMyAccount, getCloudBrowserClient, isCloudConfigured } from "./supabase-client";
import { SYNC_META_KEY, SYNC_STATE_KEY } from "./keys";

export const DELETE_ACCOUNT_CONFIRM_WORD = "מחיקה";

/**
 * "מחיקת החשבון" — מופיע רק כשיש חיבור לענן ומשתמש מחובר.
 * לפי החלטת הבעלים, הנתונים במכשיר נשמרים תמיד אלא אם המשתמש מוחק אותם
 * במפורש — לכן מחיקת החשבון מוחקת את החשבון, הגיבוי בענן וקישורי השיתוף,
 * ולא את הנתונים במכשיר (בשביל זה יש את "מחיקת כל הנתונים שלי").
 */
export function DeleteAccountButton() {
  const router = useRouter();
  const [signedIn, setSignedIn] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isCloudConfigured()) return;
    let cancelled = false;
    void (async () => {
      const sb = await getCloudBrowserClient();
      const id = sb ? await cloudUserId(sb).catch(() => null) : null;
      if (!cancelled) setSignedIn(Boolean(id));
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!signedIn) return null;

  async function handleDelete() {
    if (!confirm("למחוק את החשבון לצמיתות?\n\nיימחקו: החשבון, הגיבוי בענן וקישורי השיתוף. אי אפשר לבטל.\nהנתונים במכשיר הזה יישארו (אפשר למחוק אותם בנפרד ב\"מחיקת כל הנתונים שלי\").")) return;
    const typed = prompt(`לאישור סופי, הקלידו את המילה: ${DELETE_ACCOUNT_CONFIRM_WORD}`);
    if (typed?.trim() !== DELETE_ACCOUNT_CONFIRM_WORD) return;
    setBusy(true);
    try {
      const sb = await getCloudBrowserClient();
      if (!sb) throw new Error("no cloud client");
      await deleteMyAccount(sb);
      // המכשיר כבר לא מקושר לשום חשבון — אחרת בכניסה הבאה הוא היה חושב
      // שהוא מסונכרן עם משתמש שלא קיים.
      localStorage.removeItem(SYNC_META_KEY);
      localStorage.removeItem(SYNC_STATE_KEY);
      alert("החשבון נמחק. הנתונים במכשיר הזה נשמרו.");
      router.push("/login");
      router.refresh();
    } catch (err) {
      console.error("deleteMyAccount failed:", err);
      alert("מחיקת החשבון נכשלה (אולי אין חיבור לאינטרנט). לא נמחק דבר — נסו שוב.");
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      onClick={handleDelete}
      disabled={busy}
      style={{ padding: "11px", borderRadius: "12px", background: "transparent", border: `1px solid ${COLOR.danger}45`, color: COLOR.danger, fontSize: "13px", fontWeight: 700, cursor: busy ? "default" : "pointer" }}
    >
      {busy ? "מוחק את החשבון..." : "מחיקת החשבון"}
    </button>
  );
}
