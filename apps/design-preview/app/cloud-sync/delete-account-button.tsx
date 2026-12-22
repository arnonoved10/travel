"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { COLOR } from "../shared";
import { Field, inputStyle } from "../ui-kit";
import { cloudUserId, deleteMyAccount, getCloudBrowserClient, isCloudConfigured } from "./supabase-client";
import { SYNC_META_KEY, SYNC_STATE_KEY } from "./keys";

/**
 * "מחיקת החשבון" — מופיע רק כשיש חיבור לענן ומשתמש מחובר.
 * לפי החלטת הבעלים, הנתונים במכשיר נשמרים תמיד אלא אם המשתמש מוחק אותם
 * במפורש — לכן מחיקת החשבון מוחקת את החשבון, הגיבוי בענן וקישורי השיתוף,
 * ולא את הנתונים במכשיר (בשביל זה יש את "מחיקת כל הנתונים שלי").
 *
 * אבטחה: נדרשת הקלדת הסיסמה מחדש. הכניסה הטרייה נבדקת גם בשרת
 * (dp_delete_my_account דורשת כניסה בסיסמה ב-10 הדקות האחרונות), כך
 * שמי שמחזיק רק עוגייה גנובה לא יכול למחוק את החשבון.
 */
export function DeleteAccountButton() {
  const router = useRouter();
  const [email, setEmail] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isCloudConfigured()) return;
    let cancelled = false;
    void (async () => {
      const sb = await getCloudBrowserClient();
      const id = sb ? await cloudUserId(sb).catch(() => null) : null;
      if (!sb || !id) return;
      const { data } = await sb.auth.getSession();
      if (!cancelled) setEmail(data.session?.user.email ?? null);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!email) return null;

  async function handleDelete(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (!confirm("למחוק את החשבון לצמיתות?\n\nיימחקו: החשבון, הגיבוי בענן וקישורי השיתוף. אי אפשר לבטל.\nהנתונים במכשיר הזה יישארו.")) return;
    setBusy(true);
    try {
      const sb = (await getCloudBrowserClient()) as SupabaseClient | null;
      if (!sb || !email) throw new Error("no cloud client");
      const { error: authError } = await sb.auth.signInWithPassword({ email, password });
      if (authError) {
        setError(authError.message === "Invalid login credentials" ? "הסיסמה שגויה." : "האימות נכשל. נסו שוב.");
        setBusy(false);
        return;
      }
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
      setError("מחיקת החשבון נכשלה (אולי אין חיבור לאינטרנט). לא נמחק דבר — נסו שוב.");
      setBusy(false);
    }
  }

  const buttonStyle = { padding: "11px", borderRadius: "12px", background: "transparent", border: `1px solid ${COLOR.danger}45`, color: COLOR.danger, fontSize: "13px", fontWeight: 700, cursor: busy ? "default" : "pointer" } as const;

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} style={buttonStyle}>
        מחיקת החשבון
      </button>
    );
  }

  return (
    <form onSubmit={handleDelete} style={{ display: "flex", flexDirection: "column", gap: "8px", padding: "12px", borderRadius: "12px", border: `1px solid ${COLOR.danger}45` }}>
      <div style={{ fontSize: "12px", color: COLOR.textSecondary, lineHeight: 1.6 }}>
        לאישור מחיקת החשבון {email} יש להקליד את הסיסמה. יימחקו החשבון, הגיבוי בענן וקישורי השיתוף; הנתונים במכשיר הזה יישארו.
      </div>
      <Field label="סיסמה">
        <input type="password" required autoComplete="current-password" dir="ltr" value={password} onChange={(e) => setPassword(e.target.value)} style={inputStyle()} />
      </Field>
      {error ? (
        <p role="alert" style={{ fontSize: "12px", color: COLOR.danger, margin: 0 }}>
          {error}
        </p>
      ) : null}
      <div style={{ display: "flex", gap: "8px" }}>
        <button type="submit" disabled={busy || !password} style={{ ...buttonStyle, flex: 1, background: "rgba(239,111,97,0.14)" }}>
          {busy ? "מוחק את החשבון..." : "מחיקה לצמיתות"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setOpen(false);
            setPassword("");
            setError(null);
          }}
          style={{ ...buttonStyle, flex: 1, border: `1px solid ${COLOR.cardBorder}`, color: COLOR.textSecondary }}
        >
          ביטול
        </button>
      </div>
    </form>
  );
}
