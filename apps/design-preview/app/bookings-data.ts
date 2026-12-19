import { loadJSON, saveJSON, nextId, tripScopedKey, formatMoney, type PaymentMethod, type Expense } from "./wallet-data";
import { currentScopeTripId } from "./trips-data";
import { scaleSplitAmounts } from "./split-logic";

/**
 * הזמנות (מלונות/טיסות/תחבורה/רכבים/אטרקציות) למסכי "ההזמנות שלי" ו"פרטי
 * הזמנה" — נשמר ב-localStorage בלבד, מוזן ידנית ע"י המשתמש (אין באפליקציה
 * הזו שום שירות-הזמנות חי לחבר אליו). מתחיל ריק, בלי נתוני-דמו. תלוי-טיול
 * (ר' currentScopeTripId ב-trips-data.ts) — כל טיול מתחיל עם רשימת-הזמנות
 * נפרדת ומלאה משלו.
 */
export type BookingCategory = "hotel" | "flight" | "transport" | "car" | "attraction";

/** סוג-הרכב שהוזמן להסעה (category "transport" בלבד) — לפי בקשה מפורשת:
 * "שיהיה לי בחירה איזה סוג רכב הזמנתי". כל סוג מקבל תמונה אמיתית משלו
 * בדף הבית (ר' VEHICLE_PHOTO ב-mobile-home-mock.tsx). */
export type VehicleType = "taxi" | "van" | "suv" | "premium";

/** סטטוס-טיסה (category "flight" בלבד) — מוזן/מעודכן **ידנית** ע"י
 * המשתמש, לא חיבור-חי לשירות-מעקב-טיסות אמיתי (הוחלט במפורש: חיבור כזה
 * דורש שירות חיצוני עם מפתח-API, בדיוק כמו שאר האינטגרציות בהדגמה הזו
 * שלא קיימות — ר' התיעוד בראש הקובץ). */
export type FlightStatus = "on_time" | "delayed" | "boarding" | "landed" | "cancelled";
export const FLIGHT_STATUS_LABEL: Record<FlightStatus, string> = {
  on_time: "בזמן",
  delayed: "מתעכבת",
  boarding: "עלייה למטוס",
  landed: "נחתה",
  cancelled: "בוטלה",
};

export interface Booking {
  id: string;
  category: BookingCategory;
  title: string;
  confirmationNumber: string;
  status: "confirmed" | "pending" | "cancelled";
  checkIn: string;
  checkOut?: string;
  address?: string;
  guests?: number;
  totalPrice?: string;
  phone?: string;
  vehicleType?: VehicleType;
  /** שעת-איסוף אמיתית (HH:MM), category "transport" בלבד — מזינים אותה
   * כדי לקבל טיימר-אמיתי בדף הבית במקום ספירה-לאחור ברמת-יום בלבד. */
  pickupTime?: string;
  /** הזמנה הלוך-חזור (category "transport" בלבד) — לפי בקשה מפורשת:
   * "יש מצב שאנחנו מזמינים הלוך וחזור כבר באותה הזמנה". כשמופעל, checkOut
   * הוא תאריך-החזרה ו-returnPickupTime שעת-האיסוף שלה; דף הבית מציג תמיד
   * את הרגל הבאה-בזמן שעוד לא עברה (הלוך או חזור), לא רק את ההלוך. */
  isRoundTrip?: boolean;
  returnPickupTime?: string;
  /** מספר-טיסה, שעת-המראה (HH:MM) וסטטוס — category "flight" בלבד. */
  flightNumber?: string;
  departTime?: string;
  flightStatus?: FlightStatus;
  /** מחיר-מלון אמיתי (category "hotel" בלבד) — נפרד מ-totalPrice הכללי
   * (מחרוזת חופשית, כל הקטגוריות) כי זה חייב להיות סכום+מטבע+אמצעי-תשלום
   * אמיתיים כדי שיהיה אפשר לרשום אותו אוטומטית כהוצאה אמיתית בארנק (ר'
   * bookings/new ו-bookings/[id] — סנכרון עם Expense.bookingId). לפי בקשה
   * מפורשת: "לא משנה אם ארשום את זה בהוצאה או במלון, זה יכנס כהוצאה". */
  hotelPriceAmount?: number;
  hotelPriceCurrency?: string;
  hotelPriceMethod?: PaymentMethod;
  /** החזר שהתקבל בביטול (status "cancelled"), במטבע hotelPriceCurrency. לפי
   * החלטת בעל האפליקציה (2026-12-19): בביטול שואלים אם התקבל החזר וכמה, ועלות
   * הטיול יורדת בהתאם — הוצאת-המלון המקושרת = מחיר פחות ההחזר (0 = נמחקת).
   * חסר בהזמנה מבוטלת = לא התקבל החזר (ההוצאה נשארת במלואה). */
  refundAmount?: number;
}

/** העלות בפועל של הזמנת מלון: המחיר, ובהזמנה מבוטלת — המחיר פחות ההחזר. */
export function hotelEffectiveCost(booking: Pick<Booking, "status" | "hotelPriceAmount" | "refundAmount">): number {
  const price = booking.hotelPriceAmount ?? 0;
  if (booking.status !== "cancelled" || !booking.refundAmount) return price;
  return Math.max(0, Math.round((price - booking.refundAmount) * 100) / 100);
}

export const CATEGORY_LABEL: Record<BookingCategory, string> = {
  hotel: "מלונות",
  flight: "טיסות",
  transport: "תחבורה",
  car: "רכבים",
  attraction: "אטרקציות",
};

// ---- כללי תאריכים לפי קטגוריה (משותף ליצירה ולעריכה של הזמנה) ----
// מלון: תאריך-סיום חובה (מכסה לילות). הסעה הלוך-חזור: תאריך-חזרה חובה.
// רכב: תאריך-החזרה לא חובה. טיסה / הסעה בכיוון אחד / אטרקציה: אין תאריך-
// סיום בכלל — השדה מוסתר ולא נשמר (קודם נשמר checkOut שהמשתמש לא הזין,
// ברירת-המחדל של "מלון", ואטרקציה קיבלה checkIn == checkOut).

export type EndDateMode = "required" | "optional" | "none";

export function bookingEndDateMode(category: BookingCategory, isRoundTrip: boolean): EndDateMode {
  if (category === "hotel") return "required";
  if (category === "transport") return isRoundTrip ? "required" : "none";
  if (category === "car") return "optional";
  return "none";
}

export const BOOKING_START_DATE_LABEL: Record<BookingCategory, string> = {
  hotel: "תאריך הגעה",
  flight: "תאריך הטיסה",
  transport: "תאריך הנסיעה",
  car: "תאריך איסוף הרכב",
  attraction: "תאריך",
};

/** מצב תאריך-הסיום בטופס *עריכה*: כמו ביצירה, אבל הזמנה קיימת שכבר נשמר לה
 * תאריך-סיום (למשל כרטיס רב-יומי לאטרקציה מלפני כללי-הקטגוריה) לא מאבדת
 * אותו בשקט בכל עריכה — השדה מוצג כ"לא חובה" ונשמר. היוצא-מן-הכלל היחיד:
 * הסעה שהייתה הלוך-חזור והמשתמש כיבה את ההלוך-חזור — אז תאריך-החזרה נמחק. */
export function bookingEditEndDateMode(original: Pick<Booking, "category" | "isRoundTrip" | "checkOut">, isRoundTrip: boolean): EndDateMode {
  const mode = bookingEndDateMode(original.category, isRoundTrip);
  if (mode !== "none" || !original.checkOut) return mode;
  const roundTripTurnedOff = original.category === "transport" && !!original.isRoundTrip && !isRoundTrip;
  return roundTripTurnedOff ? "none" : "optional";
}

/** תווית שדה תאריך-הסיום; null כשאין לקטגוריה תאריך-סיום. */
export function bookingEndDateLabel(category: BookingCategory, isRoundTrip: boolean, mode: EndDateMode = bookingEndDateMode(category, isRoundTrip)): string | null {
  if (mode === "none") return null;
  if (category === "hotel") return "עד תאריך (מכסה את כל הלילות שביניהם)";
  if (category === "transport" && isRoundTrip) return "תאריך החזרה";
  if (category === "car") return "תאריך החזרת הרכב (לא חובה)";
  return "תאריך סיום (לא חובה)";
}

/** הודעת-שגיאה (עברית) לתאריכי ההזמנה, או null כשתקינים. */
export function bookingDatesError(category: BookingCategory, isRoundTrip: boolean, checkIn: string, checkOut: string, mode: EndDateMode = bookingEndDateMode(category, isRoundTrip)): string | null {
  if (!checkIn) return "יש לבחור תאריך";
  if (mode === "none") return null;
  if (mode === "required" && !checkOut) return category === "hotel" ? "יש לבחור עד איזה תאריך המלון מוזמן" : "יש לבחור תאריך חזרה להזמנה הלוך-חזור";
  // מלון: לפחות לילה אחד — checkOut == checkIn היה נשמר כהזמנה של 0 לילות.
  if (category === "hotel" && checkOut && checkOut <= checkIn) return "תאריך העזיבה מהמלון חייב להיות לפחות לילה אחד אחרי תאריך ההגעה";
  if (checkOut && checkOut < checkIn) return "תאריך הסיום חייב להיות אחרי תאריך ההתחלה";
  return null;
}

/** ה-checkOut שנשמר בפועל: רק כשהמצב (קטגוריה / עריכה) משתמש בו. */
export function bookingCheckOutToSave(category: BookingCategory, isRoundTrip: boolean, checkOut: string, mode: EndDateMode = bookingEndDateMode(category, isRoundTrip)): string | undefined {
  return mode !== "none" && checkOut ? checkOut : undefined;
}

const SK_BOOKINGS = "design-preview-bookings-v1";

export function loadBookings(): Booking[] {
  return loadJSON<Booking[]>(tripScopedKey(SK_BOOKINGS, currentScopeTripId()), []);
}
function saveBookings(bookings: Booking[]) {
  saveJSON(tripScopedKey(SK_BOOKINGS, currentScopeTripId()), bookings);
}
export function findBooking(id: string): Booking | null {
  return loadBookings().find((b) => b.id === id) ?? null;
}
export function createBooking(patch: Omit<Booking, "id">): Booking {
  const booking: Booking = { id: nextId("bk"), ...patch };
  saveBookings([booking, ...loadBookings()]);
  return booking;
}
/** מעדכן הזמנה קיימת (למשל ביטול) — לפני כן לא הייתה שום דרך לבטל הזמנה
 * בפועל, כפתור "ביטול הזמנה" רק ניווט אחורה בלי לשנות כלום. */
export function updateBooking(id: string, patch: Partial<Omit<Booking, "id">>): Booking | null {
  const bookings = loadBookings();
  const idx = bookings.findIndex((b) => b.id === id);
  if (idx === -1) return null;
  const updated = { ...bookings[idx]!, ...patch };
  const arr = [...bookings];
  arr[idx] = updated;
  saveBookings(arr);
  return updated;
}
/** מוחקת הזמנה לצמיתות — שונה מ"ביטול" (updateBooking עם status: "cancelled")
 * שרק מסמן את ההזמנה כמבוטלת אך משאיר אותה ברשימה. */
export function deleteBooking(id: string) {
  saveBookings(loadBookings().filter((b) => b.id !== id));
}
export function bookingsByCategory(): Record<BookingCategory, Booking[]> {
  const all = loadBookings();
  const result: Record<BookingCategory, Booking[]> = { hotel: [], flight: [], transport: [], car: [], attraction: [] };
  for (const b of all) result[b.category].push(b);
  return result;
}

/** מסנכרן את ההוצאה המקושרת (Expense.bookingId) עם מחיר-המלון של ההזמנה —
 * לפי בקשה מפורשת: "לא משנה אם ארשום את זה ישירות בהוצאה או בתאריך של
 * מלון, זה יכנס כהוצאה" (לא כפול). נקרא מ-bookings/new ומ-bookings/[id],
 * ששניהם כבר מחזיקים useWalletStore() משלהם — מקבל את הפעולות/המצב שלו
 * כפרמטרים (לא מייבא את ה-hook כאן, כדי לא ליצור תלות מעגלית/כפולה).
 * מחיר ריק/0 מוחק את ההוצאה המקושרת אם קיימת (המשתמש הסיר את המחיר).
 */
export function syncHotelExpense(
  booking: Booking,
  expenses: Expense[],
  saveExpense: (patch: Omit<Expense, "id">, receiptDataUrl: null, existingId?: string) => void,
  deleteExpense: (id: string) => void,
) {
  const linked = expenses.find((e) => e.bookingId === booking.id);
  const hasPrice = booking.category === "hotel" && (booking.hotelPriceAmount ?? 0) > 0 && !!booking.hotelPriceCurrency;
  if (!hasPrice) {
    if (linked) deleteExpense(linked.id);
    return;
  }
  // הזמנה מבוטלת: מעדכנים רק הוצאה קיימת. אם המשתמש מחק אותה בכוונה (למשל רשם
  // את התשלום ידנית), הביטול לא יוצר אותה מחדש — אחרת המלון נספר פעמיים.
  if (booking.status === "cancelled" && !linked) return;
  // בהחזר מלא העלות 0 — ההוצאה נשארת (בסכום 0, מסומנת "בוטל — הוחזרו") ולא
  // נמחקת: כך נשמרים מי שילם, החלוקה, הכרטיס, ההערות והקבלה, ועדכון ההחזר
  // בהמשך מחזיר אותה בדיוק כפי שהייתה.
  const cost = hotelEffectiveCost(booking);
  saveExpense(
    {
      title:
        booking.status === "cancelled"
          ? `${booking.title} (בוטל — ${booking.refundAmount ? `הוחזרו ${formatMoney(booking.refundAmount, booking.hotelPriceCurrency!)}` : "ללא החזר"})`
          : booking.title,
      category: "מלון",
      currency: booking.hotelPriceCurrency!,
      amount: cost,
      date: booking.checkIn,
      paymentMethod: booking.hotelPriceMethod ?? "cash",
      bookingId: booking.id,
      // שדות-החלוקה עצמם נשמרים (saveExpense ממזג) — אבל חלוקה מותאמת חייבת
      // לעקוב אחרי שינוי-מחיר, אחרת היא לא מסתכמת יותר והוצאת-המלון נעלמת
      // בשקט מ"מי חייב למי". מתאימים אותה יחסית, מדויק לסנט.
      ...(linked && linked.splitMode === "custom" && linked.splitAmounts && linked.splitWith && linked.amount !== cost
        ? { splitAmounts: scaleSplitAmounts(linked.splitAmounts, linked.splitWith, cost) }
        : {}),
    },
    null,
    linked?.id,
  );
}
