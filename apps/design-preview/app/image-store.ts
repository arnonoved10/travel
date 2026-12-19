/**
 * אחסון תמונות (קבלות/מסמכים/תמונת-פרופיל) ב-IndexedDB במקום localStorage —
 * לפי בקשה מפורשת: "תדאג שלא יחסר מקום". ל-localStorage מכסה קטנה (כמה
 * מגה-בייט בלבד) וזו הייתה סיבה אמיתית לכשלי-שמירה בפועל (ר' ההערה ב-
 * wallet-data.ts על saveJSON) — ל-IndexedDB מכסה גדולה בהרבה בכל דפדפן.
 * חנות-אובייקטים אחת בלבד, מפתוחה לפי מזהה-מחרוזת: כל גישה כאן היא בדיוק
 * חיפוש-נקודתי לפי מזהה כבר-ייחודי-גלובלית (nextId("rcpt"/"doc"), או
 * PROFILE_PHOTO_ID הקבוע לתמונת-הפרופיל) — לא סריקת-טווח/אינדקס — ולכן אין
 * תועלת בכמה חנויות נפרדות.
 */

const DB_NAME = "design-preview-images-v1";
const DB_VERSION = 1;
const STORE = "images";

export const PROFILE_PHOTO_ID = "profile-photo";

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("indexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

export async function putImage(id: string, dataUrl: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(dataUrl, id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/** לא זורקת לעולם — קריאה חסרה או כשל-אמיתי כאחד מחזירים null, כדי שכל
 * נקודת-תצוגה (שכבר יודעת להציג אייקון-ברירת-מחדל כשאין תמונה) תתנהג
 * זהה בשני המקרים, בלי try/catch בכל מקום-שימוש. */
export async function getImage(id: string): Promise<string | null> {
  try {
    const db = await openDB();
    return await new Promise<string | null>((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const req = tx.objectStore(STORE).get(id);
      req.onsuccess = () => resolve((req.result as string | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function deleteImage(id: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(id);
    tx.oncomplete = () => {
      unmarkImagesPendingDelete([id]);
      resolve();
    };
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteImages(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    for (const id of ids) store.delete(id);
    tx.oncomplete = () => {
      unmarkImagesPendingDelete(ids);
      resolve();
    };
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearAllImages(): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// ---------- מחיקות דחויות שלא הסתיימו ----------
// מחיקת הוצאה/מסמך מוחקת את התמונה רק כשחלון ה"בטל" נסגר. אם הדף נסגר או נטען
// מחדש באמצע (רענון, סגירת לשונית), הדפדפן עוצר את המחיקה והתמונה נשארת לתמיד.
// לכן כל מחיקה מתוכננת נרשמת כאן (סינכרוני, שורד טעינה מחדש), ובטעינה הבאה
// התמונות שברשימה נמחקות — רק אם אף רשומה כבר לא מפנה אליהן (למשל אחרי "בטל").
// בלי הקידומת "design-preview-": מצב מקומי של המכשיר, לא מסונכרן לענן.
const PENDING_KEY = "tm-pending-image-deletes-v1";

function readPending(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(PENDING_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}
function writePending(ids: string[]): void {
  try {
    if (ids.length === 0) localStorage.removeItem(PENDING_KEY);
    else localStorage.setItem(PENDING_KEY, JSON.stringify([...new Set(ids)].slice(-500)));
  } catch {
    // אחסון מלא — במקרה הגרוע התמונה תישאר, כמו קודם.
  }
}
/** נרשם ברגע שהמחיקה מתוכננת (לפני חלון ה"בטל"). */
export function markImagesPendingDelete(ids: (string | undefined)[]): void {
  if (typeof localStorage === "undefined") return;
  const list = ids.filter((x): x is string => !!x);
  if (list.length) writePending([...readPending(), ...list]);
}
/** "בטל" — התמונה נשארת. */
export function unmarkImagesPendingDelete(ids: (string | undefined)[]): void {
  if (typeof localStorage === "undefined") return;
  const drop = new Set(ids.filter((x): x is string => !!x));
  if (drop.size) writePending(readPending().filter((id) => !drop.has(id)));
}
/** האם מזהה התמונה עדיין מופיע באחת הרשומות השמורות (הוצאה, מסמך, פרופיל...). */
function stillReferenced(id: string): boolean {
  const needle = JSON.stringify(id);
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    // מפתחות הסנכרון הפנימיים (עותק-בסיס היסטורי וכו') אינם רשומות חיות.
    if (!key || key === PENDING_KEY || !key.startsWith("design-preview-") || key.startsWith("design-preview-sync-")) continue;
    if (localStorage.getItem(key)?.includes(needle)) return true;
  }
  return false;
}
// פעם אחת לכל טעינת דף, ורק על מה שהיה ברשימה לפני שהקוד של הטעינה הזו מחק
// משהו: מחיקה מהטעינה הנוכחית עשויה להיות עדיין בחלון "בטל" פתוח.
let flushedThisLoad = false;
/** משלים מחיקות שנקטעו בטעינה קודמת. בטוח לקרוא מכל מסך — רץ פעם אחת. */
export async function flushPendingImageDeletes(): Promise<void> {
  if (typeof localStorage === "undefined" || flushedThisLoad) return;
  flushedThisLoad = true;
  const pending = readPending();
  if (pending.length === 0) return;
  const orphans = pending.filter((id) => !stillReferenced(id));
  try {
    await deleteImages(orphans);
    const done = new Set(pending);
    writePending(readPending().filter((id) => !done.has(id)));
  } catch (err) {
    console.error("flushPendingImageDeletes failed:", err);
  }
}
