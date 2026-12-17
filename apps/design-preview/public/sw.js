// Service Worker — מאפשר לפתוח את האפליקציה בלי אינטרנט (למשל בחו"ל בלי
// חבילת גלישה): כל מסך שכבר נפתח פעם אחת נשמר, וכל הנתונים של המשתמש ממילא
// נמצאים במכשיר (localStorage/IndexedDB).
// לעולם לא נוגע בבקשות שאינן GET (Server Actions הם POST) ולא בבקשות לדומיין אחר.
const CACHE_NAME = "design-preview-shell-v6"; // v6: מנקה דפי /shared/ שנשמרו בגרסאות קודמות

/** דף שמוצג כשאין אינטרנט והמסך המבוקש עוד לא נשמר במכשיר — במקום להציג
 * את דף הבית תחת כתובת של מסך אחר (מטעה), מסבירים ומציעים לחזור לבית. */
const OFFLINE_PAGE = `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>אין חיבור לאינטרנט</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#020D1F;color:#F8FAFC;font-family:system-ui,sans-serif;text-align:center;padding:24px;box-sizing:border-box}
.c{max-width:340px}h1{font-size:20px;margin:0 0 10px}p{font-size:14px;color:#94A3B8;line-height:1.6;margin:0 0 20px}
a,button{display:inline-block;min-height:44px;padding:12px 20px;border-radius:12px;font-size:15px;font-weight:700;text-decoration:none;border:none;cursor:pointer;margin:4px}
a{background:#7C3AED;color:#fff}button{background:transparent;color:#A855F7;border:1px solid #7C3AED}</style></head>
<body><div class="c"><h1>אין חיבור לאינטרנט</h1><p>המסך הזה עוד לא נשמר במכשיר, ולכן אי אפשר לפתוח אותו בלי אינטרנט. מסכים שכבר פתחת נפתחים גם בלי חיבור, וכל הנתונים שלך שמורים במכשיר.</p>
<a href="/">חזרה לדף הבית</a><button type="button" onclick="location.reload()">לנסות שוב</button></div></body></html>`;

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

/** רק תשובה תקינה, מאותו מקור, שלא עברה הפניה — כך לא נשמר בטעות דף
 * ה-login (הפניית 307) במקום מסך הבית. */
function isCacheable(response) {
  return response && response.ok && response.type === "basic" && !response.redirected;
}

/** רשת קודם; בהצלחה — שומרים עותק. בלי רשת — מה שנשמר. */
function networkFirst(request, offlineHtml) {
  return fetch(request)
    .then((response) => {
      if (isCacheable(response)) {
        // clone מיידי וסינכרוני — לפני שהדף מתחיל לקרוא את גוף התשובה.
        // (clone בתוך then מאוחר נכשל כי הגוף כבר נצרך — לכן קודם לא נשמר כלום.)
        const copy = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
      }
      return response;
    })
    .catch(() =>
      caches.match(request).then(
        (cached) =>
          cached ??
          (offlineHtml
            ? new Response(OFFLINE_PAGE, { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } })
            : new Response("אין חיבור לאינטרנט, והמסך הזה עוד לא נשמר במכשיר.", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } })),
      ),
    );
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // דף טיול משותף (/shared/<token>): לא נשמר במטמון לעולם — אחרי ביטול
  // הקישור או פקיעת התוקף, עותק שמור היה ממשיך להציג את הטיול במכשיר.
  if (url.pathname.startsWith("/shared/")) return;

  // קבצים סטטיים עם hash בשם — לא משתנים לעולם, לכן מהמטמון קודם.
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(request).then(
          (cached) =>
            cached ??
            fetch(request).then((response) => {
              if (isCacheable(response)) cache.put(request, response.clone());
              return response;
            }),
        ),
      ),
    );
    return;
  }

  // טעינת דף מלאה.
  if (request.mode === "navigate") {
    event.respondWith(networkFirst(request, true));
    return;
  }

  // מעבר בין מסכים בתוך האפליקציה (Next מביא את המסך כ-RSC עם ?_rsc=...)
  // ומשאבים קבועים (manifest, אייקונים, תמונות) — רשת קודם, מטמון בלי רשת.
  // לא API: מזג-אוויר ישן מהמטמון עדיף להציג כ"אין נתון" מאשר כנכון.
  if (!url.pathname.startsWith("/api/")) {
    event.respondWith(networkFirst(request));
  }
});
