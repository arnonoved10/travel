"use client";

import { useMemo, useRef } from "react";

/**
 * נעילת "שמירה" נגד לחיצה כפולה מהירה. ref ולא state: state מתעדכן רק
 * ברינדור הבא, ולחיצה שנייה אחרי 50ms עוד רואה את הערך הישן — וכך נוצרו
 * שתי רשומות והכסף ירד פעמיים.
 *
 * שימוש:
 *   const submitLock = useSubmitLock();
 *   function handleSave() {
 *     if (submitLock.isLocked()) return;   // לחיצה שנייה — לא עושים כלום
 *     ...ולידציה (שגיאה לא נועלת, אפשר לתקן ולנסות שוב)...
 *     submitLock.lock();                   // מיד לפני היצירה/השינוי בפועל
 *     ...שמירה + ניווט...
 *   }
 * בטופס שנשאר פתוח אחרי שמירה (למשל חלונית) — release() כדי לאפשר שמירה נוספת.
 * הנעילה מתאפסת לבד כשהרכיב עולה מחדש.
 */
export function useSubmitLock() {
  const locked = useRef(false);
  return useMemo(
    () => ({
      isLocked: () => locked.current,
      /** נועל; מחזיר false אם כבר היה נעול. */
      lock: () => {
        if (locked.current) return false;
        locked.current = true;
        return true;
      },
      release: () => {
        locked.current = false;
      },
    }),
    [],
  );
}
