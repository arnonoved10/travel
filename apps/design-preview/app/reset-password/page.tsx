"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client-eager";
import { readSupabasePublishableKey, readSupabaseUrl } from "@/lib/supabase/env";
import { COLOR, FONT, SPACE, RADIUS, Card, PrimaryButton, ScreenShell } from "../design-system";
import { PasswordField, friendlyAuthError } from "../auth-fields";

type Phase = "checking" | "ready" | "invalid" | "done";

/** הודעת שגיאה שהגיעה בכתובת מהקישור במייל (קישור שפג/נוצל), אם יש. */
function linkErrorFromUrl(): string | null {
  const params = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const code = params.get("error_code") ?? hash.get("error_code");
  const err = params.get("error") ?? hash.get("error");
  if (!code && !err) return null;
  if (code === "otp_expired") return "הקישור פג תוקף או שכבר נעשה בו שימוש.";
  return "הקישור אינו תקין.";
}

/** האם הדף נפתח מקישור השחזור (קוד PKCE בכתובת, או אסימון שחזור ב-#). נקרא לפני יצירת הלקוח, שמוחק את הקוד מהכתובת. */
function hasRecoveryCodeInUrl(): boolean {
  const params = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  return params.has("code") || params.get("type") === "recovery" || hash.get("type") === "recovery";
}

/**
 * בחירת סיסמה חדשה — נפתח מהקישור שנשלח ב"שכחתי סיסמה". לקוח Supabase
 * מחליף את הקוד שבכתובת ל-session בעצמו (detectSessionInUrl); getSession
 * ממתין לסיום ההחלפה. בלי session — הקישור לא תקין/פג, ומציעים לשלוח חדש.
 */
export default function ResetPasswordScreen() {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("checking");
  const [invalidReason, setInvalidReason] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      // קישור שפג/נוצל — Supabase כבר אמר לנו בכתובת; אין מה לבדוק מולו.
      // בלי חיבור לענן מוגדר אין session אפשרי בכלל.
      const urlError = linkErrorFromUrl();
      // הטופס נפתח רק מקישור השחזור שבמייל (קוד בכתובת) — לא לכל מי שמחובר.
      // אחרת מי שיושב מול מחשב מחובר (או גנב עוגייה) היה קובע סיסמה משלו
      // בלי לדעת את הסיסמה הנוכחית ומשתלט על החשבון.
      const fromRecoveryLink = hasRecoveryCodeInUrl();
      if (urlError || !fromRecoveryLink || !readSupabaseUrl() || !readSupabasePublishableKey()) {
        setInvalidReason(urlError);
        setPhase("invalid");
        return;
      }
      try {
        const { data } = await createSupabaseBrowserClient().auth.getSession();
        if (cancelled) return;
        if (data.session) {
          setPhase("ready");
          return;
        }
      } catch (err) {
        console.error("reset-password: getSession failed:", err);
      }
      if (!cancelled) setPhase("invalid");
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    if (password !== confirmPassword) {
      setErrorMessage("הסיסמאות אינן זהות.");
      return;
    }
    setIsSubmitting(true);
    try {
      const { error } = await createSupabaseBrowserClient().auth.updateUser({ password });
      if (error) {
        if (error.message.includes("Password should be at least")) setErrorMessage("הסיסמה קצרה מדי — נדרשים לפחות 6 תווים.");
        else if (/different from the old password/i.test(error.message)) setErrorMessage("הסיסמה החדשה חייבת להיות שונה מהקודמת.");
        else setErrorMessage(error.message);
        return;
      }
      // ניתוק כל שאר המכשירים — אם מישהו אחר החזיק בחשבון, הוא בחוץ.
      await createSupabaseBrowserClient().auth.signOut({ scope: "others" }).catch(() => undefined);
      setPhase("done");
      setPassword("");
      setConfirmPassword("");
    } catch (error) {
      setErrorMessage(friendlyAuthError(error));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <ScreenShell noBottomPad>
      <div style={{ minHeight: "80vh", display: "flex", flexDirection: "column", justifyContent: "center", borderRadius: RADIUS.card }}>
        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: SPACE.lg }}>
          <div style={{ textAlign: "center", display: "flex", flexDirection: "column", gap: SPACE.xs }}>
            <h1 style={{ ...FONT.h1, margin: 0 }}>בחירת סיסמה חדשה</h1>
          </div>

          <Card style={{ display: "flex", flexDirection: "column", gap: SPACE.md }}>
            {phase === "checking" ? (
              <p role="status" style={{ ...FONT.body, color: COLOR.textSecondary, margin: 0 }}>
                בודק את הקישור...
              </p>
            ) : phase === "invalid" ? (
              <>
                <p role="alert" style={{ ...FONT.body, color: COLOR.danger, margin: 0, lineHeight: 1.6 }}>
                  {invalidReason ?? "הקישור אינו תקין או שפג תוקפו."} יש לבקש קישור חדש ולפתוח אותו באותו מכשיר ובאותו דפדפן שבו ביקשתם אותו.
                </p>
                <Link href="/forgot-password" style={{ ...FONT.body, color: COLOR.primaryLight, fontWeight: 700, textAlign: "center" }}>
                  שליחת קישור חדש
                </Link>
              </>
            ) : phase === "done" ? (
              <>
                <p role="status" style={{ ...FONT.body, color: COLOR.success, margin: 0 }}>
                  הסיסמה עודכנה בהצלחה.
                </p>
                <PrimaryButton
                  type="button"
                  onClick={() => {
                    router.push("/");
                    router.refresh();
                  }}
                >
                  המשך לאפליקציה
                </PrimaryButton>
              </>
            ) : (
              <>
                <PasswordField label="סיסמה חדשה (6 תווים לפחות)" value={password} onChange={setPassword} autoComplete="new-password" minLength={6} />
                <PasswordField label="אימות סיסמה חדשה" value={confirmPassword} onChange={setConfirmPassword} autoComplete="new-password" minLength={6} />
                {errorMessage ? (
                  <p role="alert" style={{ ...FONT.small, color: COLOR.danger, margin: 0 }}>
                    {errorMessage}
                  </p>
                ) : null}
                <PrimaryButton type="submit" disabled={isSubmitting}>
                  {isSubmitting ? "שומר..." : "שמירת הסיסמה"}
                </PrimaryButton>
              </>
            )}
          </Card>

          <p style={{ ...FONT.body, color: COLOR.textSecondary, textAlign: "center", margin: 0 }}>
            <Link href="/login" style={{ color: COLOR.primaryLight, fontWeight: 700 }}>
              חזרה להתחברות
            </Link>
          </p>
        </form>
      </div>
    </ScreenShell>
  );
}
