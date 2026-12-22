import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { readSupabasePublishableKey, readSupabaseUrl } from "./lib/supabase/env";
import { rememberIsOff, sessionEndedByRememberChoice, sessionScopedCookieOptions } from "./lib/remember-me";

// מסכי ההתחברות: פתוחים בלי משתמש, ומשתמש מחובר מופנה מהם לדף הבית.
const AUTH_PATHS = ["/login", "/register", "/forgot-password"];
// מסמכים משפטיים: פתוחים לכולם — גם לפני הרשמה וגם למשתמש מחובר.
// /shared/<token>: טיול ששותף בקישור — לקריאה בלבד, נקרא רק דרך
// get_shared_trip (security definer) לפי טוקן אקראי של 256 ביט.
// /api/csp-report: דיווחי אבטחה מהדפדפן — מגיעים גם לפני התחברות.
// /reset-password: נפתח מקישור במייל — לפני ההחלפה אין משתמש ואחריה יש, ושני המצבים חייבים להגיע לדף.
const OPEN_PATHS = ["/privacy", "/terms", "/accessibility", "/shared", "/api/csp-report", "/reset-password"];

function matchesAny(pathname: string, paths: string[]): boolean {
  return paths.some((path) => pathname === path || pathname.startsWith(`${path}/`));
}
function isPublicPath(pathname: string): boolean {
  return matchesAny(pathname, AUTH_PATHS) || matchesAny(pathname, OPEN_PATHS);
}
function isAuthPath(pathname: string): boolean {
  return matchesAny(pathname, AUTH_PATHS);
}

/**
 * שומר-הסף של האפליקציה. שתי משימות בבקשה אחת:
 * 1. רענון עוגיות ה-session של Supabase (בלי זה ה-session פג אחרי שעה
 *    והמשתמש נזרק החוצה באמצע שימוש).
 * 2. הפניית מי שלא מחובר ל-/login, ומי שכן מחובר החוצה ממסכי ההתחברות.
 *
 * ב-Next 16 הקובץ נקרא proxy.ts (השם החדש של middleware.ts) והפונקציה
 * חייבת להיקרא proxy.
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  const url = readSupabaseUrl();
  const key = readSupabasePublishableKey();

  // בלי מפתחות אין מה לאכוף. בפיתוח מקומי בלבד זה פותח את המסכים; על
  // Vercel (production/preview) חוסמים — משתנה שנמחק בטעות לא יפתח את
  // האפליקציה לכל העולם.
  if (!url || !key) {
    if (process.env.VERCEL) {
      console.error("[proxy] משתני Supabase חסרים ב-Vercel — חוסם את כל הבקשות.");
      return new NextResponse("השירות אינו זמין כרגע (תצורת התחברות חסרה).", {
        status: 503,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    }
    console.warn("[proxy] משתני Supabase חסרים — פיתוח מקומי, שומר-הסף מושבת והמסכים פתוחים.");
    return response;
  }

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({ request });
        // "זכור אותי" לא סומן — עוגיות ההתחברות בלי תוקף (נמחקות בסגירת הדפדפן).
        const off = rememberIsOff((n) => request.cookies.get(n)?.value);
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, sessionScopedCookieOptions(options, off, value));
        }
      },
    },
  });

  // getUser (ולא getSession) — הוא מאמת את הטוקן מול השרת של Supabase
  // במקום לסמוך על עוגייה שאפשר לזייף.
  let {
    data: { user },
  } = await supabase.auth.getUser();

  // "זכור אותי" לא סומן והדפדפן נסגר מאז ← מנתקים (הנתונים במכשיר נשארים).
  if (user && sessionEndedByRememberChoice((name) => request.cookies.get(name)?.value)) {
    try {
      await supabase.auth.signOut({ scope: "local" });
    } catch (err) {
      console.warn("[proxy] signOut after session end failed:", err);
    }
    // גם אם הבקשה לשרת נכשלה — עוגיות הסשן נמחקות בכל מקרה.
    for (const c of request.cookies.getAll()) {
      if (c.name.startsWith("sb-")) response.cookies.set(c.name, "", { path: "/", maxAge: 0 });
    }
    user = null;
  }

  // הפניה ששומרת את העוגיות שעודכנו בבקשה הזו (רענון/ניתוק) — בלי זה הן אובדות.
  const redirectTo = (target: URL) => {
    const r = NextResponse.redirect(target);
    for (const c of response.cookies.getAll()) r.cookies.set(c);
    return r;
  };

  const { pathname } = request.nextUrl;

  if (!user && !isPublicPath(pathname)) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    // שומר לאן המשתמש רצה להגיע, כדי להחזיר אותו לשם אחרי ההתחברות.
    loginUrl.searchParams.set("next", pathname);
    return redirectTo(loginUrl);
  }

  if (user && isAuthPath(pathname)) {
    const homeUrl = request.nextUrl.clone();
    homeUrl.pathname = "/";
    homeUrl.search = "";
    return redirectTo(homeUrl);
  }

  return response;
}

export const config = {
  matcher: [
    // כל בקשה חוץ מקבצים סטטיים, ה-manifest וה-service worker — אלה חייבים
    // להישאר פתוחים אחרת ה-PWA לא נטען כלל במסך ההתחברות.
    // סיומות תמונה מדולגות רק לקבצים בשורש האתר (אייקונים) ובתיקיית photos/ —
    // לא בכל נתיב, אחרת /trips/x.png היה מגיע לדף בלי בדיקת התחברות.
    "/((?!_next/static|_next/image|favicon.ico|manifest.json|sw.js|workbox-|icons/|vendor/|photos/|[^/]+\\.(?:png|jpg|jpeg|gif|svg|webp|ico|woff2?)$).*)",
  ],
};
