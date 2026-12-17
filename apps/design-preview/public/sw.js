// Service Worker — מאפשר לפתוח את האפליקציה בלי אינטרנט (למשל בחו"ל בלי
// חבילת גלישה): כל מסך שכבר נפתח פעם אחת נשמר, וכל הנתונים של המשתמש ממילא
// נמצאים במכשיר (localStorage/IndexedDB).
// לעולם לא נוגע בבקשות שאינן GET (Server Actions הם POST) ולא בבקשות לדומיין אחר.
const CACHE_NAME = "design-preview-shell-v4";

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
function networkFirst(request, fallbackUrl) {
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
      caches.match(request).then((cached) => cached ?? (fallbackUrl ? caches.match(fallbackUrl) : undefined)).then(
        (cached) => cached ?? new Response("אין חיבור לאינטרנט, והמסך הזה עוד לא נשמר במכשיר.", {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        }),
      ),
    );
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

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
    event.respondWith(networkFirst(request, "/"));
    return;
  }

  // מעבר בין מסכים בתוך האפליקציה (Next מביא את המסך כ-RSC עם ?_rsc=...)
  // ומשאבים קבועים (manifest, אייקונים, תמונות) — רשת קודם, מטמון בלי רשת.
  // לא API: מזג-אוויר ישן מהמטמון עדיף להציג כ"אין נתון" מאשר כנכון.
  if (!url.pathname.startsWith("/api/")) {
    event.respondWith(networkFirst(request));
  }
});
