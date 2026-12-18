# תוכנית Content-Security-Policy (ממצא M5)

תאריך: 2026-12-18 · סטטוס: **Report-Only** (מדווח, לא חוסם)

## מה הוגדר

הכותרת `Content-Security-Policy-Report-Only` נשלחת על כל הנתיבים (`/:path*`) מתוך `headers()` ב-`next.config.ts`. הפונקציה `buildContentSecurityPolicy` בונה אותה. במצב הזה הדפדפן רק כותב לקונסול הודעה על כל משאב שהיה נחסם, ולא חוסם שום דבר. האתר החי ממשיך לעבוד בדיוק כמו קודם.

**למה ב-`next.config.ts` ולא ב-`proxy.ts`:** לפי המדריך של Next (`node_modules/next/dist/docs/app/guides/content-security-policy.md`, בפרק "Without Nonces"), כש-CSP לא משתמש ב-nonce, הכותרת יכולה להיות סטטית ב-`next.config`. nonce דורש רינדור דינמי של כל הדפים: אין עמודים סטטיים ואין מטמון CDN. בנוסף, ה-matcher של `proxy.ts` מחריג את `sw.js` ואת הקבצים הסטטיים, ואילו `next.config` מכסה את כל הנתיבים.

**הערך שנשלח בפרודקשן** (`<project>` הוא ה-origin מתוך `NEXT_PUBLIC_SUPABASE_URL`):

```
default-src 'self';
script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval';
style-src 'self' 'unsafe-inline';
img-src 'self' data: blob: https://tiles.openfreemap.org https://commons.wikimedia.org https://upload.wikimedia.org https://thumb.wikimedia.org;
font-src 'self';
connect-src 'self' https://<project>.supabase.co https://tiles.openfreemap.org;
worker-src 'self' blob:;
manifest-src 'self';
frame-src 'none';
object-src 'none';
base-uri 'self';
form-action 'self'
```

`frame-ancestors 'none'` לא נכלל במצב הדיווח: דפדפנים מתעלמים ממנו בכותרת Report-Only, וספארי אף רושם שגיאה בקונסול. ההגנה מהטמעה באתר אחר כבר קיימת בכותרת `X-Frame-Options: DENY`. במעבר לאכיפה מוסיפים אותו.

בפיתוח מקומי (`next dev`) מתווסף ל-`script-src` גם `'unsafe-eval'`, כי React משתמש ב-eval כדי לשחזר מחסניות שגיאה. בפרודקשן הוא לא נשלח.

## רשימת המקורות ולמה כל אחד נדרש

| מקור | הנחיה | למה נדרש | איפה בקוד |
|---|---|---|---|
| `'self'` | כל ההנחיות | ה-JS, ה-CSS, הגופנים, האייקונים, ה-manifest, Server Actions ו-`/api/weather`. כולם מוגשים מהאתר עצמו | כל האפליקציה |
| `'wasm-unsafe-eval'` | `script-src` | תוסף ה-RTL של המפה מריץ WebAssembly. ההרשאה מאפשרת רק קומפילציה של wasm, לא eval של JavaScript. נמצא בבדיקות האוטומטיות בפיירפוקס | `public/vendor/` |
| `'unsafe-inline'` | `script-src` | App Router מזריק סקריפטים מוטמעים (`self.__next_f.push`) לצורך hydration. בלי nonce אי אפשר לאשר אותם אחרת | Next.js |
| `'unsafe-inline'` | `style-src` | כל המסכים משתמשים ב-`style={{...}}`, ו-Next מזריק תגיות `<style>` | כל המסכים |
| `'self'` (`/vendor/mapbox-gl-rtl-text-0.3.0/`) | `script-src`, `connect-src` | תוסף ה-RTL של MapLibre מציג טקסט עברי במפה. הוא נטען ב-`importScripts` מתוך ה-worker של המפה. עד 2026-12-18 הוא נטען מ-`https://unpkg.com`, והועבר לאתר עצמו (L2, שינוי במקביל ב-`app/map/maplibre-map-inner.tsx:20`). **אם השינוי הזה לא ייפרס, צריך להחזיר `https://unpkg.com` ל-`script-src` ול-`connect-src`.** | `app/map/maplibre-map-inner.tsx`, `public/vendor/` |
| `https://tiles.openfreemap.org` | `connect-src`, `img-src` | סגנון המפה (`styles/liberty`), אריחים וקטוריים, sprites וגופני המפה (glyphs בפורמט `.pbf`). MapLibre טוען את כולם ב-fetch, ולכן הם תחת `connect-src` ולא תחת `font-src` | `app/map/maplibre-map-inner.tsx:93` |
| `blob:` | `worker-src` | MapLibre יוצר את ה-Web Worker שלו מ-Blob URL (בדקתי ב-`maplibre-gl.js`: `new Worker(WORKER_URL)`, כש-`WORKER_URL` הוא blob) | maplibre-gl |
| `'self'` | `worker-src` | ה-service worker `/sw.js` (PWA, עבודה בלי אינטרנט) | `components/service-worker-registration.tsx` |
| `blob:` | `img-src` | MapLibre מפענח את תמונות ה-sprite ב-`URL.createObjectURL` | maplibre-gl |
| `data:` | `img-src` | תמונות של קבלות, מסמכים ופרופיל נשמרות ב-IndexedDB כ-data URL ומוצגות ב-`<img src>`. גם MapLibre משתמש בתמונה ריקה מסוג data | `app/image-store.ts`, `app/use-stored-image`, `app/wallet/*`, `app/more/page.tsx` |
| `https://commons.wikimedia.org`, `https://upload.wikimedia.org`, `https://thumb.wikimedia.org` | `img-src` | תמונות הרכבים במסך הבית (מוניות). הכתובת `Special:FilePath` ב-commons מפנה ל-upload, והדפדפן בודק את שתי הכתובות | `app/mobile-home-mock.tsx:713-716` |
| origin של Supabase מתוך `NEXT_PUBLIC_SUPABASE_URL` | `connect-src` | התחברות (Auth) וסנכרון ענן (REST/RPC) מהדפדפן דרך `createBrowserClient` | `lib/supabase/client*.ts`, `app/cloud-sync/*` |

**ברירת מחדל ל-Supabase:** אם המשתנה חסר או לא תקין בזמן ה-build, הערך יהיה `https://*.supabase.co`. זה רחב יותר מהנדרש, אבל לא שובר את ההתחברות, ובכל מקרה לא פותח את `connect-src` לכל העולם. בפועל ב-Vercel המשתנה מוגדר, כי גם צד הלקוח צריך אותו.

### מקורות שבדקתי ואינם נדרשים בדפדפן

השירותים הבאים נקראים **רק מהשרת**, דרך Server Actions או route handler. הדפדפן לא פונה אליהם, ולכן CSP לא חל עליהם והם לא ברשימה:

| שירות | קובץ |
|---|---|
| Open-Meteo (תחזית + geocoding) | `lib/providers/open-meteo-provider.ts`, `app/actions.ts`, `app/api/weather/route.ts` |
| Nominatim (OpenStreetMap) | `app/actions.ts` |
| Overpass API | `app/actions.ts`, `app/map/utility-places-actions.ts` |
| בנק ישראל (`boi.org.il`) ו-Frankfurter (`api.frankfurter.dev`) | `lib/providers/boi-frankfurter-provider.ts` |
| Anthropic (סריקת קבלות, רק בהסכמה) | `lib/ocr/claude-provider.ts` |
| Tesseract (OCR) | רץ בשרת (`serverExternalPackages`) |

בנוסף:

- **גופנים:** `next/font/google` (Assistant) מוריד את הגופן בזמן ה-build ומגיש אותו מ-`/_next/static`. לכן אין צורך ב-`fonts.googleapis.com` או ב-`fonts.gstatic.com`.
- **קישורים ל-`www.openstreetmap.org`** (`href` ו-`window.open`) הם ניווט ולא טעינת משאב, ו-CSP לא מגביל אותם.
- **`URL.createObjectURL`** ב-`downloadBlob` (ייצוא גיבוי) משמש רק להורדה דרך `<a download>`, ולא לטעינת משאב.
- **Supabase Realtime (`wss://`)** לא בשימוש (אין `channel()`), ולכן הוא לא נכלל. הטיוטה ב-`security.md` כללה אותו. אם יתווסף Realtime בעתיד, צריך להוסיף `wss://<project>.supabase.co` ל-`connect-src`.
- **`upgrade-insecure-requests`** לא נכלל, כי הדפדפן מתעלם ממנו במצב Report-Only ומדפיס אזהרה. יש להוסיף אותו במעבר לאכיפה.
- **דף ה-offline של ה-service worker** (עם `onclick` ו-`<style>` מוטמעים) נוצר בתוך ה-SW כ-`Response` בלי כותרות, ולכן ה-CSP לא חל עליו.

## איך עוברים ממצב דיווח למצב אכיפה

1. **פריסה ב-Report-Only** (המצב הנוכחי). אחרי הפריסה לבדוק בכותרות התשובה של דף כלשהו שהכותרת `Content-Security-Policy-Report-Only` קיימת.
2. **מעבר על כל המסכים עם DevTools פתוח (Console).** מחפשים הודעות `[Report Only] Refused to ...`. חובה לבדוק את המסלולים האלה:
   - התחברות והרשמה (Supabase Auth), התנתקות.
   - סנכרון ענן: שמירה במכשיר אחד וטעינה במכשיר אחר, ושיתוף טיול (`/shared/<token>`).
   - מפה: טעינה, זום, טקסט בעברית על המפה (תוסף RTL), מעבר למקום, מסלול.
   - מסך הבית: תמונות הרכבים, מזג אוויר, שערי מטבע.
   - ארנק: צילום או העלאת קבלה, תצוגת קבלה, ייצוא ושחזור גיבוי. מסמכים ותמונת פרופיל.
   - עוזר AI: הקלטה קולית.
   - PWA: התקנה, מצב טיסה (offline), ופתיחה מחדש.
   - בדיקה ב-Preview של Vercel: סרגל הכלים של Vercel (`vercel.live`) עשוי לייצר דיווחים. זה צפוי ב-Preview בלבד ואינו קיים בפרודקשן.
3. **(מומלץ) איסוף דיווחים אוטומטי.** כרגע אין `report-uri` או `report-to`, ולכן הדיווחים מופיעים רק בקונסול של מי שבודק. אפשר להוסיף route handler קטן, למשל `app/api/csp-report/route.ts`, שמקבל את הדיווחים, מגביל קצב, ושומר רק את `blocked-uri` ו-`violated-directive` בלי מידע אישי. אחר כך מוסיפים `report-uri /api/csp-report` להנחיות. תקופת איסוף מומלצת: שבוע.
4. **תיקון הרשימה.** כל דיווח לגיטימי מקבל מקור מדויק, אף פעם לא `*` או `https:`, ושורה בטבלה למעלה.
5. **מעבר לאכיפה.** ב-`next.config.ts` משנים את שם הכותרת מ-`Content-Security-Policy-Report-Only` ל-`Content-Security-Policy`, ומוסיפים `upgrade-insecure-requests`. מעדכנים את הבדיקה ב-`tests/csp-header.test.ts`, שכרגע מוודאת שהכותרת **לא** אוכפת. אפשר להשאיר את שתי הכותרות במקביל לתקופה מסוימת: האוכפת עם הרשימה הנוכחית, ו-Report-Only עם גרסה מחמירה יותר לניסוי.
6. **אחרי האכיפה:** להריץ את כל בדיקות ה-e2e (Playwright) ולעבור שוב על המסלולים מסעיף 2 באתר החי.

## הקשחות להמשך (לא בוצעו עכשיו)

- **L2: תוסף ה-RTL** הועבר ל-`public/vendor/` בשינוי שנעשה במקביל (עדיין לא ב-commit), ולכן `https://unpkg.com` כבר לא ברשימה. אחרי הפריסה צריך לוודא במפה שהעברית מוצגת נכון ושאין דיווח CSP על התוסף.
- **להוריד את `'unsafe-inline'` מ-`script-src`** באמצעות nonce ב-`proxy.ts`, שמחייב רינדור דינמי לכל הדפים, או באמצעות `experimental.sri` (hash). שתי האפשרויות ניסיוניות או משפיעות על ביצועים, ולכן צריך לשקול אותן לפני שמחליטים.
- **תמונות הרכבים מ-wikimedia:** אפשר לשמור עותקים מקומיים ב-`public/photos/` ולהוריד את שני מקורות wikimedia.
- **`style-src 'unsafe-inline'`** יישאר כנראה לתמיד, כי הוא נובע מהשימוש הנרחב ב-`style={{}}`. הסיכון ממנו נמוך בהרבה מזה של סקריפטים.
