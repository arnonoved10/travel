"use client";

import { useSafeBack } from "../use-safe-back";
import { useToast } from "../use-toast";
import { ScreenShell } from "../design-system";
import { SettingsSection } from "../more/sections";
import { ToastBar } from "../toast-bar";

/** מסך הגדרות (חלק ממסכים 27/28) — עטיפה סביב SettingsSection הקיים
 * (מטבע-בסיס, יחידות-טמפרטורה, התראות אמיתיות, איפוס-נתוני-הדגמה). */
export default function SettingsScreen() {
  const goBack = useSafeBack();
  const { toast, showToast } = useToast();
  return (
    <ScreenShell>
      <SettingsSection onBack={() => goBack()} showToast={showToast} />
      <ToastBar toast={toast} />
    </ScreenShell>
  );
}
