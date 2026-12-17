"use client";

import { COLOR } from "./design-system";
import type { ShareOutcome } from "./share-link";

/** משוב גלוי אחרי ניסיון-שיתוף: "הועתק", או — כשגם השיתוף וגם הלוח נכשלו —
 * הטקסט עצמו לבחירה/העתקה ידנית. role="status" כדי שקורא-מסך יקריא. */
export function ShareFeedback({ outcome, text, onDismiss }: { outcome: ShareOutcome | null; text: string; onDismiss: () => void }) {
  if (outcome !== "copied" && outcome !== "failed") return null;
  const failed = outcome === "failed";
  return (
    <div
      role="status"
      style={{ display: "flex", alignItems: "flex-start", gap: "8px", padding: "10px 12px", borderRadius: "12px", background: COLOR.cardElevated, border: `1px solid ${failed ? COLOR.warning : COLOR.border}`, fontSize: "12.5px", color: COLOR.textPrimary }}
    >
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 700 }}>{failed ? "לא ניתן לשתף או להעתיק אוטומטית — סמנו והעתיקו את הטקסט:" : "הפרטים הועתקו"}</div>
        {failed ? <div style={{ marginTop: "4px", userSelect: "all", whiteSpace: "pre-wrap", wordBreak: "break-word", color: COLOR.textSecondary }}>{text}</div> : null}
      </div>
      <button type="button" onClick={onDismiss} aria-label="סגירה" style={{ minWidth: "32px", minHeight: "32px", margin: "-8px -8px -8px 0", background: "none", border: "none", color: COLOR.textSecondary, fontSize: "16px", cursor: "pointer" }}>
        ×
      </button>
    </div>
  );
}
