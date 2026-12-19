"use client";

import { useEffect, useState, type FocusEvent, type PointerEvent } from "react";
import { ToastController, type ToastState } from "./toast-controller";

/**
 * טוסט משותף: 4.2 שניות להודעה רגילה, 8 שניות כשיש כפתור-פעולה ("בטל"),
 * עם השהיה בריחוף/פוקוס (ר' toast-controller.ts).
 *
 * שימוש:
 *   const { toast, showToast, dismissToast } = useToast();
 *   showToast("נמחק", "בטל", undo, () => finalizeDelete());
 *   <ToastBar toast={toast} />
 */
export function useToast() {
  const [toast, setToast] = useState<ToastState | null>(null);
  const [controller] = useState(() => new ToastController(setToast));
  useEffect(() => {
    // יציאה מלאה מהדף (רענון, סגירת לשונית, "חזרה" לדף שנטען מחדש) לא מורידה את
    // הרכיב — בלי זה מחיקה דחויה (תמונת קבלה/מסמך) לא הייתה מסתיימת לעולם.
    const onPageHide = () => controller.dispose();
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      controller.dispose();
    };
  }, [controller]);
  return { toast, showToast: controller.show, dismissToast: controller.dismiss };
}

/**
 * חיבור רכיב-התצוגה של הטוסט להשהיית הספירה: מחזיר setElement (callback ref) ומאזינים
 * שמדווחים לטוסט כשהעכבר מעליו או שהפוקוס בתוכו. בלי השפעה על המראה.
 * המצב נקרא ישירות מה-DOM (:hover / activeElement) ולא נשמר ב-refs.
 */
/** עכבר מעל האלמנט — רק במכשיר שיש בו עכבר אמיתי (במגע :hover נשאר "דביק"). */
function mouseHovering(el: Element): boolean {
  return typeof matchMedia === "function" && matchMedia("(hover: hover)").matches && el.matches(":hover");
}

export function useToastPause<T extends HTMLElement>(toast: ToastState | null) {
  const [el, setEl] = useState<T | null>(null);
  const onPauseChange = toast?.onPauseChange;

  // טוסט חדש שמופיע בזמן שהעכבר/הפוקוס כבר עליו — לא יתקבל mouseenter/focus
  // חדש, לכן בודקים את המצב הנוכחי ישירות.
  useEffect(() => {
    if (!el || !onPauseChange) return;
    if (mouseHovering(el) || el.contains(document.activeElement)) onPauseChange(true);
  }, [el, toast, onPauseChange]);

  const hasFocus = (node: T) => node.contains(document.activeElement);
  return {
    setElement: setEl,
    // רק עכבר אמיתי משהה: במגע נגיעה מייצרת hover "דביק" בלי יציאה אמינה, והטוסט
    // (ואיתו המחיקה הדחויה של תמונות) היה נתקע בהשהיה.
    onPointerEnter: (e: PointerEvent<T>) => {
      if (e.pointerType === "mouse") onPauseChange?.(true);
    },
    onPointerLeave: (e: PointerEvent<T>) => {
      if (e.pointerType === "mouse") onPauseChange?.(hasFocus(e.currentTarget));
    },
    onFocus: () => onPauseChange?.(true),
    onBlur: (e: FocusEvent<T>) => {
      const stillInside = e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget);
      onPauseChange?.(stillInside || mouseHovering(e.currentTarget));
    },
  };
}
