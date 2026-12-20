"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase/client-eager";
import { COLOR, FONT, SPACE, RADIUS, Card, Field, PrimaryButton, ScreenShell } from "../design-system";
import { authInputStyle } from "../auth-fields";
import { LegalLinks } from "../legal-links";

/**
 * שכחתי סיסמה: שולח מייל עם קישור לבחירת סיסמה חדשה (/reset-password).
 * ההודעה אחרי שליחה זהה תמיד — גם כשהכתובת לא רשומה — כדי שאי אפשר יהיה
 * לגלות דרך המסך הזה אילו כתובות רשומות במערכת.
 */
export default function ForgotPasswordScreen() {
  const [email, setEmail] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setIsSubmitting(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        // הכתובת חייבת להופיע ברשימת Redirect URLs בהגדרות Supabase.
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (error) {
        // הגבלת קצב של Supabase (בקשות חוזרות מהר מדי) — הודעה בעברית.
        if (error.status === 429 || /rate limit|security purposes/i.test(error.message)) {
          setErrorMessage("נשלחו יותר מדי בקשות. נסו שוב בעוד דקה.");
        } else {
          setErrorMessage(error.message);
        }
        return;
      }
      setSent(true);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "שגיאה לא צפויה בשליחת המייל");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <ScreenShell noBottomPad>
      <div style={{ minHeight: "80vh", display: "flex", flexDirection: "column", justifyContent: "center", borderRadius: RADIUS.card }}>
        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: SPACE.lg }}>
          <div style={{ textAlign: "center", display: "flex", flexDirection: "column", gap: SPACE.xs }}>
            <h1 style={{ ...FONT.h1, margin: 0 }}>שכחתי סיסמה</h1>
            <p style={{ ...FONT.body, color: COLOR.textSecondary, margin: 0 }}>נשלח אליכם מייל עם קישור לבחירת סיסמה חדשה</p>
          </div>

          <Card style={{ display: "flex", flexDirection: "column", gap: SPACE.md }}>
            {sent ? (
              <p role="status" style={{ ...FONT.body, color: COLOR.success, margin: 0, lineHeight: 1.6 }}>
                אם הכתובת {email.trim()} רשומה אצלנו, נשלח אליה מייל עם קישור לבחירת סיסמה חדשה. כדאי לבדוק גם בתיקיית הספאם. יש לפתוח את הקישור באותו מכשיר ובאותו דפדפן.
              </p>
            ) : (
              <>
                <Field label="אימייל">
                  <input type="email" required autoComplete="email" dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} style={authInputStyle} />
                </Field>
                {errorMessage ? (
                  <p role="alert" style={{ ...FONT.small, color: COLOR.danger, margin: 0 }}>
                    {errorMessage}
                  </p>
                ) : null}
                <PrimaryButton type="submit" disabled={isSubmitting}>
                  {isSubmitting ? "שולח..." : "שליחת קישור"}
                </PrimaryButton>
              </>
            )}
          </Card>

          <p style={{ ...FONT.body, color: COLOR.textSecondary, textAlign: "center", margin: 0 }}>
            נזכרתם?{" "}
            <Link href="/login" style={{ color: COLOR.primaryLight, fontWeight: 700 }}>
              חזרה להתחברות
            </Link>
          </p>
          <LegalLinks />
        </form>
      </div>
    </ScreenShell>
  );
}
