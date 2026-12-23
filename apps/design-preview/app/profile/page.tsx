"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useToast } from "../use-toast";
import { ScreenShell, Card, DangerButton, ChevronIcon, COLOR, SPACE } from "../design-system";
import { LegacyBottomNav } from "../route/legacy-shared";
import { signOutCurrentUser } from "../auth-session";
import { ProfileSection } from "../more/sections";
import { ToastBar } from "../toast-bar";
import { useSafeBack } from "../use-safe-back";

const SETTINGS_LINKS = [
  { label: "הגדרות מטבע ותצוגה", href: "/more" },
  { label: "גיבוי ושחזור", href: "/backup" },
  { label: "עזרה ואודות", href: "/help" },
];

/**
 * מסך "פרופיל והגדרות" (28) — זהות (ProfileSection הקיים, ללא שכתוב) +
 * קיצורי-דרך להגדרות המפורטות (עדיין תחת "עוד", ר' דוח-הסיום לפירוט
 * הפישוט המודע הזה).
 */
export default function ProfileScreen() {
  const router = useRouter();
  const { toast, showToast } = useToast();
  const goBack = useSafeBack();
  const [isSigningOut, setIsSigningOut] = useState(false);

  // התנתקות אמיתית מול Supabase. ה-proxy יזהה שאין יותר session ויחסום
  // את המסכים ממילא, אבל מפנים מיד ל-/login כדי לא להשאיר מסך תקוע לרגע.
  async function handleSignOut() {
    setIsSigningOut(true);
    try {
      const errorMessage = await signOutCurrentUser();
      if (errorMessage) {
        showToast('ההתנתקות נכשלה: ' + errorMessage);
        setIsSigningOut(false);
        return;
      }
      router.push("/login");
      router.refresh();
    } catch (error) {
      showToast(error instanceof Error ? error.message : "שגיאה לא צפויה בהתנתקות");
      setIsSigningOut(false);
    }
  }
  return (
    <ScreenShell>
      <ProfileSection onBack={goBack} showToast={showToast} />

      <div style={{ display: "flex", flexDirection: "column", gap: SPACE.sm }}>
        {SETTINGS_LINKS.map((link) => (
          <Card key={link.href} onClick={() => router.push(link.href)} style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <span style={{ fontSize: "13px", fontWeight: 600, color: COLOR.textPrimary }}>{link.label}</span>
            <ChevronIcon />
          </Card>
        ))}
      </div>

      <DangerButton onClick={handleSignOut} disabled={isSigningOut}>
        {isSigningOut ? "מתנתק..." : "התנתק מהחשבון"}
      </DangerButton>

      <ToastBar toast={toast} />
      <LegacyBottomNav active="more" />
    </ScreenShell>
  );
}
