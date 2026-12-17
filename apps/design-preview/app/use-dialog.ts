"use client";

import { useEffect, useRef } from "react";

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

// הרכיב האחרון שקיבל פוקוס מחוץ לחלונות — כדי להחזיר אליו את הפוקוס גם כששדה
// בתוך החלון (autoFocus) תפס אותו לפני שהאפקט רץ.
let lastOutsideFocus: HTMLElement | null = null;
if (typeof document !== "undefined") {
  document.addEventListener(
    "focusin",
    (e) => {
      const t = e.target;
      if (t instanceof HTMLElement && !t.closest('[aria-modal="true"]')) lastOutsideFocus = t;
    },
    true,
  );
}

/**
 * נגישות לחלון קופץ / גיליון תחתון:
 * - הפוקוס עובר לחלון כשהוא נפתח, וחוזר לכפתור שפתח אותו כשהוא נסגר.
 * - מקש Escape סוגר.
 * - Tab ו-Shift+Tab נשארים בתוך החלון.
 * מחזיר ref לשים על הפאנל עצמו, יחד עם role="dialog" ו-aria-modal="true".
 * active — לחלון שנשאר טעון ונפתח/נסגר לפי מצב (ברירת מחדל: פתוח כל עוד הוא מוצג).
 */
export function useDialog<T extends HTMLElement = HTMLDivElement>(onClose: () => void, active = true) {
  const ref = useRef<T>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const panel = ref.current;
    if (!active || !panel) return;
    const active0 = document.activeElement;
    const opener = active0 instanceof HTMLElement && !panel.contains(active0) && active0 !== document.body ? active0 : lastOutsideFocus;
    // אם רכיב בתוך החלון כבר קיבל פוקוס (autoFocus) — לא דורסים אותו.
    if (!panel.contains(document.activeElement)) panel.focus({ preventScroll: true });

    function onKeyDown(e: KeyboardEvent) {
      if (!panel) return;
      if (e.key === "Escape") {
        // רק החלון העליון נסגר, כשיש כמה חלונות פתוחים אחד מעל השני.
        const dialogs = document.querySelectorAll('[aria-modal="true"]');
        if (dialogs[dialogs.length - 1] !== panel) return;
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key !== "Tab") return;
      const items = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (items.length === 0) {
        e.preventDefault();
        return;
      }
      const first = items[0]!;
      const last = items[items.length - 1]!;
      if (e.shiftKey && (document.activeElement === first || document.activeElement === panel)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      if (opener && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [active]);

  return ref;
}
