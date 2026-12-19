"use client";

import { useSafeBack } from "../use-safe-back";
import { useState } from "react";
import { useToast } from "../use-toast";
import { ScreenShell } from "../design-system";
import { BackupSection } from "../more/sections";
import { currentScopeTripId } from "../trips-data";
import { ToastBar } from "../toast-bar";

/** מסך "גיבוי ושחזור" (35) — עטיפה סביב BackupSection הקיים. מחשב את
 * הטיול-הנוכחי פעם אחת ומעביר אותו פנימה — ר' הסבר ב-BackupSection. */
export default function BackupScreen() {
  const goBack = useSafeBack();
  const { toast, showToast } = useToast();
  const [tripId] = useState(() => currentScopeTripId());
  return (
    <ScreenShell>
      <BackupSection onBack={() => goBack()} showToast={showToast} tripId={tripId} />
      <ToastBar toast={toast} />
    </ScreenShell>
  );
}
