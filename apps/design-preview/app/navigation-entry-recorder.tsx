"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { notePathChange, notePopState } from "./nav-history";

/** עוקב אחרי המיקום בהיסטוריה של המסמך (כניסה, push/replace, back/forward) —
 * ר' nav-history.ts. מותקן ב-layout השורש, שלא נטען מחדש בניווט צד-לקוח. */
export function NavigationEntryRecorder() {
  const pathname = usePathname();

  useEffect(() => {
    const onPop = () => notePopState();
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    notePathChange(pathname, window.history.length);
  }, [pathname]);

  return null;
}
