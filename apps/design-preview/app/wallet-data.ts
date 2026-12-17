import { CURRENCY_META, COUNTRY_BY_CODE, type CountryEntry } from "./country-currency-data";
import { getImage, putImage } from "./image-store";
import { ME_ID, payerOf, myShareOf, isPaidByMe, type SplitMode } from "./split-logic";
import { stampLocalChange } from "./cloud-sync/meta";

/**
 * לוגיקה/טיפוסים/אחסון משותפים לארנק (wallet/page.tsx) ולמסך "עוד"
 * (more/page.tsx) — קובץ נפרד כדי ששני המסכים יוכלו לקרוא/לכתוב לאותם
 * מפתחות-localStorage ולהשתמש באותה לוגיקת גיבוי/שחזור בלי כפילות קוד,
 * לפי הבקשה המפורשת להעביר את כפתורי הגיבוי/שחזור/דוח מהארנק אל "עוד".
 */

// ============================== טיפוסים ==============================

// לא union סגור עוד: קטגוריה מותאמת-אישית שנוצרת פעם אחת (למשל "מסאז'")
// נשמרת ונשארת זמינה לבחירה בפעם הבאה — לפי בקשה מפורשת.
export type Category = string;

/** רשימת-קטגוריות-פתיחה עשירה, מאורגנת בחבילות (קבוצה → תת-סעיפים) — לפי
 * בקשה מפורשת: "תעזור לי אם שכחתי... תכניס אותם בחבילה כמו לדוגמא תחבורה
 * מסעדות קניות... ואז שם בחירה תת סעיף". הקבוצה היא ארגון-תצוגה בלבד
 * (למיון הבחירה בטופס-הוצאה) — הערך שנשמר בפועל על ההוצאה הוא תמיד תת-
 * הסעיף הספציפי (למשל "מונית"), בדיוק כמו קטגוריה רגילה. משתמש קיים
 * שכבר יש לו הוצאות עם הקטגוריות השטוחות הישנות (תחבורה/קניות) לא נשבר —
 * הן ממשיכות להיות מוצגות/מחושבות נכון בכל מקום, רק לא יופיעו כברירת-
 * מחדל-לבחירה-חוזרת כי הן הפכו לשם-קבוצה ולא לתת-סעיף.
 */
export interface CategoryGroup {
  label: string;
  items: Category[];
}
export const CATEGORY_GROUPS: CategoryGroup[] = [
  { label: "מלון", items: ["מלון"] },
  { label: "תחבורה", items: ["מונית", "הסעה", "טיסה", "השכרת רכב"] },
  { label: "אוכל", items: ["מסעדות", "בר", "פירות"] },
  { label: "סופר וקניות", items: ["סופר / 7-11", "בגדים", "נעליים", "מתנות", "דיוטי פרי", "סים"] },
  { label: "בילויים", items: ["מסאז'", "סנוקר"] },
  { label: "פעילויות", items: ["פעילויות"] },
  { label: "אחר", items: ["אחר"] },
];
export const BUILTIN_CATEGORIES: Category[] = CATEGORY_GROUPS.flatMap((g) => g.items);
export type PaymentMethod = "cash" | "credit" | "debit" | "transfer" | "digital_wallet" | "other";
export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  cash: "מזומן",
  credit: "כרטיס אשראי",
  debit: "כרטיס חיוב",
  transfer: "העברה",
  digital_wallet: "ארנק דיגיטלי",
  other: "אחר",
};

export type MoneySource = "cash_from_home" | "atm_withdrawal" | "refund" | "extra_income" | "transfer" | "other";
export const MONEY_SOURCE_LABEL: Record<MoneySource, string> = {
  cash_from_home: "מזומן שהבאתי מהבית",
  atm_withdrawal: "משיכה מכספומט",
  refund: "החזר כספי",
  extra_income: "הכנסה נוספת",
  transfer: "העברה",
  other: "אחר",
};

export interface CurrencyBalance {
  code: string;
  balance: number;
  spent: number;
  lastUpdated: string;
}
export interface CreditCardInfo {
  id: string;
  nickname: string;
  issuer: string;
  last4: string;
  currency: string;
  feePercent?: number;
  color: string;
  isPrimary?: boolean;
  /** מסגרת-אשראי — אופציונלי לגמרי, כדי שאפשר יהיה להציג "היה/נותר" לכרטיס
   * בדיוק כמו למטבע. בלי זה מציגים רק "סה״כ הוצאתי בכרטיס" (אין ביחס-למה
   * למדוד אחוזים). */
  creditLimit?: number;
}
export interface Expense {
  id: string;
  title: string;
  merchant?: string;
  category: Category;
  currency: string;
  amount: number;
  /** טיפ ששולם מתוך amount (לא נוסף עליו) — לצורך פילוח נפרד בדוחות, בלי
   * לכפול את הסכום שכבר יורד מהארנק/מדווח בקטגוריה. */
  tipAmount?: number;
  date: string;
  time?: string;
  paymentMethod: PaymentMethod;
  cardId?: string;
  receiptId?: string;
  notes?: string;
  /** אם ההוצאה נוצרה אוטומטית ממחיר-מלון בהזמנה (ר' bookings-data.ts) —
   * מקשר בחזרה לאותה הזמנה, כדי שעדכון/מחיקת המחיר בהזמנה יעדכן/ימחק את
   * אותה הוצאה עצמה, לא ייצור כפולה. לפי בקשה מפורשת: "לא משנה אם ארשום
   * את זה ישירות בהוצאה או בתאריך של מלון, זה יכנס כהוצאה" — אחד או השני,
   * לא כפול. */
  bookingId?: string;
  /** חלוקת-הוצאה בין שותפי-הטיול (ר' split-logic.ts) — כל השדות אופציונליים
   * ותוספתיים: הוצאה בלעדיהם = "אני שילמתי, לא משותפת", בדיוק כמו קודם.
   * paidBy: ME_ID ("me") או מזהה-שותף. splitWith: מזהי-המשתתפים (כולל
   * "me" אם גם אני חלק). splitAmounts: לכל משתתף, במטבע ההוצאה, רק במצב
   * "custom". */
  paidBy?: string;
  splitWith?: string[];
  splitMode?: SplitMode;
  splitAmounts?: Record<string, number>;
}
/** שותף-טיול (לחלוקת הוצאות). "אני" לא נשמר כאן — הוא משתתף מובלע
 * (ME_ID ב-split-logic.ts). נשמר לכל טיול בנפרד (tripScopedKey). */
export interface Companion {
  id: string;
  name: string;
  phone?: string;
  email?: string;
  color?: string;
  createdAt: string;
}
/** החזר שבוצע בפועל בין שניים ("סמן כסגור") — fromId שילם ל-toId,
 * במטבע שנרשם (בד"כ מטבע-הבסיס של הטיול). */
export interface Settlement {
  id: string;
  fromId: string;
  toId: string;
  amount: number;
  currency: string;
  date: string;
  note?: string;
  /** האם רישום ההחזר עדכן גם את יתרת-המזומן שלי בארנק (רק כשאני המשלם
   * או המקבל). חסר = לא עדכן (החזרים שנרשמו לפני שהאפשרות נוספה). עריכה/
   * מחיקה של ההחזר הופכת את אותה השפעה בדיוק. */
  walletAdjusted?: boolean;
}
/** פיקדון (מלון/רכב שכור/וכו') — סכום שמוחזק זמנית ואמור לחזור, לא הוצאה
 * אמיתית: יורד מהארנק/נספר על הכרטיס כשניתן, וחוזר/מזוכה כשמסמנים
 * "הוחזר". status="pending" עד שמסמנים אחרת. */
export interface Deposit {
  id: string;
  title: string;
  amount: number;
  currency: string;
  paymentMethod: PaymentMethod;
  cardId?: string;
  bookingId?: string;
  dateGiven: string;
  expectedReturnDate?: string;
  expectedReturnTime?: string;
  status: "pending" | "returned";
  returnedDate?: string;
  notes?: string;
}
export interface MoneyAddition {
  id: string;
  currency: string;
  amount: number;
  source: MoneySource;
  date: string;
  note?: string;
}
export interface ConversionRecord {
  id: string;
  fromCurrency: string;
  fromAmount: number;
  toCurrency: string;
  toAmount: number;
  fee?: number;
  location?: string;
  dateTime: string;
  effectiveRate: number;
  marketRateAtTime?: number;
}

// dataUrl הוסר בכוונה: תמונת-המסמך עברה ל-IndexedDB (ר' image-store.ts),
// לפי מזהה — id כבר משמש כמפתח-החיפוש שם, אין טעם בשדה שני.
export interface DocumentEntry {
  id: string;
  kind: "insurance" | "passport" | "flight" | "hotel" | "other";
  title: string;
  createdAt: string;
}

export interface ProfileInfo {
  name: string;
  phone: string;
  email: string;
  countryCode: string;
  language: string;
  baseCurrency: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
}

// ============================== קטלוג-מטבעות ==============================

// 8 מטבעות ברירת-מחדל להצגה מהירה (תואם למה שכבר נבנה) — אך "הוספת מטבע"
// וה-pickers מסתמכים על CURRENCY_META המלא (כל המטבעות לפי ISO 4217).
export interface CurrencyMeta {
  code: string;
  name: string;
  symbol: string;
}
export const CURRENCY_CATALOG: CurrencyMeta[] = [
  { code: "ILS", name: "שקל חדש", symbol: "₪" },
  { code: "USD", name: "דולר אמריקאי", symbol: "$" },
  { code: "EUR", name: "אירו", symbol: "€" },
  { code: "THB", name: "באט תאילנדי", symbol: "฿" },
  { code: "GBP", name: "לירה שטרלינג", symbol: "£" },
  { code: "JPY", name: "ין יפני", symbol: "¥" },
  { code: "AUD", name: "דולר אוסטרלי", symbol: "A$" },
  { code: "CHF", name: "פרנק שוויצרי", symbol: "Fr" },
];
export function currencyMeta(code: string): CurrencyMeta {
  const fromCatalog = CURRENCY_CATALOG.find((c) => c.code === code);
  if (fromCatalog) return fromCatalog;
  const meta = CURRENCY_META[code];
  if (meta) return { code: meta.code, name: meta.nameHe, symbol: meta.symbol };
  return { code, name: code, symbol: code };
}
export function formatMoney(amount: number, code: string) {
  const meta = currencyMeta(code);
  return `${meta.symbol} ${amount.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
}

/** קוד-המדינה (ISO alpha-2) שהמטבע הזה הוא ברירת-המחדל שלה — לצורך הצגת
 * דגל לצד מטבע כשאין הקשר-מדינה מפורש (כרטיסי-מטבע, שערי-חליפין וכו'). */
export function primaryCountryForCurrency(currencyCode: string): CountryEntry | null {
  for (const country of Object.values(COUNTRY_BY_CODE)) {
    if (country.currencyCodes[0] === currencyCode) return country;
  }
  for (const country of Object.values(COUNTRY_BY_CODE)) {
    if (country.currencyCodes.includes(currencyCode)) return country;
  }
  return null;
}

// ============================== אחסון מקומי (משותף) ==============================

export const SK = {
  balances: "design-preview-wallet-balances-v2",
  expenses: "design-preview-wallet-expenses-v2",
  cards: "design-preview-wallet-cards-v2",
  additions: "design-preview-wallet-additions-v2",
  conversions: "design-preview-wallet-conversions-v2",
  receipts: "design-preview-wallet-receipts-v2",
  baseCcy: "design-preview-wallet-basecurrency-v2",
  budget: "design-preview-wallet-budget-v1",
  manualCountry: "design-preview-wallet-manual-country-v1",
  geoCountry: "design-preview-wallet-geo-country-v1",
  lastBackupAt: "design-preview-wallet-last-backup-v1",
  documents: "design-preview-documents-v1",
  profile: "design-preview-profile-v1",
  settings: "design-preview-settings-v1",
  customCategories: "design-preview-wallet-custom-categories-v1",
  deposits: "design-preview-wallet-deposits-v1",
  companions: "design-preview-trip-companions-v1",
  settlements: "design-preview-trip-settlements-v1",
};

// כל מפתחות ה-localStorage שבשימוש בכל design-preview (ארנק + עוד + מסמכים
// + פרופיל + הגדרות) — לשימוש "איפוס נתוני הדגמה" במסך ההגדרות.
export const ALL_DESIGN_PREVIEW_KEYS: string[] = Object.values(SK);

/** משייכת מפתח-אחסון בסיסי לטיול ספציפי — כך שכל טיול מקבל "דלי" נפרד
 * לגמרי (ארנק/מסלול/הזמנות/אריזה/מעקב), לפי בקשה מפורשת: כל טיול חדש
 * מתחיל ריק, בלי לרשת נתונים מטיול אחר. "::" לא מופיע באף מפתח קיים
 * ("design-preview-*-v1/v2") ולא באף מזהה-טיול (nextId("trip") מבוסס
 * crypto.randomUUID), כך שאין סיכון-התנגשות. */
export function tripScopedKey(baseKey: string, tripId: string): string {
  return `${baseKey}::trip-${tripId}`;
}

export function loadJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}
// מוצג פעם אחת בלבד לכל טעינת-עמוד (לא בכל כשלון-שמירה בנפרד) — אחרת כמה
// שמירות שנכשלות באותו רגע (למשל כמה useEffect שרצים יחד) היו פותחות כמה
// חלונות-alert חוסמים ברצף, שזה גרוע יותר מהבעיה שמנסים לפתור.
let storageErrorShown = false;
/** באג אמיתי שתוקן: קודם, כשל-שמירה ב-localStorage/IndexedDB נבלע בשקט
 * לגמרי — המסך הראה "נשמר בהצלחה" והמשתמש עבר הלאה, בעוד שהנתונים בפועל
 * מעולם לא נשמרו. זה בדיוק מסביר דיווח כמו "הזנתי הרבה פרטים... כל פעם זה
 * לא נשמר". פונקציה משותפת (לא רק בתוך saveJSON) כי מאז שתמונות עברו
 * ל-IndexedDB (ר' image-store.ts) יש עוד נקודת-כשל אפשרית מעבר ל-
 * localStorage, וכשל אמיתי חייב תמיד להיות מוצג מיידית וברור, לא נבלע. */
export function notifyStorageFailure(message?: string) {
  if (storageErrorShown || typeof window === "undefined") return;
  storageErrorShown = true;
  window.alert(message ?? "שמירת הנתונים נכשלה — נראה שיש בעיה באחסון של הדפדפן (למשל אין מקום פנוי). השינוי האחרון כנראה לא נשמר. נסו לרענן ולנסות שוב.");
}

/** נורה בכל כתיבה מוצלחת ל-localStorage דרך saveJSON — כדי שדפים ישנים-
 * שכבר-נטענו (למשל דף הבית, אחרי חזרה-אחורה מ"הוספת הזמנה" ש-Next.js
 * שומר כ-instance חי בלי mount מחדש ובלי אירועי-דפדפן אמיתיים) יוכלו
 * להאזין ולרענן את עצמם לפי שינוי-נתון אמיתי, לא לפי ניחוש-מתי-ה-router
 * מחליט למחזר עמוד. באג אמיתי שאומת בפרודקשן: הזמנת-טיסה חדשה (מספר-
 * טיסה/שעת-המראה) לא הופיעה בכרטיס "הטיסה שלי" בדף הבית עד רענון-דף מלא. */
export const LOCAL_DATA_CHANGED_EVENT = "design-preview-local-data-changed";

/** asDefault: הכתיבה היא השלמת ברירת-מחדל שהאפליקציה עשתה בעצמה (לא פעולת
 * משתמש) — בסנכרון לענן היא לעולם לא דורסת ערך אמיתי (ר' cloud-sync/meta.ts).
 * בלי ענן אין לה שום השפעה. */
export function saveJSON(key: string, value: unknown, options: { asDefault?: boolean } = {}) {
  try {
    const next = JSON.stringify(value);
    const prev = localStorage.getItem(key);
    localStorage.setItem(key, next);
    // חתימת-זמן לסנכרון בענן (ר' cloud-sync/meta.ts) — רק כשהערך באמת השתנה:
    // כמה מסכים שומרים מחדש את אותו ערך בכל טעינה, וחתימה על כך הייתה
    // "מנצחת" בטעות עריכה אמיתית ממכשיר אחר.
    if (prev !== next) stampLocalChange(key, false, Date.now(), { created: prev === null, asDefault: options.asDefault, value, prevValue: options.asDefault ? parseOrUndefined(prev) : undefined });
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(LOCAL_DATA_CHANGED_EVENT, { detail: { key } }));
  } catch (err) {
    console.error(`saveJSON failed for key "${key}":`, err);
    notifyStorageFailure();
  }
}

function parseOrUndefined(raw: string | null): unknown {
  if (raw == null) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

/** כתיבת מחרוזת JSON גולמית כמו שהיא (מיגרציות שמעתיקות ערך קיים) —
 * נחתמת לסנכרון בדיוק כמו saveJSON. */
export function setStoredRaw(key: string, raw: string) {
  const prev = localStorage.getItem(key);
  localStorage.setItem(key, raw);
  if (prev !== raw) stampLocalChange(key, false, Date.now(), { created: prev === null, value: prev === null ? parseOrUndefined(raw) : undefined });
}

/** מחיקת מפתח — במקום localStorage.removeItem ישיר, כדי שהמחיקה תיחתם
 * (tombstone) ותסונכרן לענן, ולא "תחזור" ממנו בסנכרון הבא. */
export function removeStoredKey(key: string) {
  if (typeof localStorage === "undefined" || localStorage.getItem(key) === null) return;
  localStorage.removeItem(key);
  stampLocalChange(key, true);
}

// ============================== שותפי-טיול והחזרים ==============================

export const COMPANION_COLORS = ["#43d6aa", "#4f8fe0", "#f5a544", "#e0699a", "#8a5adf", "#2dd4bf", "#facc15", "#ef6f61"];
/** צבע-ברירת-מחדל דטרמיניסטי לשותף שלא בחר צבע (לפי המזהה, לא רנדומלי). */
export function companionColor(companion: Pick<Companion, "id" | "color">): string {
  if (companion.color) return companion.color;
  let hash = 0;
  for (let i = 0; i < companion.id.length; i++) hash = (hash * 31 + companion.id.charCodeAt(i)) >>> 0;
  return COMPANION_COLORS[hash % COMPANION_COLORS.length]!;
}
export function loadCompanions(tripId: string): Companion[] {
  const list = loadJSON<Companion[]>(tripScopedKey(SK.companions, tripId), []);
  return Array.isArray(list) ? list : [];
}
export function saveCompanions(tripId: string, companions: Companion[]) {
  saveJSON(tripScopedKey(SK.companions, tripId), companions);
}
export function loadSettlements(tripId: string): Settlement[] {
  const list = loadJSON<Settlement[]>(tripScopedKey(SK.settlements, tripId), []);
  return Array.isArray(list) ? list : [];
}
export function saveSettlements(tripId: string, settlements: Settlement[]) {
  saveJSON(tripScopedKey(SK.settlements, tripId), settlements);
}

// התאריך המקומי של המכשיר (לא UTC): אחרת בישראל בין חצות ל-02:00/03:00
// "היום" היה עדיין אתמול, ובאמריקה בערב כבר מחר — בעוד ש-nowTime() ושעות
// ההזמנות הם לפי השעון המקומי.
export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
export const nowTime = () => new Date().toTimeString().slice(0, 5);

/** סדר-ברירת-מחדל לרשימות-בחירת-מטבע בהקשרי תשלום/הוצאה/המרה: המטבע
 * המקומי של יעד הטיול קודם (זה שבו כנראה משלמים בפועל), אחריו דולר/אירו/
 * שקל תמיד, ואז שאר המטבעות לפי סדר א'-ב' — לפי בקשה מפורשת. */
export function defaultCurrencyPriority(localCurrencyCode?: string | null): string[] {
  const order = [localCurrencyCode, "USD", "EUR", "ILS"].filter((c): c is string => !!c);
  return Array.from(new Set(order));
}

/** קטגוריות מותאמות-אישית שנוספו פעם — לדוגמה "מסאז'" — נשמרות כאן כדי
 * שיהיו זמינות לבחירה בפעם הבאה, לא רק בהוצאה שבה הן נוצרו. */
export function loadCustomCategories(): Category[] {
  return loadJSON<Category[]>(SK.customCategories, []);
}
export function addCustomCategory(name: Category): Category[] {
  const trimmed = name.trim();
  if (!trimmed) return loadCustomCategories();
  const existing = loadCustomCategories();
  if (BUILTIN_CATEGORIES.includes(trimmed) || existing.includes(trimmed)) return existing;
  const next = [...existing, trimmed];
  saveJSON(SK.customCategories, next);
  return next;
}
export function allCategories(): Category[] {
  return [...BUILTIN_CATEGORIES, ...loadCustomCategories()];
}

const CATEGORY_COLOR_PALETTE = ["#4f8fe0", "#43d6aa", "#f5a544", "#8a5adf", "#e0699a", "#e0524a", "#34D399", "#f472b6", "#60a5fa", "#fbbf24"];
/** צבע לקטגוריה — קבוע לפי השם עבור 6 הקטגוריות המובנות (כדי לא לשנות
 * את הצבעים הקיימים שכבר מוכרים למשתמש), ונגזר-דטרמיניסטית (לא רנדומלי
 * מחדש בכל רינדור) עבור כל קטגוריה מותאמת-אישית. */
export function categoryColor(category: Category, builtin: Record<string, string>): string {
  if (builtin[category]) return builtin[category]!;
  let hash = 0;
  for (let i = 0; i < category.length; i++) hash = (hash * 31 + category.charCodeAt(i)) >>> 0;
  return CATEGORY_COLOR_PALETTE[hash % CATEGORY_COLOR_PALETTE.length]!;
}

// לפי בקשה מפורשת: אין יותר יתרות/כרטיסים/הוצאות-דמו שמופיעים מעצמם.
// ארנק חדש (או אחרי איפוס) מתחיל ריק לגמרי — המשתמש מוסיף בעצמו את מה
// שבאמת יש לו. הקבועים נשארים ריקים בכוונה (לא נמחקים) כי loadJSON(key,
// INITIAL_X) עדיין משתמש בהם כברירת-המחדל כש-המפתח חסר.
export const INITIAL_BALANCES: CurrencyBalance[] = [];
export const INITIAL_CARDS: CreditCardInfo[] = [];
export const INITIAL_EXPENSES: Expense[] = [];

// עודכן מ-counter פשוט במשתנה-מודול ל-crypto.randomUUID(): ה-counter
// התאפס בכל טעינת-דף (משתנה בזיכרון בלבד, לא נשמר), ולכן הפקה חוזרת של
// אותו מזהה (למשל "tx-1001") אחרי כל reload — התנגשות אמיתית שגרמה
// לעריכת רשומה אחת לדרוס בטעות כמה רשומות-ישנות ששיתפו איתה אותו מזהה
// (ר' דיווח: "עריכת הוצאה אחת שינתה כמה הוצאות אחרות"). UUID לא מתנגש לעולם.
export function nextId(prefix: string) {
  return `${prefix}-${crypto.randomUUID()}`;
}

// דחיסת-תמונה בצד-לקוח (Canvas, בלי ספרייה חדשה).
export function compressImageFile(file: File, maxDim = 1000, quality = 0.72): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const scale = maxDim / Math.max(width, height);
          width = Math.round(width * scale);
          height = Math.round(height * scale);
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("no canvas context"));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.onerror = () => reject(new Error("image load failed"));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error("file read failed"));
    reader.readAsDataURL(file);
  });
}

// ============================== גיבוי / שחזור / דוח (משותף) ==============================

export interface TripBudget {
  amount: number;
  currency: string;
}

export interface WalletState {
  balances: CurrencyBalance[];
  expenses: Expense[];
  cards: CreditCardInfo[];
  additions: MoneyAddition[];
  conversions: ConversionRecord[];
  receipts: Record<string, string>;
  baseCurrency: string;
  budget: TripBudget | null;
  /** אופציונליים — גיבויים ישנים לא כוללים אותם. */
  companions?: Companion[];
  settlements?: Settlement[];
  /** פיקדונות — בלעדיהם שחזור היה מחזיר את היתרה (שכבר כוללת את הפיקדון)
   * בלי הפיקדון עצמו, ונוצר פער לא מוסבר. */
  deposits?: Deposit[];
}

export function buildBackupBlob(state: WalletState): Blob {
  const payload = { version: 2, ...state, exportedAt: new Date().toISOString() };
  return new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function parseBackupJSON(raw: string): WalletState | null {
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.balances) || !Array.isArray(parsed.expenses)) return null;
    return {
      balances: parsed.balances,
      expenses: parsed.expenses,
      cards: Array.isArray(parsed.cards) ? parsed.cards : [],
      additions: Array.isArray(parsed.additions) ? parsed.additions : [],
      conversions: Array.isArray(parsed.conversions) ? parsed.conversions : [],
      receipts: parsed.receipts && typeof parsed.receipts === "object" ? parsed.receipts : {},
      baseCurrency: typeof parsed.baseCurrency === "string" ? parsed.baseCurrency : "ILS",
      budget: parsed.budget && typeof parsed.budget.amount === "number" && typeof parsed.budget.currency === "string" ? parsed.budget : null,
      companions: Array.isArray(parsed.companions) ? parsed.companions : undefined,
      settlements: Array.isArray(parsed.settlements) ? parsed.settlements : undefined,
      deposits: Array.isArray(parsed.deposits) ? parsed.deposits : undefined,
    };
  } catch {
    return null;
  }
}

/** "סכום" = סכום ההוצאה המלא; "החלק שלי" = myShareOf (ר' split-logic.ts);
 * "שילם/ה" = מי ששילם בפועל (שתי העמודות נוספו בסוף, כדי לא להזיז עמודות קיימות). companions אופציונלי — בלעדיו שם-שותף מוצג
 * כ"שותף". */
export function buildExpenseReportCSV(expenses: Expense[], cards: CreditCardInfo[], companions: Companion[] = []): string {
  const rows = [["תאריך", "שעה", "כותרת", "קטגוריה", "מטבע", "סכום", "טיפ", "אמצעי תשלום", "כרטיס", "בית עסק", "החלק שלי", "שילם/ה"]];
  for (const e of expenses) {
    const payer = payerOf(e);
    const paidByMe = payer === ME_ID;
    const card = paidByMe ? cards.find((c) => c.id === e.cardId) : undefined;
    const payerName = paidByMe ? "אני" : companions.find((c) => c.id === payer)?.name ?? "שותף";
    rows.push([e.date, e.time ?? "", e.title, e.category, e.currency, String(e.amount), e.tipAmount ? String(e.tipAmount) : "", paidByMe ? PAYMENT_METHOD_LABEL[e.paymentMethod] : "", card ? `${card.nickname} (${card.last4})` : "", e.merchant ?? "", String(myShareOf(e)), payerName]);
  }
  return rows.map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(",")).join("\n");
}

/** קורא ישירות מ-localStorage בלי React state — בשימוש ממסך "עוד" (שאינו
 * מחזיק state חי של הארנק) להצגת "תאריך גיבוי אחרון" ולבניית גיבוי/דוח.
 * מקבל tripId מפורש (לא קורא currentScopeTripId בעצמו) כדי לא ליצור מעגל-
 * ייבוא בין wallet-data.ts ל-trips-data.ts — הקורא (BackupSection) מחשב
 * את הטיול-הנוכחי ומעביר אותו. אסינכרונית (לא הייתה קודם): תמונות-הקבלות
 * עברו ל-IndexedDB (ר' image-store.ts) — כדי שקובץ-הגיבוי הכולל ימשיך
 * להכיל אותן inline בדיוק כמו קודם (בלי לשנות את פורמט-הקובץ שהמשתמש
 * מכיר), צריך לאסוף אותן בנפרד מ-IndexedDB לפי receiptId מתוך ההוצאות. */
export async function readWalletStateFromStorage(tripId: string): Promise<WalletState> {
  const expenses = loadJSON(tripScopedKey(SK.expenses, tripId), INITIAL_EXPENSES);
  const receipts: Record<string, string> = {};
  for (const e of expenses) {
    if (!e.receiptId) continue;
    const url = await getImage(e.receiptId);
    if (url) receipts[e.receiptId] = url;
  }
  return {
    balances: loadJSON(tripScopedKey(SK.balances, tripId), INITIAL_BALANCES),
    expenses,
    cards: loadJSON(tripScopedKey(SK.cards, tripId), INITIAL_CARDS),
    additions: loadJSON(tripScopedKey(SK.additions, tripId), []),
    conversions: loadJSON(tripScopedKey(SK.conversions, tripId), []),
    receipts,
    baseCurrency: loadJSON(tripScopedKey(SK.baseCcy, tripId), "ILS"),
    budget: loadJSON<TripBudget | null>(tripScopedKey(SK.budget, tripId), null),
    companions: loadCompanions(tripId),
    settlements: loadSettlements(tripId),
    deposits: loadJSON<Deposit[]>(tripScopedKey(SK.deposits, tripId), []),
  };
}
export async function writeWalletStateToStorage(state: WalletState, tripId: string): Promise<void> {
  saveJSON(tripScopedKey(SK.balances, tripId), state.balances);
  saveJSON(tripScopedKey(SK.expenses, tripId), state.expenses);
  saveJSON(tripScopedKey(SK.cards, tripId), state.cards);
  saveJSON(tripScopedKey(SK.additions, tripId), state.additions);
  saveJSON(tripScopedKey(SK.conversions, tripId), state.conversions);
  for (const [id, dataUrl] of Object.entries(state.receipts)) {
    try {
      await putImage(id, dataUrl);
    } catch (err) {
      console.error(`writeWalletStateToStorage: putImage failed for receipt "${id}":`, err);
      notifyStorageFailure();
    }
  }
  saveJSON(tripScopedKey(SK.baseCcy, tripId), state.baseCurrency);
  saveJSON(tripScopedKey(SK.budget, tripId), state.budget);
  // רק אם הגיבוי כולל אותם — שחזור גיבוי ישן לא מוחק שותפים/החזרים קיימים.
  if (state.companions) saveCompanions(tripId, state.companions);
  if (state.settlements) saveSettlements(tripId, state.settlements);
  if (state.deposits) saveJSON(tripScopedKey(SK.deposits, tripId), state.deposits);
}

// ============================== מטבע מקומי — זיהוי אוטומטי ==============================

// יעדי-הטיול לפי סדר (תואם בדיוק ל-STOPS ב-route/page.tsx) + קוד-המדינה
// שלהם — משמש היום רק לגזירת תאריכי-ההתחלה/סיום של טיול-הדמו הקבוע
// JAPAN_TRIP ב-trips-data.ts (טוקיו→קיוטו→אוסקה→הירושימה→טוקיו,
// 15/06/2025-28/06/2025, לפי רשימת-היעדים במסך "שינוי סדר היעדים").
// **לא** משמש יותר לזיהוי "מטבע מקומי" — זה עבר ל-activeTrip() האמיתי
// ב-trips-data.ts (ר' התיעוד ב-resolveLocalCurrency למטה), כי הנתון הזה
// קבוע-לתאריך ולא מתעדכן לטיולים אמיתיים שהמשתמש יוצר.
interface TripStopCountry {
  city: string;
  countryCode: string;
  firstDay: string;
}
export const TRIP_STOP_COUNTRIES: TripStopCountry[] = [
  { city: "טוקיו", countryCode: "JP", firstDay: "2025-06-15" },
  { city: "קיוטו", countryCode: "JP", firstDay: "2025-06-18" },
  { city: "אוסקה", countryCode: "JP", firstDay: "2025-06-21" },
  { city: "הירושימה", countryCode: "JP", firstDay: "2025-06-23" },
  { city: "טוקיו", countryCode: "JP", firstDay: "2025-06-26" },
];
export const TRIP_LAST_DAY = "2025-06-28";

export interface LocalCurrencyResolution {
  currencyCode: string;
  countryCode: string | null;
  source: "manual" | "trip" | "geo" | "default";
  sourceLabel: string;
}

/**
 * קובע את "המטבע המקומי" הנוכחי לפי סדר-העדיפות המבוקש: (1) מדינה שנבחרה
 * ידנית תמיד גוברת — זו "האפשרות לשנות ידנית" המפורשת; (2) אחרת, יעד-הטיול
 * הפעיל **האמיתי** (מועבר ע"י הקורא — ר' `tripCountryCode`, שמחושב דרך
 * `activeTrip()` ב-`trips-data.ts`, לא דרך `activeDestinationCountry`
 * המבוסס על נתון-דמו קבוע-לתאריך שאינו קשור לטיול האמיתי של המשתמש);
 * (3) אחרת, מיקום-מכשיר שזוהה (geolocation); (4) אחרת, מטבע-הבסיס של
 * המשתמש. מעולם לא נוגע ביתרות/היסטוריה — קובע רק תצוגה.
 */
export function resolveLocalCurrency(opts: { manualCountryCode: string | null; geoCountryCode: string | null; baseCurrency: string; tripCountryCode?: string | null }): LocalCurrencyResolution {
  if (opts.manualCountryCode) {
    const country = COUNTRY_BY_CODE[opts.manualCountryCode];
    if (country) return { currencyCode: country.currencyCodes[0]!, countryCode: country.code, source: "manual", sourceLabel: "נבחר ידנית" };
  }
  if (opts.tripCountryCode) {
    const country = COUNTRY_BY_CODE[opts.tripCountryCode];
    if (country) return { currencyCode: country.currencyCodes[0]!, countryCode: country.code, source: "trip", sourceLabel: "לפי יעד הטיול הפעיל" };
  }
  if (opts.geoCountryCode) {
    const country = COUNTRY_BY_CODE[opts.geoCountryCode];
    if (country) return { currencyCode: country.currencyCodes[0]!, countryCode: country.code, source: "geo", sourceLabel: "לפי מיקום המכשיר" };
  }
  return { currencyCode: opts.baseCurrency, countryCode: primaryCountryForCurrency(opts.baseCurrency)?.code ?? null, source: "default", sourceLabel: "ברירת המחדל שלך" };
}

// ============================== השפעת-תנועות על יתרות-הארנק ==============================
// פונקציות טהורות (בלי React/localStorage) — מקור-אמת יחיד לשאלה "כמה
// התנועה הזו מזיזה את היתרה/ה-spent של כל מטבע", כך שהוספה, עריכה (ביטול
// ההשפעה הישנה + החלת החדשה), מחיקה ו"בטל" משתמשים באותו חישוב בדיוק.
// יתרות/כרטיסים = מה ששילמתי בפועל (isPaidByMe) — הוצאה ששילם שותף לא נוגעת בהן.

export interface BalanceDelta {
  code: string;
  /** שינוי ביתרה הזמינה (מזומן) במטבע. */
  balance: number;
  /** שינוי ב"הוצאתי" במטבע. */
  spent: number;
}

/** sign=1: ההוצאה יורדת מהמזומן (ונספרת כ-spent) / נספרת על האשראי (spent בלבד);
 * sign=-1: ביטול אותה השפעה. הוצאה ששילם שותף — אין השפעה. */
export function expenseBalanceDeltas(e: Pick<Expense, "currency" | "amount" | "paymentMethod" | "paidBy">, sign: 1 | -1 = 1): BalanceDelta[] {
  if (!isPaidByMe(e) || !e.amount) return [];
  if (e.paymentMethod !== "credit") return [{ code: e.currency, balance: -sign * e.amount, spent: sign * e.amount }];
  return [{ code: e.currency, balance: 0, spent: sign * e.amount }];
}

/** פיקדון ממתין: מזומן יורד מהיתרה (לא spent), אשראי נספר כ-spent. פיקדון
 * שכבר הוחזר — ההשפעה כבר בוטלה, ולכן אין השפעה. */
export function depositBalanceDeltas(d: Pick<Deposit, "currency" | "amount" | "paymentMethod" | "status">, sign: 1 | -1 = 1): BalanceDelta[] {
  if (d.status !== "pending" || !d.amount) return [];
  if (d.paymentMethod !== "credit") return [{ code: d.currency, balance: -sign * d.amount, spent: 0 }];
  return [{ code: d.currency, balance: 0, spent: sign * d.amount }];
}

export function conversionBalanceDeltas(c: Pick<ConversionRecord, "fromCurrency" | "fromAmount" | "toCurrency" | "toAmount">, sign: 1 | -1 = 1): BalanceDelta[] {
  return mergeBalanceDeltas([
    { code: c.fromCurrency, balance: -sign * c.fromAmount, spent: 0 },
    { code: c.toCurrency, balance: sign * c.toAmount, spent: 0 },
  ]);
}

/** החזר בין שותפים משפיע על יתרת-המזומן שלי רק אם נרשם עם walletAdjusted
 * ורק כשאני צד בו: שילמתי = יורד, קיבלתי = עולה. לא נוגע ב-spent (ההחזר
 * אינו הוצאה — החלק שלי כבר נספר בהוצאה עצמה). */
export function settlementBalanceDeltas(s: Pick<Settlement, "fromId" | "toId" | "amount" | "currency" | "walletAdjusted">, sign: 1 | -1 = 1): BalanceDelta[] {
  if (!s.walletAdjusted || !s.amount || s.fromId === s.toId) return [];
  if (s.fromId === ME_ID) return [{ code: s.currency, balance: -sign * s.amount, spent: 0 }];
  if (s.toId === ME_ID) return [{ code: s.currency, balance: sign * s.amount, spent: 0 }];
  return [];
}

const DELTA_EPSILON = 1e-9;

/** מאחד שינויים לפי מטבע ומשמיט שינויים אפסיים. */
export function mergeBalanceDeltas(deltas: BalanceDelta[]): BalanceDelta[] {
  const byCode = new Map<string, BalanceDelta>();
  for (const d of deltas) {
    const cur = byCode.get(d.code) ?? { code: d.code, balance: 0, spent: 0 };
    byCode.set(d.code, { code: d.code, balance: cur.balance + d.balance, spent: cur.spent + d.spent });
  }
  return [...byCode.values()].filter((d) => Math.abs(d.balance) > DELTA_EPSILON || Math.abs(d.spent) > DELTA_EPSILON);
}

/** עריכה = ביטול ההשפעה הקודמת והחלת החדשה, מאוחדים לשינוי-נטו אחד. */
export function editBalanceDeltas(previous: BalanceDelta[], next: BalanceDelta[]): BalanceDelta[] {
  return mergeBalanceDeltas([...previous.map((d) => ({ code: d.code, balance: -d.balance, spent: -d.spent })), ...next]);
}

/** מחילה שינויים על רשימת-היתרות (בלי לשנות את המקור). מטבע חסר נוסף
 * לסוף הרשימה; spent לעולם לא יורד מתחת ל-0. */
export function applyBalanceDeltas(balances: CurrencyBalance[], deltas: BalanceDelta[], date: string): CurrencyBalance[] {
  const merged = mergeBalanceDeltas(deltas);
  if (merged.length === 0) return balances;
  const arr = [...balances];
  for (const d of merged) {
    const idx = arr.findIndex((b) => b.code === d.code);
    if (idx === -1) {
      arr.push({ code: d.code, balance: d.balance, spent: Math.max(0, d.spent), lastUpdated: date });
      continue;
    }
    const b = arr[idx]!;
    arr[idx] = { ...b, balance: b.balance + d.balance, spent: Math.max(0, b.spent + d.spent), lastUpdated: date };
  }
  return arr;
}

// ============================== עלות-מלון ללילה ==============================

/** לילות בין צ'ק-אין לצ'ק-אאוט (תאריכי ISO), 0 כשחסר/לא תקין. */
export function nightsBetween(checkIn: string, checkOut: string | undefined): number {
  if (!checkIn || !checkOut) return 0;
  const a = Date.parse(`${checkIn}T00:00:00Z`);
  const b = Date.parse(`${checkOut}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.max(0, Math.round((b - a) / 86400000));
}

/**
 * לילות-המלון שמכוסים בהוצאות-מלון המקושרות להזמנה (Expense.bookingId) —
 * לפי צ'ק-אין/צ'ק-אאוט של ההזמנה עצמה, לא לפי אורך הטיול כולו. כל הזמנה
 * נספרת פעם אחת גם אם יש לה כמה הוצאות. הוצאות-מלון בלי הזמנה מקושרת לא
 * נכללות (אין להן מספר לילות ידוע).
 */
export function hotelNightsFromBookings(
  expenses: Pick<Expense, "category" | "bookingId">[],
  bookings: { id: string; category: string; checkIn: string; checkOut?: string; status?: string }[],
): { nights: number; bookingIds: Set<string> } {
  const bookingIds = new Set<string>();
  let nights = 0;
  for (const e of expenses) {
    if (e.category !== "מלון" || !e.bookingId || bookingIds.has(e.bookingId)) continue;
    const b = bookings.find((x) => x.id === e.bookingId);
    if (!b || b.category !== "hotel" || b.status === "cancelled") continue;
    const n = nightsBetween(b.checkIn, b.checkOut);
    if (n <= 0) continue;
    bookingIds.add(b.id);
    nights += n;
  }
  return { nights, bookingIds };
}

// ============================== קלט סכומים ==============================

/**
 * ממיר טקסט שהמשתמש הקליד בשדה-סכום למספר — במקום Number()/type="number":
 * שדה type="number" מחזיר "" על "1,5" (פסיק עשרוני, נפוץ במקלדות אירופיות)
 * וזה נשמר בשקט כ-0. כללים:
 * - רווחים/גרש (1 000 / 1'000) מוסרים.
 * - פסיק ונקודה יחד ("1,234.5") — הפסיק הוא מפריד-אלפים.
 * - פסיקים בקבוצות של 3 בלבד ("1,500", "12,345,678") — מפריד-אלפים
 *   (המוסכמה בישראל). כל פסיק אחר ("1,5", "12,75") — נקודה עשרונית.
 * - ריק או לא-חוקי → NaN (לא 0!), כך שבדיקות "> 0" / "isFinite" נכשלות כמו
 *   שצריך. מספר שהועבר כמו-שהוא מוחזר כמו-שהוא.
 */
export function parseAmountInput(input: string | number | null | undefined): number {
  if (typeof input === "number") return input;
  if (input == null) return NaN;
  let t = String(input).trim().replace(/[\s\u00a0\u202f']/g, "");
  if (!t) return NaN;
  if (t.includes(",") && t.includes(".")) t = t.replace(/,/g, "");
  else if (/^-?\d{1,3}(,\d{3})+$/.test(t)) t = t.replace(/,/g, "");
  else if ((t.match(/,/g) ?? []).length === 1) t = t.replace(",", ".");
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(t)) return NaN;
  return Number(t);
}
