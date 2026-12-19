"use client";

import { useSafeBack } from "../use-safe-back";
import { useToast } from "../use-toast";
import { ScreenShell } from "../design-system";
import { DocumentsSection } from "../more/sections";
import { ToastBar } from "../toast-bar";

/** מסך "מסמכים וביטוח" (26) — עטיפה סביב DocumentsSection הקיים (צילום/
 * העלאת-קובץ/שינוי-שם/מחיקה, זהה למקור). */
export default function DocumentsScreen() {
  const goBack = useSafeBack();
  const { toast, showToast } = useToast();
  return (
    <ScreenShell>
      <DocumentsSection onBack={() => goBack()} showToast={showToast} />
      <ToastBar toast={toast} />
    </ScreenShell>
  );
}
