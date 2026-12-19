"use client";

import { useSafeBack } from "../use-safe-back";
import Link from "next/link";
import { useToast } from "../use-toast";
import { ScreenShell, Card, COLOR, SPACE } from "../design-system";
import { HelpSection, AboutSection } from "../more/sections";
import { ToastBar } from "../toast-bar";

/** מסך "עזרה ואודות" (38) — HelpSection + AboutSection הקיימים, מוצגים
 * ברצף באותו עמוד (השני בלי כותרת-משנה כפולה, ר' עריכה למטה). */
export default function HelpScreen() {
  const goBack = useSafeBack();
  const { toast, showToast } = useToast();
  return (
    <ScreenShell>
      <HelpSection onBack={() => goBack()} showToast={showToast} />
      <div style={{ marginTop: SPACE.lg }}>
        <AboutSection onBack={() => goBack()} />
      </div>
      <Card style={{ display: "flex", justifyContent: "space-around", fontSize: "13px" }}>
        <Link href="/privacy" style={{ color: COLOR.primaryLight, fontWeight: 600 }}>מדיניות פרטיות</Link>
        <Link href="/terms" style={{ color: COLOR.primaryLight, fontWeight: 600 }}>תנאי שימוש</Link>
        <Link href="/accessibility" style={{ color: COLOR.primaryLight, fontWeight: 600 }}>הצהרת נגישות</Link>
      </Card>
      <ToastBar toast={toast} />
    </ScreenShell>
  );
}
