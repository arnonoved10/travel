"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { getDemoCurrencyRatesAction, type DemoCurrencyResult } from "./actions";
import { useToast } from "./use-toast";
import {
  currencyMeta,
  formatMoney,
  type MoneySource,
  type CurrencyBalance,
  type CreditCardInfo,
  type Expense,
  type MoneyAddition,
  type ConversionRecord,
  type Deposit,
  type TripBudget,
  type Companion,
  loadCompanions,
  SK,
  loadJSON,
  saveJSON,
  today,
  INITIAL_BALANCES,
  INITIAL_EXPENSES,
  INITIAL_CARDS,
  nextId,
  resolveLocalCurrency,
  defaultCurrencyPriority,
  tripScopedKey,
  notifyStorageFailure,
  LOCAL_DATA_CHANGED_EVENT,
  applyBalanceDeltas,
  editBalanceDeltas,
  expenseBalanceDeltas,
  depositBalanceDeltas,
  conversionBalanceDeltas,
  type BalanceDelta,
} from "./wallet-data";
import { currentScopeTripId, activeTrip } from "./trips-data";
import { putImage, deleteImage, markImagesPendingDelete, unmarkImagesPendingDelete, flushPendingImageDeletes } from "./image-store";

// הוצאה ששילם שותף (לא אני) לא יוצאת מהארנק/מהכרטיס שלי — החוב כלפיו
// מחושב במסך "שותפים וחלוקת הוצאות", לא ביתרות.

// מחיקה ממסך-עריכה שעובר מיד למסך אחר: ה-hook של המסך הקודם כבר לא קיים
// כשהודעת "בטל" אמורה להופיע, אז הרשומה שנמחקה "עוברת" (משתנה-מודול, נשמר
// בין מסכים בניווט פנימי) ל-useWalletStore הבא שנטען, שמציג את ההודעה.
type CarriedUndo =
  | { tripId: string; at: number; kind: "conversion"; record: ConversionRecord; index: number }
  | { tripId: string; at: number; kind: "deposit"; deposit: Deposit; index: number }
  | { tripId: string; at: number; kind: "expense"; tx: Expense; index: number };
let carriedUndo: CarriedUndo | null = null;
const CARRIED_UNDO_MAX_AGE_MS = 4000;

/**
 * Hook משותף לכל מסכי-הארנק החדשים (16-21) — חילוץ מדויק (לא שכתוב) של
 * הלוגיקה העסקית שכבר הייתה קיימת ב-wallet/page.tsx הישן (תג-אחד לפני
 * הפיצול-למסכים): hydrate/persist מ-localStorage, adjustBalance,
 * add/reduce/convert/expense, בדיוק אותם חישובים. לפי הדרישה "אל תבנה
 * מחדש פעולה שכבר קיימת — חבר אותה לעיצוב החדש".
 */
export function useWalletStore() {
  // נקבע פעם אחת בעליית-הרכיב, לא נקרא-מחדש בכל אפקט בנפרד — כדי שאם
  // הטיול-הפעיל מתחלף באמצע ה-mount (למשל מטאב אחר) לא "יזלוג" מצב-הידרציה
  // של טיול אחד עם כתיבת-שמירה של טיול אחר. ר' ההסבר המלא בתוכנית-ההיקף-
  // לכל-טיול (trips-data.ts, currentScopeTripId).
  const [tripId] = useState(() => currentScopeTripId());
  const [hydrated, setHydrated] = useState(false);
  const [balances, setBalances] = useState<CurrencyBalance[]>(INITIAL_BALANCES);
  const [expenses, setExpenses] = useState<Expense[]>(INITIAL_EXPENSES);
  const [cards, setCards] = useState<CreditCardInfo[]>([]);
  const [additions, setAdditions] = useState<MoneyAddition[]>([]);
  const [conversions, setConversions] = useState<ConversionRecord[]>([]);
  const [deposits, setDeposits] = useState<Deposit[]>([]);
  // לקריאה בלבד כאן (לבחירת "מי שילם"/"בין מי מתחלק" בטופס-ההוצאה); הניהול
  // עצמו (הוספה/עריכה/מחיקה) נעשה במסך /trips/[id]/companions.
  const [companions, setCompanions] = useState<Companion[]>([]);
  const [baseCurrency, setBaseCurrency] = useState("ILS");
  const [budget, setBudgetState] = useState<TripBudget | null>(null);
  const [manualCountryCode, setManualCountryCode] = useState<string | null>(null);
  const [geoCountryCode, setGeoCountryCode] = useState<string | null>(null);
  // כמו manualCountryCode/geoCountryCode — מתחיל null (בטוח-להידרציה: אותו
  // ערך בשרת ובלקוח) ומתמלא רק ב-useEffect אחרי ה-mount. קריאה ישירה של
  // activeTrip() בזמן-רינדור (כמו שנוסה בהתחלה) שברה הידרציה (React #418)
  // כי לשרת אין localStorage לקרוא ממנו.
  const [tripCountryCode, setTripCountryCode] = useState<string | null>(null);
  const [rates, setRates] = useState<{ status: "loading" | "success" | "error"; data: DemoCurrencyResult | null }>({ status: "loading", data: null });
  // טוסט משותף (use-toast.ts): 4.2 שניות, 8 שניות כשיש "בטל", מושהה בריחוף/פוקוס.
  // dismissToast מסתיר טוסט מיידית (למשל כשפותחים חלונית חדשה, כדי שטוסט-"בטל"
  // ישן לא יישאר גלוי מאחוריה).
  const { toast, showToast, dismissToast } = useToast();
  const pendingDeleteCard = useRef<{ card: CreditCardInfo; index: number } | null>(null);
  const pendingDeleteAddition = useRef<{ addition: MoneyAddition; index: number } | null>(null);
  const pendingDeleteConversion = useRef<{ record: ConversionRecord; index: number } | null>(null);
  const pendingDeleteBalance = useRef<{ balance: CurrencyBalance; index: number } | null>(null);
  const pendingDeleteDeposit = useRef<{ deposit: Deposit; index: number } | null>(null);


  // מטבעות-הבסיס שנוספו אוטומטית (יתרה 0) נשמרים כ"ברירת מחדל": בסנכרון לענן
  // הם לעולם לא דורסים יתרה אמיתית ממכשיר אחר (ר' cloud-sync/meta.ts). בלי ענן
  // אין לדגל שום השפעה.
  const balancesDefaultWrite = useRef(false);

  function hydrateFromStorage() {
    setBalances(loadJSON(tripScopedKey(SK.balances, tripId), INITIAL_BALANCES));
    setExpenses(loadJSON(tripScopedKey(SK.expenses, tripId), INITIAL_EXPENSES));
    setCards(loadJSON(tripScopedKey(SK.cards, tripId), INITIAL_CARDS));
    setAdditions(loadJSON(tripScopedKey(SK.additions, tripId), []));
    setConversions(loadJSON(tripScopedKey(SK.conversions, tripId), []));
    setDeposits(loadJSON(tripScopedKey(SK.deposits, tripId), []));
    setCompanions(loadCompanions(tripId));
    setBaseCurrency(loadJSON(tripScopedKey(SK.baseCcy, tripId), "ILS"));
    setBudgetState(loadJSON<TripBudget | null>(tripScopedKey(SK.budget, tripId), null));
    setManualCountryCode(loadJSON<string | null>(tripScopedKey(SK.manualCountry, tripId), null));
    setGeoCountryCode(loadJSON<string | null>(tripScopedKey(SK.geoCountry, tripId), null));
    setTripCountryCode(activeTrip()?.countryCode ?? null);
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate from localStorage after mount; reading it during render breaks SSR hydration
    hydrateFromStorage();
    setHydrated(true);
    // מחיקות תמונה שנקטעו בטעינה קודמת (רענון/סגירה באמצע חלון "בטל").
    void flushPendingImageDeletes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // סנכרון הענן החיל שינויים (במסך הזה או בלשונית אחרת) — טוענים מחדש מהאחסון,
  // כדי שהמצב הישן בזיכרון לא ייכתב מעל מה שנמשך. האירוע נשלח רק מהסנכרון
  // (detail.key === "cloud-sync"), ולכן בלי ענן ההתנהגות לא משתנה.
  useEffect(() => {
    function onCloudApplied(e: Event) {
      if ((e as CustomEvent<{ key?: string }>).detail?.key !== "cloud-sync") return;
      hydrateFromStorage();
    }
    window.addEventListener(LOCAL_DATA_CHANGED_EVENT, onCloudApplied);
    return () => window.removeEventListener(LOCAL_DATA_CHANGED_EVENT, onCloudApplied);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!hydrated) return;
    saveJSON(tripScopedKey(SK.balances, tripId), balances, { asDefault: balancesDefaultWrite.current });
    balancesDefaultWrite.current = false;
  }, [balances, hydrated, tripId]);
  useEffect(() => {
    if (!hydrated) return;
    saveJSON(tripScopedKey(SK.expenses, tripId), expenses);
  }, [expenses, hydrated, tripId]);
  useEffect(() => {
    if (!hydrated) return;
    saveJSON(tripScopedKey(SK.cards, tripId), cards);
  }, [cards, hydrated, tripId]);
  useEffect(() => {
    if (!hydrated) return;
    saveJSON(tripScopedKey(SK.additions, tripId), additions);
  }, [additions, hydrated, tripId]);
  useEffect(() => {
    if (!hydrated) return;
    saveJSON(tripScopedKey(SK.conversions, tripId), conversions);
  }, [conversions, hydrated, tripId]);
  useEffect(() => {
    if (!hydrated) return;
    saveJSON(tripScopedKey(SK.deposits, tripId), deposits);
  }, [deposits, hydrated, tripId]);
  useEffect(() => {
    if (!hydrated) return;
    saveJSON(tripScopedKey(SK.baseCcy, tripId), baseCurrency);
  }, [baseCurrency, hydrated, tripId]);
  useEffect(() => {
    if (!hydrated) return;
    saveJSON(tripScopedKey(SK.budget, tripId), budget);
  }, [budget, hydrated, tripId]);
  useEffect(() => {
    if (!hydrated) return;
    saveJSON(tripScopedKey(SK.manualCountry, tripId), manualCountryCode);
  }, [manualCountryCode, hydrated, tripId]);
  // חסר קודם: geoCountryCode היה נקרא בהידרציה אבל לא נשמר בשום persist
  // effect — רק CurrenciesSection.detectByLocation כתב אותו ישירות ל-
  // localStorage, עוקף את ה-state של ה-hook. נוסף כחלק מאיחוד-שלושת-
  // ההעתקים העצמאיים (ר' תוכנית ההיקף-לכל-טיול).
  useEffect(() => {
    if (!hydrated) return;
    saveJSON(tripScopedKey(SK.geoCountry, tripId), geoCountryCode);
  }, [geoCountryCode, hydrated, tripId]);

  useEffect(() => {
    getDemoCurrencyRatesAction()
      .then((res) => setRates({ status: res ? "success" : "error", data: res }))
      .catch(() => setRates({ status: "error", data: null }));
  }, []);

  // "מטבע מקומי" צריך לעקוב אחרי הטיול האמיתי הפעיל (activeTrip, אותו
  // מקור-אמת שדף הבית/מסלול/מפה כבר משתמשים בו) — לא אחרי הנתון-הישן
  // המבוסס-תאריך-קבוע (activeDestinationCountry) שהיה שריד מדגם-הדמו
  // המקורי (יפן, יוני 2025) ולא התעדכן מעולם לטיולים אמיתיים.
  const localCurrency = useMemo(
    () => resolveLocalCurrency({ manualCountryCode, geoCountryCode, baseCurrency, tripCountryCode }),
    [manualCountryCode, geoCountryCode, baseCurrency, tripCountryCode],
  );

  // 4 מטבעות-בסיס קבועים תמיד זמינים בארנק (יתרת-אפס אם עוד אין בהם כסף):
  // המטבע המקומי של יעד הטיול, דולר, אירו ושקל — ניתן עדיין להסיר כל אחד
  // מהם בנפרד, זו רק ברירת-מחדל שחוסכת "הוספת מטבע" ידנית לכל אחד.
  useEffect(() => {
    if (!hydrated) return;
    const baseline = defaultCurrencyPriority(localCurrency.currencyCode);
    // (setState כאן תקין: המטבעות תלויים ב-localCurrency, שידוע רק אחרי ההידרציה)
    setBalances((prev) => {
      const missing = baseline.filter((code) => !prev.some((b) => b.code === code));
      if (missing.length === 0) return prev;
      balancesDefaultWrite.current = true;
      return [...prev, ...missing.map((code) => ({ code, balance: 0, spent: 0, lastUpdated: today() }))];
    });
  }, [localCurrency.currencyCode, hydrated]);

  function rateToILS(code: string): number | null {
    if (code === "ILS") return 1;
    return rates.data?.ratesToILS[code] ?? null;
  }
  function convertAmount(amount: number, from: string, to: string): number | null {
    const f = rateToILS(from);
    const t = rateToILS(to);
    if (f == null || t == null) return null;
    return (amount * f) / t;
  }
  function balanceOf(code: string) {
    return balances.find((b) => b.code === code) ?? { code, balance: 0, spent: 0, lastUpdated: today() };
  }
  /** מחילה שינויי-יתרה מחושבים (ר' expenseBalanceDeltas ודומיה ב-wallet-data.ts). */
  function applyDeltas(deltas: BalanceDelta[]) {
    if (deltas.length === 0) return;
    setBalances((prev) => applyBalanceDeltas(prev, deltas, today()));
  }
  function adjustBalance(code: string, delta: number, alsoSpent = 0) {
    setBalances((prev) => {
      const idx = prev.findIndex((b) => b.code === code);
      if (idx === -1) return [...prev, { code, balance: delta, spent: alsoSpent, lastUpdated: today() }];
      const arr = [...prev];
      arr[idx] = { ...arr[idx]!, balance: arr[idx]!.balance + delta, spent: arr[idx]!.spent + alsoSpent, lastUpdated: today() };
      return arr;
    });
  }
  /** מסירה מטבע מהארנק לגמרי (לא רק מאפסת יתרה) — עם אפשרות "בטל", כמו
   * שאר פעולות-המחיקה בארנק. אינה נוגעת בהוצאות/תנועות עבר באותו מטבע. */
  /** למה אי אפשר להסיר מטבע, או null אם אפשר. מטבע עם יתרה או עם תנועות
   * לא מוסר: ההסרה הייתה מאפסת את היתרה בשקט בזמן שההוצאות נשארות. */
  function currencyRemovalBlocker(code: string): string | null {
    const b = balances.find((x) => x.code === code);
    if (b && Math.abs(b.balance) > 0.004) return "יש בו יתרה — יש לאפס אותה קודם";
    const used =
      expenses.some((e) => e.currency === code) ||
      additions.some((x) => x.currency === code) ||
      conversions.some((c) => c.fromCurrency === code || c.toCurrency === code) ||
      deposits.some((d) => d.currency === code);
    return used ? "יש בו תנועות (הוצאות, הפקדות, המרות או פיקדונות)" : null;
  }

  /** מחזירה true אם המטבע הוסר. */
  function removeBalanceCurrency(code: string): boolean {
    const idx = balances.findIndex((b) => b.code === code);
    if (idx === -1) return false;
    const blocker = currencyRemovalBlocker(code);
    if (blocker) {
      showToast(`לא ניתן להסיר את ${currencyMeta(code).name}: ${blocker}`);
      return false;
    }
    const balance = balances[idx]!;
    pendingDeleteBalance.current = { balance, index: idx };
    setBalances((prev) => prev.filter((b) => b.code !== code));
    showToast(`מטבע ${currencyMeta(code).name} הוסר מהארנק`, "בטל", () => {
      const pending = pendingDeleteBalance.current;
      if (!pending) return;
      setBalances((prev) => {
        const arr = [...prev];
        arr.splice(pending.index, 0, pending.balance);
        return arr;
      });
      dismissToast();
    });
    return true;
  }

  /** מזיזה מטבע במיקום אחד קדימה/אחורה ברשימת-היתרות — הפעולה היחידה
   * שהייתה קיימת רק ב-CurrenciesSection (more/page.tsx) ולא כאן, לפני
   * איחוד-שלושת-ההעתקים העצמאיים (ר' תוכנית ההיקף-לכל-טיול). */
  function moveBalance(index: number, dir: -1 | 1) {
    setBalances((prev) => {
      const j = index + dir;
      if (j < 0 || j >= prev.length) return prev;
      const arr = [...prev];
      [arr[index], arr[j]] = [arr[j]!, arr[index]!];
      return arr;
    });
  }

  function addMoney(currency: string, amount: number, source: MoneySource, date: string, note: string) {
    adjustBalance(currency, amount);
    setAdditions((prev) => [{ id: nextId("add"), currency, amount, source, date, note: note || undefined }, ...prev]);
    showToast(`נוספו ${formatMoney(amount, currency)} ליתרת ${currencyMeta(currency).name}`);
  }
  /** מבטלת הפקדה ספציפית שנרשמה בטעות (למשל במטבע הלא-נכון) — מסירה אותה
   * ומחזירה את היתרה למצב שהיה לפני ההפקדה, עם אפשרות "בטל" (undo) באותו
   * דפוס כמו deleteExpense. אחרי הביטול אפשר להפקיד מחדש דרך addMoney. */
  function deleteAddition(id: string) {
    const idx = additions.findIndex((a) => a.id === id);
    if (idx === -1) return;
    const addition = additions[idx]!;
    pendingDeleteAddition.current = { addition, index: idx };
    setAdditions((prev) => prev.filter((a) => a.id !== id));
    adjustBalance(addition.currency, -addition.amount);
    showToast(`ההפקדה של ${formatMoney(addition.amount, addition.currency)} בוטלה`, "בטל", () => {
      const pending = pendingDeleteAddition.current;
      if (!pending) return;
      setAdditions((prev) => {
        const arr = [...prev];
        arr.splice(pending.index, 0, pending.addition);
        return arr;
      });
      adjustBalance(pending.addition.currency, pending.addition.amount);
      dismissToast();
    });
  }
  function reduceMoney(currency: string, amount: number, note: string): boolean {
    const bal = balanceOf(currency);
    if (amount > bal.balance) {
      showToast("הסכום גדול מהיתרה הזמינה — הפעולה בוטלה");
      return false;
    }
    adjustBalance(currency, -amount);
    setAdditions((prev) => [{ id: nextId("red"), currency, amount: -amount, source: "other", date: today(), note: note || "הפחתה ידנית" }, ...prev]);
    showToast(`הופחתו ${formatMoney(amount, currency)} מיתרת ${currencyMeta(currency).name}`);
    return true;
  }
  function convertCurrency(fromCcy: string, fromAmount: number, toCcy: string, toAmount: number, fee: number, location: string, dateTime: string): boolean {
    const bal = balanceOf(fromCcy);
    if (fromAmount > bal.balance) {
      showToast("היתרה במטבע המקור אינה מספיקה — ההמרה בוטלה");
      return false;
    }
    const marketRate = convertAmount(1, fromCcy, toCcy);
    applyDeltas(conversionBalanceDeltas({ fromCurrency: fromCcy, fromAmount, toCurrency: toCcy, toAmount }));
    setConversions((prev) => [
      { id: nextId("cnv"), fromCurrency: fromCcy, fromAmount, toCurrency: toCcy, toAmount, fee: fee || undefined, location: location || undefined, dateTime, effectiveRate: toAmount / fromAmount, marketRateAtTime: marketRate ?? undefined },
      ...prev,
    ]);
    showToast(`הומרו ${formatMoney(fromAmount, fromCcy)} ל-${formatMoney(toAmount, toCcy)}`);
    return true;
  }
  /** עריכת המרה קיימת — מבטלת את השפעת-היתרות של הרשומה הישנה ואז מחילה
   * את הרשומה החדשה, כדי ששינוי סכום/מטבע לא ישאיר יתרות "תקועות". */
  function updateConversion(id: string, fromCcy: string, fromAmount: number, toCcy: string, toAmount: number, fee: number, location: string, dateTime: string): boolean {
    const existing = conversions.find((c) => c.id === id);
    if (!existing) return false;
    // היתרה הזמינה במטבע-המקור אחרי ביטול ההמרה הישנה (כולל מקרה שבו
    // מטבע-המקור החדש הוא מטבע-היעד של הרשומה הישנה).
    const reversed = conversionBalanceDeltas(existing, -1);
    const availableBalance = balanceOf(fromCcy).balance + (reversed.find((d) => d.code === fromCcy)?.balance ?? 0);
    if (fromAmount > availableBalance) {
      showToast("היתרה במטבע המקור אינה מספיקה — העדכון בוטל");
      return false;
    }
    const marketRate = convertAmount(1, fromCcy, toCcy);
    applyDeltas(editBalanceDeltas(conversionBalanceDeltas(existing), conversionBalanceDeltas({ fromCurrency: fromCcy, fromAmount, toCurrency: toCcy, toAmount })));
    setConversions((prev) =>
      prev.map((c) =>
        c.id === id
          ? { ...c, fromCurrency: fromCcy, fromAmount, toCurrency: toCcy, toAmount, fee: fee || undefined, location: location || undefined, dateTime, effectiveRate: toAmount / fromAmount, marketRateAtTime: marketRate ?? undefined }
          : c
      )
    );
    showToast("ההמרה עודכנה");
    return true;
  }
  /** carryToNextScreen: המסך שמוחק עובר מיד למסך אחר (unmount) — ההודעה
   * עם "בטל" מועברת למסך הבא דרך carriedUndo (ר' למעלה), כדי שלא תאבד. */
  function deleteConversion(id: string, opts?: { carryToNextScreen?: boolean }) {
    const idx = conversions.findIndex((c) => c.id === id);
    if (idx === -1) return;
    const record = conversions[idx]!;
    setConversions((prev) => prev.filter((c) => c.id !== id));
    applyDeltas(conversionBalanceDeltas(record, -1));
    if (opts?.carryToNextScreen) carriedUndo = { tripId, at: Date.now(), kind: "conversion", record, index: idx };
    showConversionUndoToast(record, idx);
  }
  function showConversionUndoToast(record: ConversionRecord, index: number) {
    pendingDeleteConversion.current = { record, index };
    showToast(`ההמרה ל-${currencyMeta(record.toCurrency).name} נמחקה`, "בטל", () => {
      const pending = pendingDeleteConversion.current;
      if (!pending) return;
      pendingDeleteConversion.current = null;
      setConversions((prev) => {
        if (prev.some((c) => c.id === pending.record.id)) return prev;
        const arr = [...prev];
        arr.splice(pending.index, 0, pending.record);
        return arr;
      });
      applyDeltas(conversionBalanceDeltas(pending.record));
      dismissToast();
    });
  }
  function saveExpense(patch: Omit<Expense, "id">, receiptDataUrl: string | null | undefined, existingId?: string) {
    const previousReceiptId = existingId ? expenses.find((e) => e.id === existingId)?.receiptId : undefined;
    let receiptId = previousReceiptId;
    if (receiptDataUrl) {
      receiptId = previousReceiptId ?? nextId("rcpt");
      // לא מחכים ל-await בכוונה — הפונקציה נקראת מיד לפני router.push, ועיכוב
      // של כמה מ"ש בגלל IndexedDB גרוע יותר מכתיבה שמסתיימת רגע אחרי הניווט.
      // כשל אמיתי כן מוצג למשתמש (לא נבלע), לא רק ל-console.
      putImage(receiptId, receiptDataUrl).catch((err) => {
        console.error(`saveExpense: putImage failed for receipt "${receiptId}":`, err);
        notifyStorageFailure("שמירת תמונת הקבלה נכשלה — ייתכן שאין מספיק מקום פנוי באחסון. שאר פרטי ההוצאה נשמרו.");
      });
    } else if (receiptDataUrl === null && existingId) {
      receiptId = undefined;
      // המשתמש הסיר קבלה קיימת בעריכה — מוחקים גם את התמונה עצמה, לא רק
      // את הקישור אליה (באג קודם: התמונה נשארה יתומה ב-storage לצמיתות).
      if (previousReceiptId) deleteImage(previousReceiptId).catch((err) => console.error("saveExpense: deleteImage failed:", err));
    }
    if (existingId) {
      const previous = expenses.find((e) => e.id === existingId);
      // שדות-חלוקה: טופס-ההוצאה מעביר אותם תמיד במפורש (undefined = הוסרו),
      // וסנכרון-מלון (bookings-data.ts) לא מעביר אותם כלל — ולכן נשמרים.
      setExpenses((prev) => prev.map((e) => (e.id === existingId ? { ...e, ...patch, receiptId } : e)));
      // עריכה = ביטול ההשפעה הישנה על היתרות והחלת החדשה — לכל שדה שמשפיע
      // (סכום, מטבע, אמצעי-תשלום, מי שילם). כרטיס-אשראי מחושב מההוצאות
      // עצמן (cardId), ולכן מתעדכן מאליו.
      if (previous) applyDeltas(editBalanceDeltas(expenseBalanceDeltas(previous), expenseBalanceDeltas({ ...previous, ...patch })));
    } else {
      const expense: Expense = { id: nextId("tx"), ...patch, receiptId };
      setExpenses((prev) => [expense, ...prev]);
      applyDeltas(expenseBalanceDeltas(patch));
    }
    showToast(existingId ? "ההוצאה עודכנה" : "ההוצאה נוספה");
  }
  /** מחיקת כמה הוצאות בבת אחת (בחירה מרובה בהיסטוריה), עם "בטל" אחד
   * שמחזיר את כולן — כולל היתרות ותמונות-הקבלה. */
  const pendingBulkDelete = useRef<number>(0);
  function deleteExpenses(ids: string[]) {
    const idSet = new Set(ids);
    const removed = expenses.map((tx, index) => ({ tx, index })).filter(({ tx }) => idSet.has(tx.id));
    if (removed.length === 0) return;
    const token = ++pendingBulkDelete.current;
    // דגל לכל מחיקה (כמו ב-deleteExpense): מחיקה מרובה שנייה מקדמת את ה-token
    // לפני שה-onClose של הראשונה רץ, ובדיקת token שם השאירה את התמונות לעולם.
    let undone = false;
    markImagesPendingDelete(removed.map(({ tx }) => tx.receiptId));
    setExpenses((prev) => prev.filter((e) => !idSet.has(e.id)));
    for (const { tx } of removed) applyDeltas(expenseBalanceDeltas(tx, -1));
    showToast(`${removed.length} הוצאות נמחקו`, "בטל", () => {
      if (pendingBulkDelete.current !== token) return;
      pendingBulkDelete.current++;
      setExpenses((prev) => {
        const arr = [...prev];
        for (const { tx, index } of removed) arr.splice(Math.min(index, arr.length), 0, tx);
        return arr;
      });
      for (const { tx } of removed) applyDeltas(expenseBalanceDeltas(tx));
      undone = true;
      unmarkImagesPendingDelete(removed.map(({ tx }) => tx.receiptId));
      dismissToast();
    }, () => {
      // נסגר הטוסט (פג הזמן / הוחלף / המסך ירד) בלי ביטול — המחיקה סופית.
      if (undone) return;
      for (const { tx } of removed) {
        if (tx.receiptId) deleteImage(tx.receiptId).catch((err) => console.error("deleteExpenses: deleteImage failed:", err));
      }
    });
  }

  /** carryToNextScreen: מחיקה ממסך שעובר מיד למסך אחר (עריכת הוצאה) — ההודעה
   * עם "בטל" מוצגת במסך הבא דרך carriedUndo, כמו בהמרות ובפיקדונות. */
  function deleteExpense(id: string, opts?: { carryToNextScreen?: boolean }) {
    const idx = expenses.findIndex((e) => e.id === id);
    if (idx === -1) return;
    const tx = expenses[idx]!;
    markImagesPendingDelete([tx.receiptId]);
    setExpenses((prev) => prev.filter((e) => e.id !== id));
    applyDeltas(expenseBalanceDeltas(tx, -1));
    if (opts?.carryToNextScreen) {
      carriedUndo = { tripId, at: Date.now(), kind: "expense", tx, index: idx };
      return;
    }
    showExpenseUndoToast(tx, idx);
  }
  // דגל לכל מחיקה בנפרד (לא ref משותף): כשמוחקים שתי הוצאות ברצף, ה-onClose של
  // הראשונה רץ אחרי שהשנייה כבר התחילה — ובדיקה מול ref משותף השאירה את התמונה.
  function showExpenseUndoToast(tx: Expense, index: number) {
    let undone = false;
    showToast(`"${tx.title}" נמחקה`, "בטל", () => {
      if (undone) return;
      undone = true;
      setExpenses((prev) => {
        if (prev.some((e) => e.id === tx.id)) return prev;
        const arr = [...prev];
        arr.splice(Math.min(index, arr.length), 0, tx);
        return arr;
      });
      applyDeltas(expenseBalanceDeltas(tx));
      unmarkImagesPendingDelete([tx.receiptId]);
      dismissToast();
    }, () => {
      // תמונת הקבלה נמחקת רק כשחלון ה"בטל" נסגר בלי ביטול (פג הזמן, הוחלף או
      // שהמסך ירד), כדי ש"בטל" ישחזר גם את התמונה ולא רק את הרשומה.
      if (tx.receiptId && !undone) deleteImage(tx.receiptId).catch((err) => console.error("deleteExpense: deleteImage failed:", err));
    });
  }


  // ---------- פיקדונות (מלון/רכב שכור/וכו') ----------
  // בניגוד להוצאה: לא הוצאה קבועה — יורד מהארנק/נספר-על-הכרטיס כשניתן,
  // וחוזר בדיוק באותה דרך כשמסמנים "הוחזר" (לא רק state, גם ההשפעה
  // הכספית מתבטלת בפועל).
  function addDeposit(patch: Omit<Deposit, "id" | "status" | "returnedDate">) {
    const deposit: Deposit = { id: nextId("dep"), ...patch, status: "pending" };
    setDeposits((prev) => [deposit, ...prev]);
    applyDeltas(depositBalanceDeltas(deposit));
    showToast(`פיקדון "${patch.title}" נרשם — ${formatMoney(patch.amount, patch.currency)}`);
    return deposit;
  }
  /** עריכת פיקדון קיים — שומרת על המזהה והסטטוס (גם "הוחזר"), ומתקנת את
   * היתרות לפי ההפרש בין ההשפעה הישנה לחדשה (סכום/מטבע/אמצעי-תשלום). */
  function updateDeposit(id: string, patch: Omit<Deposit, "id" | "status" | "returnedDate">) {
    const existing = deposits.find((d) => d.id === id);
    if (!existing) return;
    const updated: Deposit = { ...existing, ...patch, id, status: existing.status, returnedDate: existing.returnedDate };
    setDeposits((prev) => prev.map((d) => (d.id === id ? updated : d)));
    applyDeltas(editBalanceDeltas(depositBalanceDeltas(existing), depositBalanceDeltas(updated)));
    showToast(`הפיקדון "${updated.title}" עודכן`);
  }
  function markDepositReturned(id: string) {
    const deposit = deposits.find((d) => d.id === id);
    if (!deposit || deposit.status === "returned") return;
    setDeposits((prev) => prev.map((d) => (d.id === id ? { ...d, status: "returned", returnedDate: today() } : d)));
    applyDeltas(depositBalanceDeltas(deposit, -1));
    showToast(`הפיקדון "${deposit.title}" סומן כהוחזר`);
  }
  function deleteDeposit(id: string, opts?: { carryToNextScreen?: boolean }) {
    const idx = deposits.findIndex((d) => d.id === id);
    if (idx === -1) return;
    const deposit = deposits[idx]!;
    setDeposits((prev) => prev.filter((d) => d.id !== id));
    // רק אם הפיקדון עדיין "תקוע" (pending) יש להחזיר את ההשפעה על הארנק —
    // אם כבר סומן כהוחזר, ההשפעה כבר בוטלה קודם ואין מה להפוך שוב.
    applyDeltas(depositBalanceDeltas(deposit, -1));
    if (opts?.carryToNextScreen) carriedUndo = { tripId, at: Date.now(), kind: "deposit", deposit, index: idx };
    showDepositUndoToast(deposit, idx);
  }
  function showDepositUndoToast(deposit: Deposit, index: number) {
    pendingDeleteDeposit.current = { deposit, index };
    showToast(`הפיקדון "${deposit.title}" נמחק`, "בטל", () => {
      const pending = pendingDeleteDeposit.current;
      if (!pending) return;
      pendingDeleteDeposit.current = null;
      setDeposits((prev) => {
        if (prev.some((d) => d.id === pending.deposit.id)) return prev;
        const arr = [...prev];
        arr.splice(pending.index, 0, pending.deposit);
        return arr;
      });
      applyDeltas(depositBalanceDeltas(pending.deposit));
      dismissToast();
    });
  }
  /** מחיקת הזמנה: הפיקדונות שלה מתנתקים ממנה ונשארים פעילים (לא נמחקים) —
   * הכסף עדיין אצל המלון/חברת ההשכרה גם אם רשומת ההזמנה נמחקה. */
  function unlinkDepositsFromBooking(bookingId: string) {
    setDeposits((prev) => (prev.some((d) => d.bookingId === bookingId) ? prev.map((d) => (d.bookingId === bookingId ? { ...d, bookingId: undefined } : d)) : prev));
  }
  function saveCard(card: Omit<CreditCardInfo, "id">, existingId?: string) {
    if (existingId) {
      setCards((prev) => prev.map((c) => (c.id === existingId ? { ...c, ...card, isPrimary: card.isPrimary ? true : c.isPrimary } : card.isPrimary ? { ...c, isPrimary: false } : c)));
    } else {
      setCards((prev) => (card.isPrimary ? [...prev.map((c) => ({ ...c, isPrimary: false })), { id: nextId("card"), ...card }] : [...prev, { id: nextId("card"), ...card }]));
    }
    showToast(existingId ? "הכרטיס עודכן" : "כרטיס האשראי נוסף");
  }
  function setPrimaryCard(id: string) {
    setCards((prev) => prev.map((c) => ({ ...c, isPrimary: c.id === id })));
    showToast("הכרטיס הוגדר כראשי");
  }
  // נוסח אישור מחיקה: מזהיר כמה הוצאות/פיקדונות רשומים על הכרטיס. הקישור נשמר
  // עליהם (כדי ש"בטל" יחזיר הכל), ואחרי המחיקה הם יוצגו כ"אשראי" כללי.
  function cardDeleteConfirmText(id: string): string {
    const card = cards.find((c) => c.id === id);
    const name = card?.nickname ?? "";
    const linked = expenses.filter((e) => e.cardId === id).length + deposits.filter((d) => d.cardId === id).length;
    return linked > 0
      ? `למחוק את הכרטיס "${name}"?\n${linked} פעולות רשומות על הכרטיס הזה. הן יישארו בהיסטוריה, אבל יוצגו כתשלום באשראי בלי שם כרטיס.`
      : `למחוק את הכרטיס "${name}"?`;
  }
  function deleteCard(id: string) {
    const idx = cards.findIndex((c) => c.id === id);
    const card = cards[idx]!;
    pendingDeleteCard.current = { card, index: idx };
    setCards((prev) => prev.filter((c) => c.id !== id));
    showToast(`"${card.nickname}" נמחק`, "בטל", () => {
      const pending = pendingDeleteCard.current;
      if (!pending) return;
      setCards((prev) => {
        const arr = [...prev];
        arr.splice(pending.index, 0, pending.card);
        return arr;
      });
      dismissToast();
    });
  }

  // null (לא 0/סכום-חלקי) אם שער-החליפין של אחד המטבעות עוד לא נטען —
  // אחרת מציגים סכום-שגוי-בשקט בזמן הטעינה במקום "טוען שער..." כנה.
  const totalConvertedToBase = useMemo(() => {
    let sum = 0;
    for (const b of balances) {
      const v = convertAmount(b.balance, b.code, baseCurrency);
      if (v == null) return null;
      sum += v;
    }
    return sum;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [balances, baseCurrency, rates.data]);

  // מחיקה שבוצעה במסך שעבר מיד למסך הזה — מציגים כאן את ההודעה עם "בטל".
  // "בטל" מחזיר את הרשומה למצב של המסך הזה (שנטען מהאחסון אחרי המחיקה).
  useEffect(() => {
    if (!hydrated) return;
    const carried = carriedUndo;
    if (!carried || carried.tripId !== tripId) return;
    carriedUndo = null;
    if (Date.now() - carried.at > CARRIED_UNDO_MAX_AGE_MS) return;
    if (carried.kind === "conversion") showConversionUndoToast(carried.record, carried.index);
    else if (carried.kind === "deposit") showDepositUndoToast(carried.deposit, carried.index);
    else showExpenseUndoToast(carried.tx, carried.index);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated]);

  return {
    tripId,
    hydrated,
    companions,
    balances,
    expenses,
    cards,
    additions,
    conversions,
    deposits,
    baseCurrency,
    setBaseCurrency,
    budget,
    setBudget: setBudgetState,
    manualCountryCode,
    setManualCountryCode,
    geoCountryCode,
    setGeoCountryCode,
    rates,
    localCurrency,
    toast,
    showToast,
    dismissToast,
    rateToILS,
    convertAmount,
    balanceOf,
    adjustBalance,
    removeBalanceCurrency,
    currencyRemovalBlocker,
    moveBalance,
    addMoney,
    deleteAddition,
    reduceMoney,
    convertCurrency,
    updateConversion,
    deleteConversion,
    saveExpense,
    deleteExpense,
    deleteExpenses,
    addDeposit,
    updateDeposit,
    markDepositReturned,
    deleteDeposit,
    unlinkDepositsFromBooking,
    saveCard,
    setPrimaryCard,
    deleteCard,
    cardDeleteConfirmText,
    totalConvertedToBase,
  };
}

export type WalletStore = ReturnType<typeof useWalletStore>;
