"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ScreenShell, ScreenHeader, PillTabs, Field, PrimaryButton, Card, inputStyle, textareaStyle, COLOR, SPACE } from "../../../design-system";
import { CurrencyPickerButton } from "../../../pickers";
import { today, defaultCurrencyPriority, type PaymentMethod, parseAmountInput, amountInputError, amountToInput } from "../../../wallet-data";
import { useWalletStore } from "../../../wallet-store";
import { findBooking } from "../../../bookings-data";
import { useSubmitLock } from "../../../use-submit-lock";

const METHOD_TABS: { key: PaymentMethod; label: string }[] = [
  { key: "cash", label: "מזומן" },
  { key: "credit", label: "כרטיס אשראי" },
];

/** רישום פיקדון (מלון/רכב שכור/וכו') — סכום שמוחזק זמנית ואמור לחזור.
 * לא הוצאה: יורד מהארנק/נספר-על-הכרטיס כשניתן, ומוחזר בדיוק כשמסמנים
 * "הוחזר" במסך /wallet/deposits — לפי בקשה מפורשת. */
export default function NewDepositScreen() {
  return (
    <Suspense fallback={null}>
      <NewDepositForm />
    </Suspense>
  );
}

function NewDepositForm() {
  const router = useRouter();
  const store = useWalletStore();
  const searchParams = useSearchParams();
  const editId = searchParams.get("edit");
  const editing = store.hydrated ? store.deposits.find((d) => d.id === editId) ?? null : null;
  const isEditMode = !!editId;
  const bookingId = searchParams.get("bookingId") ?? undefined;
  const prefillTitle = searchParams.get("title");

  const [title, setTitle] = useState(prefillTitle ?? "");
  const [currency, setCurrency] = useState("USD");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [cardId, setCardId] = useState<string | undefined>(undefined);
  const [dateGiven, setDateGiven] = useState(today());
  const [expectedReturnDate, setExpectedReturnDate] = useState("");
  const [expectedReturnTime, setExpectedReturnTime] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const prefilled = useRef(false);
  const currencyTouched = useRef(false);
  const submitLock = useSubmitLock();

  useEffect(() => {
    if (store.hydrated && !isEditMode && !currencyTouched.current) {
      setCurrency(store.localCurrency.currencyCode);
    }
  }, [store.hydrated, store.localCurrency.currencyCode, isEditMode]);

  useEffect(() => {
    if (editing && !prefilled.current) {
      prefilled.current = true;
      setTitle(editing.title);
      setCurrency(editing.currency);
      setAmount(amountToInput(editing.amount));
      setMethod(editing.paymentMethod === "credit" ? "credit" : "cash");
      setCardId(editing.cardId);
      setDateGiven(editing.dateGiven);
      setExpectedReturnDate(editing.expectedReturnDate ?? "");
      setExpectedReturnTime(editing.expectedReturnTime ?? "");
      setNotes(editing.notes ?? "");
    }
  }, [editing]);

  // ברירת-מחדל לכרטיס: הכרטיס הראשי (אם קיים) כשמשלמים באשראי ולא נבחר
  // כרטיס במפורש — נגזר בזמן-רינדור (במקום effect שמסנכרן state), ותמיד
  // undefined כשאמצעי-התשלום אינו אשראי.
  const selectedCardId = method === "credit" ? cardId ?? store.cards.find((c) => c.isPrimary)?.id ?? store.cards[0]?.id : undefined;

  if (!store.hydrated) return null;
  if (isEditMode && !editing) {
    return (
      <ScreenShell>
        <ScreenHeader title="עריכת פיקדון" />
        <Card style={{ textAlign: "center", color: COLOR.textSecondary }}>הפיקדון לא נמצא</Card>
        <PrimaryButton onClick={() => router.push("/wallet/deposits")}>חזרה לפיקדונות</PrimaryButton>
      </ScreenShell>
    );
  }

  // חזרה להזמנה המקושרת רק אם היא עדיין קיימת — אחרת (הזמנה שנמחקה, או
  // פיקדון שנותק ממנה) לרשימת הפיקדונות, ולא למסך "ההזמנה לא נמצאה".
  function backHref(): string {
    const linkedBookingId = editing ? editing.bookingId : bookingId;
    return linkedBookingId && findBooking(linkedBookingId) ? `/bookings/${linkedBookingId}` : "/wallet/deposits";
  }

  const amountError = amountInputError(amount);
  const returnDateError = expectedReturnDate && dateGiven && expectedReturnDate < dateGiven ? "תאריך ההחזר הצפוי לא יכול להיות לפני תאריך מתן הפיקדון" : null;

  function handleSave() {
    if (submitLock.isLocked()) return;
    if (!title.trim()) return setError("יש להזין שם לפיקדון (למשל: פיקדון מלון)");
    if (amountError) return setError(amountError);
    if (returnDateError) return setError(returnDateError);
    setError(null);
    const patch = {
      title: title.trim(),
      currency,
      amount: parseAmountInput(amount),
      paymentMethod: method,
      cardId: selectedCardId,
      bookingId: isEditMode ? editing?.bookingId : bookingId && findBooking(bookingId) ? bookingId : undefined,
      dateGiven,
      expectedReturnDate: expectedReturnDate || undefined,
      expectedReturnTime: expectedReturnDate ? expectedReturnTime || undefined : undefined,
      notes: notes || undefined,
    };
    submitLock.lock();
    if (isEditMode && editing) {
      // עדכון במקום (לא מחיקה+יצירה) — שומר מזהה וסטטוס "הוחזר", ומתקן
      // יתרות רק לפי ההפרש.
      store.updateDeposit(editing.id, patch);
    } else {
      store.addDeposit(patch);
    }
    router.push(backHref());
  }

  function handleDelete() {
    if (!editing) return;
    if (!confirm(`למחוק את הפיקדון "${editing.title}"?${editing.status === "pending" ? " הסכום יוחזר לארנק." : ""}`)) return;
    // המסך נסגר מיד — ההודעה עם "בטל" עוברת למסך הבא.
    const href = backHref();
    store.deleteDeposit(editing.id, { carryToNextScreen: true });
    router.push(href);
  }

  return (
    <ScreenShell>
      <ScreenHeader title={isEditMode ? "עריכת פיקדון" : "רישום פיקדון"} />
      <div style={{ fontSize: "11.5px", color: COLOR.textSecondary }}>
        לדוגמה: פיקדון שמלון או השכרת רכב מבקשים ומחזירים בסוף — לא הוצאה בפועל, אלא סכום שמוחזק זמנית.
      </div>

      <PillTabs options={METHOD_TABS} value={method} onChange={setMethod} />

      <div style={{ display: "flex", alignItems: "center", gap: SPACE.sm }}>
        <div style={{ width: "140px", flexShrink: 0 }}>
          <CurrencyPickerButton
            selectedCode={currency}
            onSelect={(c) => {
              currencyTouched.current = true;
              setCurrency(c);
            }}
            priorityCodes={defaultCurrencyPriority(store.localCurrency.currencyCode)}
          />
        </div>
        <input type="text" inputMode="decimal" aria-label="סכום" aria-invalid={error && error === amountError ? true : undefined} aria-describedby={error && error === amountError ? "deposit-error" : undefined} value={amount} onChange={(e) => setAmount(e.target.value)} onFocus={(e) => e.target.select()} placeholder="0" style={{ ...inputStyle, flex: 1, minWidth: 0, textAlign: "left", fontSize: "20px", fontWeight: 700 }} />
      </div>

      {method === "credit" ? (
        <div>
          <div style={{ fontSize: "12.5px", fontWeight: 600, color: COLOR.textSecondary, marginBottom: SPACE.sm }}>כרטיס אשראי</div>
          {store.cards.length === 0 ? (
            <div style={{ fontSize: "12px", color: COLOR.textSecondary }}>
              אין כרטיסי אשראי —{" "}
              <button type="button" onClick={() => router.push("/wallet/cards")} style={{ background: "none", border: "none", color: COLOR.primaryLight, fontSize: "12px", fontWeight: 700, cursor: "pointer", padding: 0 }}>
                הוספת כרטיס
              </button>
            </div>
          ) : (
            <div style={{ display: "flex", gap: SPACE.sm, overflowX: "auto" }}>
              {store.cards.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCardId(c.id)}
                  style={{
                    flexShrink: 0,
                    padding: "9px 14px",
                    borderRadius: "12px",
                    background: selectedCardId === c.id ? `${COLOR.primary}22` : COLOR.card,
                    border: `1px solid ${selectedCardId === c.id ? COLOR.primary : COLOR.border}`,
                    color: selectedCardId === c.id ? COLOR.primaryLight : COLOR.textSecondary,
                    fontSize: "12.5px",
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  {c.nickname} · {c.last4}
                </button>
              ))}
            </div>
          )}
        </div>
      ) : null}

      <Field label="עבור מה (למשל: פיקדון מלון בבנגקוק)">
        <input value={title} aria-invalid={error === "יש להזין שם לפיקדון (למשל: פיקדון מלון)" ? true : undefined} aria-describedby={error === "יש להזין שם לפיקדון (למשל: פיקדון מלון)" ? "deposit-error" : undefined} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder="פיקדון מלון / פיקדון רכב שכור" style={inputStyle} />
      </Field>

      <div style={{ display: "flex", gap: SPACE.sm }}>
        <div style={{ flex: 1 }}>
          <Field label="תאריך מתן הפיקדון">
            <input type="date" value={dateGiven} onChange={(e) => setDateGiven(e.target.value)} style={inputStyle} />
          </Field>
        </div>
        <div style={{ flex: 1 }}>
          <Field label="תאריך צפוי להחזר (לא חובה)">
            <input type="date" value={expectedReturnDate} min={dateGiven || undefined} aria-invalid={error && error === returnDateError ? true : undefined} aria-describedby={error && error === returnDateError ? "deposit-error" : undefined} onChange={(e) => setExpectedReturnDate(e.target.value)} style={inputStyle} />
          </Field>
        </div>
      </div>

      {expectedReturnDate ? (
        <div style={{ display: "flex", gap: SPACE.sm }}>
          <div style={{ flex: 1 }}>
            <Field label="שעה משוערת להחזר (לא חובה)">
              <input type="time" value={expectedReturnTime} onChange={(e) => setExpectedReturnTime(e.target.value)} style={inputStyle} />
            </Field>
          </div>
        </div>
      ) : null}

      <Field label="הערות (אופציונלי)">
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} style={textareaStyle} />
      </Field>

      {error ? <div id="deposit-error" role="alert" style={{ color: COLOR.danger, fontSize: "12.5px" }}>{error}</div> : null}
      <PrimaryButton onClick={handleSave}>{isEditMode ? "עדכון הפיקדון" : "רישום הפיקדון"}</PrimaryButton>
      {isEditMode ? (
        <button type="button" onClick={handleDelete} style={{ width: "100%", padding: "13px", borderRadius: "12px", background: "none", border: `1px solid ${COLOR.danger}55`, color: COLOR.danger, fontSize: "13.5px", fontWeight: 700, cursor: "pointer" }}>
          מחיקת הפיקדון
        </button>
      ) : null}
    </ScreenShell>
  );
}
