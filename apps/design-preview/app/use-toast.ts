"use client";

import { useEffect, useState, type FocusEvent, type MouseEvent } from "react";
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
  useEffect(() => () => controller.dispose(), [controller]);
  return { toast, showToast: controller.show, dismissToast: controller.dismiss };
}

/**
 * חיבור רכיב-התצוגה של הטוסט להשהיית הספירה: מחזיר setElement (callback ref) ומאזינים
 * שמדווחים לטוסט כשהעכבר מעליו או שהפוקוס בתוכו. בלי השפעה על המראה.
 * המצב נקרא ישירות מה-DOM (:hover / activeElement) ולא נשמר ב-refs.
 */
export function useToastPause<T extends HTMLElement>(toast: ToastState | null) {
  const [el, setEl] = useState<T | null>(null);
  const onPauseChange = toast?.onPauseChange;

  // טוסט חדש שמופיע בזמן שהעכבר/הפוקוס כבר עליו — לא יתקבל mouseenter/focus
  // חדש, לכן בודקים את המצב הנוכחי ישירות.
  useEffect(() => {
    if (!el || !onPauseChange) return;
    if (el.matches(":hover") || el.contains(document.activeElement)) onPauseChange(true);
  }, [el, toast, onPauseChange]);

  const hasFocus = (node: T) => node.contains(document.activeElement);
  return {
    setElement: setEl,
    onMouseEnter: () => onPauseChange?.(true),
    onMouseLeave: (e: MouseEvent<T>) => onPauseChange?.(hasFocus(e.currentTarget)),
    onFocus: () => onPauseChange?.(true),
    onBlur: (e: FocusEvent<T>) => {
      const stillInside = e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget);
      onPauseChange?.(stillInside || e.currentTarget.matches(":hover"));
    },
  };
}
