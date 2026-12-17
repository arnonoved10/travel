"use client";

import { usePathname, useRouter } from "next/navigation";
import { canGoBackInApp, parentRoute } from "./nav-history";

/** האם יש רשומה קודמת *באותו origin* — Navigation API כשהוא זמין (המקור
 * המדויק: entries() כולל רק רשומות same-origin), אחרת המעקב ב-nav-history.ts. */
function hasInAppHistory(): boolean {
  const nav = (window as Window & { navigation?: { canGoBack?: unknown } }).navigation;
  if (typeof nav?.canGoBack === "boolean") return nav.canGoBack;
  return canGoBackInApp();
}

/** "חזרה" בטוח: router.back() רק כשיש היסטוריה פנימית; אחרת (קישור עמוק /
 * הפעלת PWA — שם back יוצא ל-about:blank) מעבר למסך-האב ב-**replace** (push
 * היה יוצר לולאה: מהאב, back היה מחזיר לבן). ר' nav-history.ts. */
export function useSafeBack(): () => void {
  const router = useRouter();
  const pathname = usePathname();
  return () => {
    if (hasInAppHistory()) router.back();
    else router.replace(parentRoute(pathname));
  };
}
