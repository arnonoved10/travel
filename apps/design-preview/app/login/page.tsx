"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase/client-eager";
import { COLOR, FONT, SPACE, RADIUS, Card, Field, PrimaryButton, ScreenShell } from "../design-system";
import { PasswordField, authInputStyle, friendlyAuthError } from "../auth-fields";
import { safeInternalPath } from "../safe-redirect";
import { LegalLinks } from "../legal-links";
import { applyRememberChoice } from "@/lib/remember-me";

function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  // "זכור אותי": מסומן — נשארים מחוברים; לא מסומן — התחברות מחדש אחרי סגירת הדפדפן.
  const [remember, setRemember] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      // הבחירה נשמרת לפני הכניסה — כך עוגיות ההתחברות נכתבות מראש לפי "זכור אותי".
      applyRememberChoice(remember);
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase.auth.signInWithPassword({ email, password });

      if (error) {
        // Supabase מחזיר אנגלית; שתי השגיאות השכיחות מתורגמות כדי שהמסך
        // יישאר עברי לגמרי. השאר עובר כמו שהוא ולא נבלע.
        if (error.message === "Invalid login credentials") {
          setErrorMessage("אימייל או סיסמה שגויים.");
        } else if (error.message === "Email not confirmed") {
          setErrorMessage("החשבון עדיין לא אומת. בדקו את תיבת הדואר ולחצו על קישור האימות.");
        } else {
          setErrorMessage(error.message);
        }
        return;
      }

      // next נשמר ע"י ה-proxy כשהוא חסם ניסיון כניסה למסך מוגן. נקרא
      // מ-window ולא ב-useSearchParams במכוון: ה-hook הזה מכריח את כל
      // הטופס לרינדור בצד-לקוח, והמסך היה מגיע ריק מהשרת עד שה-JS נטען.
      // רק נתיב פנימי — ר' safeInternalPath (חוסם גם "/%09/evil.com").
      router.push(safeInternalPath(new URLSearchParams(window.location.search).get("next")));
      router.refresh();
    } catch (error) {
      setErrorMessage(friendlyAuthError(error));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: SPACE.lg }}>
      <div style={{ textAlign: "center", display: "flex", flexDirection: "column", gap: SPACE.xs }}>
        <h1 style={{ ...FONT.h1, margin: 0 }}>ברוכים השבים</h1>
        <p style={{ ...FONT.body, color: COLOR.textSecondary, margin: 0 }}>התחברו כדי להמשיך לניהול הטיולים</p>
      </div>

      <Card style={{ display: "flex", flexDirection: "column", gap: SPACE.md }}>
        <Field label="אימייל">
          <input
            type="email"
            required
            autoComplete="email"
            dir="ltr"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            style={authInputStyle}
          />
        </Field>

        <PasswordField label="סיסמה" value={password} onChange={setPassword} autoComplete="current-password" />

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm, flexWrap: "wrap" }}>
          <label style={{ display: "flex", alignItems: "center", gap: "8px", ...FONT.small, color: COLOR.textSecondary, cursor: "pointer" }}>
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} style={{ width: "18px", height: "18px", flexShrink: 0, accentColor: COLOR.primary }} />
            זכור אותי במכשיר הזה
          </label>
          <Link href="/forgot-password" style={{ ...FONT.small, color: COLOR.primaryLight, fontWeight: 700 }}>
            שכחתי סיסמה
          </Link>
        </div>

        {errorMessage ? (
          <p role="alert" style={{ ...FONT.small, color: COLOR.danger, margin: 0 }}>
            {errorMessage}
          </p>
        ) : null}

        <PrimaryButton type="submit" disabled={isSubmitting}>
          {isSubmitting ? "מתחבר..." : "התחברות"}
        </PrimaryButton>
      </Card>

      <p style={{ ...FONT.body, color: COLOR.textSecondary, textAlign: "center", margin: 0 }}>
        אין לכם חשבון?{" "}
        <Link href="/register" style={{ color: COLOR.primaryLight, fontWeight: 700 }}>
          הרשמה
        </Link>
      </p>
      <LegalLinks />
    </form>
  );
}

export default function LoginScreen() {
  return (
    <ScreenShell noBottomPad>
      <div style={{ minHeight: "80vh", display: "flex", flexDirection: "column", justifyContent: "center", borderRadius: RADIUS.card }}>
        <LoginForm />
      </div>
    </ScreenShell>
  );
}
