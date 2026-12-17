// כפתור "חזרה" בכותרת המשותפת (ScreenHeader) קרא תמיד ל-router.back() —
// כשהמסך נפתח ישירות (קישור עמוק / הפעלת PWA / טאב חדש) אין היסטוריה
// פנימית, והדפדפן חזר ל-about:blank או לאתר אחר. כאן מחליטים אם יש לאן
// לחזור בתוך האפליקציה, ואם לא — לאיזה מסך-אב לנווט (ב-replace, לא push:
// push היה מגדיל את ההיסטוריה ויוצר לולאה "אב ← back ← חזרה לבן").
//
// מעקב-מיקום בתוך ההיסטוריה של המסמך הנוכחי (מחסנית + אינדקס), כי
// history.length לבדו לא מספר *איפה* אנחנו בה (אחרי back האורך לא קטן).
// - push: האורך גדל → נכנסה רשומה חדשה אחרי המיקום הנוכחי.
// - replace: האורך לא גדל → הרשומה הנוכחית הוחלפה. (push אחרי back שקטע
//   רשומות-קדימה גם לא מגדיל את האורך — מטופל כ-replace: הערכת-חסר.)
// - popstate (back/forward של הדפדפן או router.back): אם הנתיב תואם לרשומה
//   הקודמת במחסנית — זז אחורה; אחרת (forward, או קפיצה לא-ידועה) מאפסים.
//   לעולם לא "מנחשים קדימה": ניחוש-קדימה שגוי (כשבפועל זה היה back) היה
//   יוצר הערכת-יתר — back שיוצא מהאפליקציה. (נמצא בבדיקת-fuzz.)
// אינווריאנט: האינדקס המוערך ≤ המיקום האמיתי מתחילת האפליקציה. במקרה הגרוע
// מנווטים למסך-האב במקום back, אבל לעולם לא back שיוצא מהאפליקציה.
// בדפדפנים עם Navigation API משתמשים ב-navigation.canGoBack (ר' use-safe-back.ts).

let stack: string[] = [];
let index = -1;
let lastHistoryLength = 0;
let popPending = false;

/** נקרא פעם אחת בטעינת המסמך (NavigationEntryRecorder ב-layout). אידמפוטנטי. */
export function recordNavigationEntry(pathname: string, historyLength: number): void {
  if (index >= 0) return;
  stack = [pathname];
  index = 0;
  lastHistoryLength = historyLength;
}

/** נקרא מ-listener של popstate — מסמן שהשינוי הבא בנתיב הוא back/forward. */
export function notePopState(): void {
  popPending = true;
}

/** נקרא בכל שינוי pathname (אחרי הכניסה הראשונה). */
export function notePathChange(pathname: string, historyLength: number): void {
  if (index < 0) return recordNavigationEntry(pathname, historyLength);
  if (popPending) {
    popPending = false;
    if (index > 0 && stack[index - 1] === pathname) index -= 1;
    else {
      // forward או קפיצה לא-ידועה — מאפסים להערכה הבטוחה (אין לאן לחזור).
      stack = [pathname];
      index = 0;
    }
  } else if (historyLength > lastHistoryLength) {
    stack = [...stack.slice(0, index + 1), pathname];
    index += 1;
  } else {
    stack = [...stack.slice(0, index), pathname];
  }
  lastHistoryLength = historyLength;
}

export function canGoBackInApp(): boolean {
  return index > 0;
}

/** מקטעי-ביניים שאין להם page.tsx משלהם (נבדק ב-tests/nav-history.test.ts מול
 * עץ app/) — מדלגים עליהם כלפי מעלה כדי לא לנווט ל-404. */
const ROUTES_WITHOUT_PAGE = new Set(["/activities", "/map/place", "/shared", "/wallet/currency", "/wallet/deposit", "/wallet/expense"]);

/** מסך-האב של נתיב: מוריד את המקטע האחרון (ומדלג על מקטעים בלי page); ברירת-מחדל "/". */
export function parentRoute(pathname: string): string {
  const segments = pathname.split("/").filter(Boolean);
  while (segments.length > 0) {
    segments.pop();
    const candidate = `/${segments.join("/")}`;
    if (!ROUTES_WITHOUT_PAGE.has(candidate)) return candidate;
  }
  return "/";
}

export const __testing = {
  ROUTES_WITHOUT_PAGE,
  reset() {
    stack = [];
    index = -1;
    lastHistoryLength = 0;
    popPending = false;
  },
  state: () => ({ stack: [...stack], index }),
};
