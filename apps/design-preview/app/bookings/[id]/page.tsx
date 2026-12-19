"use client";

import { useDialog } from "../../use-dialog";
import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ScreenShell, ScreenHeader, Card, Badge, DangerButton, PrimaryButton, SecondaryButton, Field, Money, CheckIcon, PillTabs, COLOR, SPACE, inputStyle, pressable } from "../../design-system";
import {
  findBooking,
  updateBooking,
  deleteBooking,
  syncHotelExpense,
  hotelEffectiveCost,
  FLIGHT_STATUS_LABEL,
  BOOKING_START_DATE_LABEL,
  bookingEndDateLabel,
  bookingEditEndDateMode,
  bookingDatesError,
  bookingCheckOutToSave,
  type Booking,
  type FlightStatus,
} from "../../bookings-data";
import { formatMoney, defaultCurrencyPriority, type PaymentMethod, parseAmountInput, amountInputError, amountToInput } from "../../wallet-data";
import { useSubmitLock } from "../../use-submit-lock";
import { CurrencyPickerButton } from "../../pickers";
import { useWalletStore } from "../../wallet-store";
import { ToastBar } from "../../toast-bar";
import { Sheet, PillSelect } from "../../ui-kit";

const DEPOSIT_CATEGORIES = new Set(["hotel", "car"]);

export default function BookingDetailsScreen() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const store = useWalletStore();
  const [booking, setBooking] = useState<Booking | null | undefined>(undefined);
  const [editing, setEditing] = useState(false);
  const [refundSheet, setRefundSheet] = useState<"cancel" | "edit" | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads localStorage after mount to avoid an SSR hydration mismatch
    setBooking(findBooking(params.id));
  }, [params.id]);

  if (booking === undefined || !store.hydrated) return null;
  if (booking === null) {
    return (
      <ScreenShell>
        <ScreenHeader title="פרטי הזמנה" />
        <Card style={{ textAlign: "center", color: COLOR.textSecondary }}>ההזמנה לא נמצאה</Card>
      </ScreenShell>
    );
  }

  // מלון ששולם (יש מחיר) — שואלים על החזר; שאר ההזמנות — אישור פשוט כמו קודם.
  const isPaidHotel = booking.category === "hotel" && (booking.hotelPriceAmount ?? 0) > 0 && !!booking.hotelPriceCurrency;

  function applyRefund(refundAmount: number | undefined) {
    if (!booking) return;
    const updated = updateBooking(booking.id, { status: "cancelled", refundAmount });
    if (updated) {
      setBooking(updated);
      syncHotelExpense(updated, store.expenses, store.saveExpense, store.deleteExpense);
      // הודעת אישור במקום הודעת "בטל" של מחיקת ההוצאה (בהחזר מלא): "בטל" שם היה
      // מחזיר את ההוצאה בזמן שההזמנה רשומה כמוחזרת במלואה.
      const currency = updated.hotelPriceCurrency ?? "ILS";
      store.showToast(
        refundAmount
          ? `ההחזר נרשם: ${formatMoney(refundAmount, currency)} · עלות בפועל ${formatMoney(hotelEffectiveCost(updated), currency)}`
          : "ההזמנה בוטלה — לא נרשם החזר",
      );
    }
    setRefundSheet(null);
  }

  function handleCancel() {
    if (!booking || booking.status === "cancelled") return;
    if (isPaidHotel) {
      setRefundSheet("cancel");
      return;
    }
    if (!confirm(`לבטל את ההזמנה "${booking.title}"?`)) return;
    const updated = updateBooking(booking.id, { status: "cancelled" });
    if (updated) setBooking(updated);
  }

  function handleDelete() {
    if (!booking) return;
    // פיקדון שעוד לא הוחזר לא נמחק עם ההזמנה: הכסף עדיין אצל המלון/ההשכרה.
    // הוא מתנתק מההזמנה ונשאר ברשימת הפיקדונות עד שיסומן "הוחזר".
    const pendingDeposits = store.deposits.filter((d) => d.bookingId === booking.id && d.status === "pending");
    const depositNote =
      pendingDeposits.length > 0
        ? `\n\nלהזמנה יש ${pendingDeposits.length === 1 ? "פיקדון שעוד לא הוחזר" : `${pendingDeposits.length} פיקדונות שעוד לא הוחזרו`} (${pendingDeposits.map((d) => formatMoney(d.amount, d.currency)).join(", ")}). ${pendingDeposits.length === 1 ? "הוא יישאר" : "הם יישארו"} ברשימת הפיקדונות בארנק עד שתסמנו שהוחזר.`
        : "";
    if (!confirm(`למחוק לצמיתות את ההזמנה "${booking.title}"? לא ניתן לבטל פעולה זו.${depositNote}`)) return;
    // מחיקת הזמנת-מלון מוחקת גם את ההוצאה שנוצרה אוטומטית ממחיר המלון שלה
    // (אם יש) — אחרת נשארת הוצאה "יתומה" בארנק בלי הזמנה מקושרת.
    const linkedExpense = store.expenses.find((e) => e.bookingId === booking.id);
    if (linkedExpense) store.deleteExpense(linkedExpense.id);
    store.unlinkDepositsFromBooking(booking.id);
    deleteBooking(booking.id);
    router.push("/bookings");
  }

  function handleViewConfirmation() {
    if (!booking) return;
    alert(`אישור הזמנה\n\n${booking.title}\nמספר אישור: ${booking.confirmationNumber}\nתאריך: ${fmt(booking.checkIn)}${booking.checkOut ? ` – ${fmt(booking.checkOut)}` : ""}`);
  }

  function handleMarkDepositReturned(id: string, title: string) {
    if (!confirm(`לסמן את "${title}" כהוחזר? הסכום יחזור לארנק/יזוכה בכרטיס.`)) return;
    store.markDepositReturned(id);
  }

  const linkedDeposits = store.deposits.filter((d) => d.bookingId === booking.id);
  const canHaveDeposit = DEPOSIT_CATEGORIES.has(booking.category);

  return (
    <ScreenShell>
      <ScreenHeader title="פרטי הזמנה" />

      {booking.status === "cancelled" ? (
        <div style={{ background: `${COLOR.danger}1A`, border: `1px solid ${COLOR.danger}55`, borderRadius: "16px", padding: SPACE.lg, textAlign: "center" }}>
          <div style={{ fontSize: "13.5px", fontWeight: 700, color: COLOR.danger }}>ההזמנה בוטלה</div>
          {isPaidHotel ? (
            <>
              <div style={{ fontSize: "12px", color: COLOR.textSecondary, marginTop: "6px" }}>
                {booking.refundAmount ? <>הוחזרו <Money text={formatMoney(booking.refundAmount, booking.hotelPriceCurrency!)} /> · עלות בפועל: <Money text={formatMoney(hotelEffectiveCost(booking), booking.hotelPriceCurrency!)} /></> : "לא התקבל החזר — המחיר המלא נשאר בהוצאות הטיול"}
              </div>
              <button type="button" onClick={() => setRefundSheet("edit")} style={{ marginTop: "8px", background: "none", border: "none", color: COLOR.primaryLight, fontSize: "12px", fontWeight: 700, cursor: "pointer", textDecoration: "underline", minHeight: "24px" }}>
                עדכון ההחזר
              </button>
            </>
          ) : null}
        </div>
      ) : booking.status === "confirmed" ? (
        <div style={{ background: `${COLOR.success}1A`, border: `1px solid ${COLOR.success}55`, borderRadius: "16px", padding: SPACE.lg, display: "flex", alignItems: "center", gap: SPACE.sm }}>
          <CheckIcon />
          <div>
            <div style={{ fontSize: "13.5px", fontWeight: 700, color: COLOR.success }}>ההזמנה אושרה</div>
            <div style={{ fontSize: "11px", color: COLOR.textSecondary }}>מספר הזמנה: {booking.confirmationNumber}</div>
          </div>
        </div>
      ) : null}

      <Card>
        <div style={{ fontSize: "15px", fontWeight: 700, color: COLOR.textPrimary, marginBottom: SPACE.sm, minWidth: 0, overflowWrap: "anywhere" }}>{booking.title}</div>
        {booking.address ? <div style={{ fontSize: "12px", color: COLOR.textSecondary, marginBottom: SPACE.sm, minWidth: 0, overflowWrap: "anywhere" }}>{booking.address}</div> : null}
        <Row label="תאריך הגעה" value={fmt(booking.checkIn)} />
        {booking.checkOut ? <Row label="תאריך עזיבה" value={fmt(booking.checkOut)} /> : null}
        {booking.guests ? <Row label="אורחים" value={String(booking.guests)} /> : null}
        {booking.category === "hotel" && booking.hotelPriceAmount != null ? (
          <Row label="מחיר המלון" value={<Money text={formatMoney(booking.hotelPriceAmount, booking.hotelPriceCurrency ?? "ILS")} />} badge={booking.status === "cancelled" && hotelEffectiveCost(booking) === 0 ? "הוחזר במלואו" : "נוסף כהוצאה"} last />
        ) : booking.totalPrice ? (
          <Row label="סכום כולל" value={<Money text={booking.totalPrice} />} badge="שולם במלואו" last />
        ) : null}
      </Card>

      {canHaveDeposit && booking.status !== "cancelled" ? (
        <div>
          <h2 style={{ margin: 0, fontSize: "13.5px", fontWeight: 700, color: COLOR.textPrimary, marginBottom: SPACE.sm }}>פיקדון</h2>
          {linkedDeposits.length === 0 ? (
            <SecondaryButton
              onClick={() =>
                router.push(`/wallet/deposit/new?bookingId=${booking.id}&title=${encodeURIComponent(`פיקדון - ${booking.title}`)}`)
              }
            >
              + הוספת פיקדון
            </SecondaryButton>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: SPACE.xs }}>
              {linkedDeposits.map((d) => (
                <Card key={d.id}>
                  <div {...pressable(() => router.push(`/wallet/deposit/new?edit=${d.id}`))} style={{ cursor: "pointer" }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                      <span style={{ fontSize: "13px", fontWeight: 700, color: COLOR.textPrimary, minWidth: 0, overflowWrap: "anywhere" }}>{d.title}</span>
                      <span style={{ fontSize: "14px", fontWeight: 700, color: COLOR.textPrimary }}>
                        <Money text={formatMoney(d.amount, d.currency)} />
                      </span>
                    </div>
                    <div style={{ fontSize: "11px", color: COLOR.textSecondary, marginTop: "2px" }}>
                      {d.status === "pending" ? `ניתן ב-${d.dateGiven}` : `הוחזר ב-${d.returnedDate}`}
                    </div>
                  </div>
                  {d.status === "pending" ? (
                    <button
                      type="button"
                      onClick={() => handleMarkDepositReturned(d.id, d.title)}
                      style={{ width: "100%", marginTop: SPACE.sm, padding: "9px", borderRadius: "10px", background: `${COLOR.success}1A`, border: `1px solid ${COLOR.success}55`, color: COLOR.success, fontSize: "12px", fontWeight: 700, cursor: "pointer" }}
                    >
                      ✓ סמן כהוחזר
                    </button>
                  ) : (
                    <Badge tone="success">✓ הוחזר</Badge>
                  )}
                </Card>
              ))}
            </div>
          )}
        </div>
      ) : null}

      <div style={{ display: "flex", gap: SPACE.sm }}>
        <SecondaryButton onClick={() => setEditing(true)}>עריכת הפרטים</SecondaryButton>
        {booking.status !== "cancelled" ? <SecondaryButton onClick={handleViewConfirmation}>צפייה באישור ההזמנה</SecondaryButton> : null}
      </div>

      {booking.status !== "cancelled" ? (
        <DangerButton onClick={handleCancel}>ביטול הזמנה</DangerButton>
      ) : (
        <SecondaryButton onClick={() => router.push("/bookings")}>חזרה להזמנות שלי</SecondaryButton>
      )}
      <button
        type="button"
        onClick={handleDelete}
        style={{ width: "100%", padding: "13px", borderRadius: "12px", background: "none", border: `1px solid ${COLOR.danger}55`, color: COLOR.danger, fontSize: "13.5px", fontWeight: 700, cursor: "pointer" }}
      >
        מחיקת ההזמנה לצמיתות
      </button>

      {editing ? (
        <EditBookingSheet
          booking={booking}
          onClose={() => setEditing(false)}
          onSave={(patch) => {
            // החזר שנרשם בביטול חייב להישאר תקף מול מחיר/מטבע ששונו בעריכה:
            // מטבע אחר — ההחזר מתאפס (אין המרה אמינה) ומבקשים לעדכן; מחיר נמוך
            // מההחזר — ההחזר מוגבל למחיר ("הוחזר במלואו").
            let refundNote: string | null = null;
            if (booking.status === "cancelled" && booking.refundAmount) {
              const nextCurrency = patch.hotelPriceCurrency ?? booking.hotelPriceCurrency;
              const nextPrice = "hotelPriceAmount" in patch ? patch.hotelPriceAmount : booking.hotelPriceAmount;
              if (nextCurrency !== booking.hotelPriceCurrency) {
                patch = { ...patch, refundAmount: undefined };
                refundNote = "מטבע המלון השתנה — ההחזר אופס. עדכנו אותו בכפתור 'עדכון ההחזר'.";
              } else if (nextPrice != null && booking.refundAmount > nextPrice) {
                patch = { ...patch, refundAmount: nextPrice };
                refundNote = "ההחזר הוגבל למחיר החדש של המלון.";
              }
            }
            const updated = updateBooking(booking.id, patch);
            if (updated) {
              setBooking(updated);
              if (updated.category === "hotel") syncHotelExpense(updated, store.expenses, store.saveExpense, store.deleteExpense);
              if (refundNote) store.showToast(refundNote);
            }
            setEditing(false);
          }}
        />
      ) : null}
      {refundSheet ? <CancelHotelSheet booking={booking} mode={refundSheet} onClose={() => setRefundSheet(null)} onConfirm={applyRefund} /> : null}
      <ToastBar toast={store.toast} />
    </ScreenShell>
  );
}

const FLIGHT_STATUS_TABS: { key: FlightStatus; label: string }[] = (Object.keys(FLIGHT_STATUS_LABEL) as FlightStatus[]).map((key) => ({ key, label: FLIGHT_STATUS_LABEL[key] }));

function EditBookingSheet({ booking, onClose, onSave }: { booking: Booking; onClose: () => void; onSave: (patch: Partial<Omit<Booking, "id">>) => void }) {
  const store = useWalletStore();
  const [title, setTitle] = useState(booking.title);
  const [address, setAddress] = useState(booking.address ?? "");
  const [checkIn, setCheckIn] = useState(booking.checkIn.slice(0, 10));
  const [checkOut, setCheckOut] = useState(booking.checkOut?.slice(0, 10) ?? "");
  const [guests, setGuests] = useState(booking.guests ? String(booking.guests) : "");
  const [totalPrice, setTotalPrice] = useState(booking.totalPrice ?? "");
  const [phone, setPhone] = useState(booking.phone ?? "");
  // מחיר-מלון אמיתי (סכום+מטבע+אמצעי-תשלום), ניתן-לעריכה גם כאן — לא רק
  // ביצירה — לפי אותו עיקרון "תמיד עריכה, לא משהו קבוע".
  const [hotelAmount, setHotelAmount] = useState(booking.hotelPriceAmount != null ? amountToInput(booking.hotelPriceAmount) : "");
  const [hotelCurrency, setHotelCurrency] = useState(booking.hotelPriceCurrency ?? (store.hydrated ? store.localCurrency.currencyCode : "usd"));
  const [hotelMethod, setHotelMethod] = useState<PaymentMethod>(booking.hotelPriceMethod ?? "cash");
  // לפי העיקרון "תמיד עריכה, לא משהו קבוע" — גם השדות החדשים (שעת-איסוף/
  // מספר-טיסה/שעת-המראה/סטטוס) ניתנים לעריכה כאן, לא רק בעת יצירה.
  const [pickupTime, setPickupTime] = useState(booking.pickupTime ?? "");
  // הלוך-חזור באותה הזמנה — ניתן-לעריכה גם כאן, אותו עיקרון.
  const [isRoundTrip, setIsRoundTrip] = useState(booking.isRoundTrip ?? false);
  const [returnPickupTime, setReturnPickupTime] = useState(booking.returnPickupTime ?? "");
  const [flightNumber, setFlightNumber] = useState(booking.flightNumber ?? "");
  const [departTime, setDepartTime] = useState(booking.departTime ?? "");
  const [flightStatus, setFlightStatus] = useState<FlightStatus>(booking.flightStatus ?? "on_time");

  // אותם כללי-תאריכים בדיוק כמו ביצירה חדשה (bookings-data.ts): מלון —
  // תאריך-סיום חובה; הסעה הלוך-חזור — תאריך-חזרה חובה; רכב — לא חובה;
  // טיסה / הסעה בכיוון אחד / אטרקציה — אין תאריך-סיום (מוסתר ונמחק בשמירה).
  // הזמנה ישנה שכבר יש לה תאריך-סיום שומרת אותו (מוצג כ"לא חובה") — ר' bookingEditEndDateMode.
  const endDateMode = bookingEditEndDateMode(booking, isRoundTrip);
  const endDateLabel = bookingEndDateLabel(booking.category, isRoundTrip, endDateMode);
  const datesError = bookingDatesError(booking.category, isRoundTrip, checkIn, checkOut, endDateMode);
  // מחיר ריק = הסרת המחיר (מותר). מחיר לא-תקין/שלילי חוסם שמירה — אחרת נשמר
  // בשקט "בלי מחיר" וההוצאה המקושרת נמחקת.
  const hotelAmountError = booking.category === "hotel" && hotelAmount.trim() ? amountInputError(hotelAmount) : null;
  const hotelPrice = booking.category === "hotel" && hotelAmount.trim() && !hotelAmountError ? parseAmountInput(hotelAmount) : undefined;
  const formError = !title.trim() ? "יש להזין כותרת להזמנה" : datesError || (hotelAmountError ? `מחיר המלון: ${hotelAmountError}` : null);
  const canSave = !formError;
  const submitLock = useSubmitLock();

  const dialogRef = useDialog(onClose);
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 200, display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
      <div onClick={onClose} style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.6)" }} />
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-label={"עריכת ההזמנה"} tabIndex={-1} style={{ position: "relative", width: "100%", maxWidth: "480px", background: "#0e1930", borderTop: "1px solid rgba(120,150,200,0.2)", borderTopLeftRadius: "20px", borderTopRightRadius: "20px", padding: "16px", maxHeight: "85vh", overflowY: "auto", display: "flex", flexDirection: "column", gap: SPACE.md }}>
        <div style={{ fontSize: "15px", fontWeight: 800, color: "#f4f6fb" }}>עריכת פרטי ההזמנה</div>
        <Field label="כותרת">
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} style={inputStyle} />
        </Field>
        <Field label="כתובת (לא חובה)">
          <input value={address} onChange={(e) => setAddress(e.target.value)} maxLength={200} style={inputStyle} />
        </Field>
        <div style={{ display: "flex", gap: SPACE.sm }}>
          <div style={{ flex: 1 }}>
            <Field label={BOOKING_START_DATE_LABEL[booking.category]}>
              <input type="date" value={checkIn} onChange={(e) => setCheckIn(e.target.value)} style={inputStyle} />
            </Field>
          </div>
          {endDateLabel ? (
            <div style={{ flex: 1 }}>
              <Field label={endDateLabel}>
                <input type="date" value={checkOut} min={checkIn || undefined} onChange={(e) => setCheckOut(e.target.value)} style={inputStyle} />
              </Field>
            </div>
          ) : null}
        </div>
        <Field label="מספר אורחים (לא חובה)">
          <input type="number" min={1} value={guests} onChange={(e) => setGuests(e.target.value)} style={inputStyle} />
        </Field>
        {booking.category === "hotel" ? (
          <Field label="מחיר המלון (לא חובה) — נכנס אוטומטית כהוצאה">
            <div style={{ display: "flex", gap: SPACE.sm }}>
              <div style={{ width: "120px", flexShrink: 0 }}>
                <CurrencyPickerButton selectedCode={hotelCurrency} onSelect={setHotelCurrency} priorityCodes={defaultCurrencyPriority(store.hydrated ? store.localCurrency.currencyCode : undefined)} />
              </div>
              <input type="text" inputMode="decimal" aria-label="מחיר המלון" aria-invalid={hotelAmountError ? true : undefined} aria-describedby={hotelAmountError ? "booking-edit-error" : undefined} value={hotelAmount} onChange={(e) => setHotelAmount(e.target.value)} onFocus={(e) => e.target.select()} placeholder="סכום" style={{ ...inputStyle, flex: 1, minWidth: 0, textAlign: "left" }} />
            </div>
            <div style={{ display: "flex", gap: SPACE.sm, marginTop: SPACE.sm }}>
              <button
                type="button"
                onClick={() => setHotelMethod("cash")}
                style={{ flex: 1, padding: "8px", borderRadius: "10px", background: hotelMethod === "cash" ? `${COLOR.primary}22` : COLOR.cardElevated, border: `1px solid ${hotelMethod === "cash" ? COLOR.primary : COLOR.border}`, color: hotelMethod === "cash" ? COLOR.primaryLight : COLOR.textSecondary, fontSize: "11.5px", fontWeight: 700, cursor: "pointer" }}
              >
                מזומן
              </button>
              <button
                type="button"
                onClick={() => setHotelMethod("credit")}
                style={{ flex: 1, padding: "8px", borderRadius: "10px", background: hotelMethod === "credit" ? `${COLOR.primary}22` : COLOR.cardElevated, border: `1px solid ${hotelMethod === "credit" ? COLOR.primary : COLOR.border}`, color: hotelMethod === "credit" ? COLOR.primaryLight : COLOR.textSecondary, fontSize: "11.5px", fontWeight: 700, cursor: "pointer" }}
              >
                כרטיס אשראי
              </button>
            </div>
          </Field>
        ) : (
          <Field label="סכום כולל (לא חובה)">
            <input value={totalPrice} onChange={(e) => setTotalPrice(e.target.value)} maxLength={40} placeholder="לדוגמה: ₪1,850" style={inputStyle} />
          </Field>
        )}
        <Field label="טלפון (לא חובה)">
          <input value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={30} style={inputStyle} />
        </Field>

        {booking.category === "transport" ? (
          <>
            <Field label={isRoundTrip ? "שעת איסוף להלוך (לא חובה)" : "שעת איסוף (לא חובה)"}>
              <input type="time" value={pickupTime} onChange={(e) => setPickupTime(e.target.value)} style={inputStyle} />
            </Field>
            <button
              type="button"
              onClick={() => setIsRoundTrip((v) => !v)}
              style={{ display: "flex", alignItems: "center", gap: "8px", padding: "10px 12px", borderRadius: "10px", background: isRoundTrip ? `${COLOR.primary}22` : COLOR.cardElevated, border: `1px solid ${isRoundTrip ? COLOR.primary : COLOR.border}`, color: isRoundTrip ? COLOR.primaryLight : COLOR.textSecondary, fontSize: "13px", fontWeight: 700, cursor: "pointer" }}
            >
              <span aria-hidden style={{ width: "18px", height: "18px", borderRadius: "5px", border: `2px solid ${isRoundTrip ? COLOR.primary : COLOR.textSecondary}`, background: isRoundTrip ? COLOR.primary : "transparent", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "12px", color: "#fff", flexShrink: 0 }}>
                {isRoundTrip ? "✓" : ""}
              </span>
              הזמנה הלוך-חזור (גם חזרה)
            </button>
            {isRoundTrip ? (
              <Field label="שעת איסוף לחזרה (לא חובה)">
                <input type="time" value={returnPickupTime} onChange={(e) => setReturnPickupTime(e.target.value)} style={inputStyle} />
              </Field>
            ) : null}
          </>
        ) : null}

        {booking.category === "flight" ? (
          <>
            <div style={{ display: "flex", gap: SPACE.sm }}>
              <div style={{ flex: 1 }}>
                <Field label="מספר טיסה (לא חובה)">
                  <input value={flightNumber} onChange={(e) => setFlightNumber(e.target.value)} maxLength={20} placeholder="לדוגמה: LY 082" style={inputStyle} />
                </Field>
              </div>
              <div style={{ flex: 1 }}>
                <Field label="שעת המראה (לא חובה)">
                  <input type="time" value={departTime} onChange={(e) => setDepartTime(e.target.value)} style={inputStyle} />
                </Field>
              </div>
            </div>
            <Field label="סטטוס הטיסה">
              <PillTabs options={FLIGHT_STATUS_TABS} value={flightStatus} onChange={setFlightStatus} />
            </Field>
          </>
        ) : null}

        {formError ? (
          <div id="booking-edit-error" role="alert" style={{ color: COLOR.danger, fontSize: "12.5px" }}>
            {formError}
          </div>
        ) : null}
        <PrimaryButton
          disabled={!canSave}
          onClick={() =>
            canSave &&
            submitLock.lock() &&
            onSave({
              title: title.trim(),
              address: address.trim() || undefined,
              checkIn,
              checkOut: bookingCheckOutToSave(booking.category, isRoundTrip, checkOut, endDateMode),
              guests: guests ? Number(guests) : undefined,
              totalPrice: booking.category !== "hotel" && totalPrice.trim() ? totalPrice.trim() : undefined,
              phone: phone.trim() || undefined,
              pickupTime: booking.category === "transport" && pickupTime ? pickupTime : undefined,
              isRoundTrip: booking.category === "transport" && isRoundTrip ? true : undefined,
              returnPickupTime: booking.category === "transport" && isRoundTrip && returnPickupTime ? returnPickupTime : undefined,
              flightNumber: booking.category === "flight" && flightNumber.trim() ? flightNumber.trim() : undefined,
              departTime: booking.category === "flight" && departTime ? departTime : undefined,
              flightStatus: booking.category === "flight" ? flightStatus : undefined,
              hotelPriceAmount: hotelPrice != null && hotelPrice > 0 ? hotelPrice : undefined,
              hotelPriceCurrency: hotelPrice != null && hotelPrice > 0 ? hotelCurrency : undefined,
              hotelPriceMethod: hotelPrice != null && hotelPrice > 0 ? hotelMethod : undefined,
            })
          }
        >
          שמירה
        </PrimaryButton>
      </div>
    </div>
  );
}

function fmt(iso: string) {
  return new Date(iso).toLocaleDateString("he-IL", { day: "2-digit", month: "2-digit", year: "numeric" });
}

function Row({ label, value, badge, last }: { label: string; value: React.ReactNode; badge?: string; last?: boolean }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 0", borderBottom: last ? "none" : `1px solid ${COLOR.border}` }}>
      <span style={{ fontSize: "12.5px", color: COLOR.textSecondary }}>{label}</span>
      <span style={{ display: "flex", alignItems: "center", gap: SPACE.sm, fontSize: "13px", fontWeight: 700, color: COLOR.textPrimary }}>
        {value}
        {badge ? <Badge tone="success">{badge}</Badge> : null}
      </span>
    </div>
  );
}

type RefundKind = "none" | "partial" | "full";

/**
 * ביטול הזמנת מלון ששולמה (החלטת בעל האפליקציה, 2026-12-19): שואלים אם התקבל
 * החזר וכמה. ההחזר נשמר בהזמנה (refundAmount), והוצאת-המלון המקושרת מתעדכנת
 * למחיר פחות ההחזר — כך עלות הטיול בדוחות ויתרות הארנק/הכרטיס יורדות בהתאם.
 * משמש גם לעדכון ההחזר אחרי הביטול (ההחזר הגיע מאוחר / הסכום השתנה).
 */
function CancelHotelSheet({ booking, mode, onClose, onConfirm }: { booking: Booking; mode: "cancel" | "edit"; onClose: () => void; onConfirm: (refundAmount: number | undefined) => void }) {
  const price = booking.hotelPriceAmount ?? 0;
  const currency = booking.hotelPriceCurrency ?? "ILS";
  const existing = booking.refundAmount ?? 0;
  const [kind, setKind] = useState<RefundKind>(existing <= 0 ? "none" : existing >= price ? "full" : "partial");
  const [text, setText] = useState(existing > 0 && existing < price ? amountToInput(existing) : "");
  const [error, setError] = useState<string | null>(null);

  function confirm() {
    if (kind === "none") return onConfirm(undefined);
    if (kind === "full") return onConfirm(price);
    const inputError = amountInputError(text);
    if (inputError) return setError(inputError);
    const amount = parseAmountInput(text);
    if (amount >= price) return setError(`החזר חלקי חייב להיות קטן מהמחיר (${formatMoney(price, currency)}). אם הוחזר הכל — בחרו "החזר מלא".`);
    onConfirm(amount);
  }

  const after = kind === "full" ? 0 : kind === "partial" && !amountInputError(text) ? Math.max(0, price - parseAmountInput(text)) : price;
  return (
    <Sheet title={mode === "cancel" ? "ביטול ההזמנה" : "עדכון ההחזר"} onClose={onClose}>
      <div style={{ display: "flex", flexDirection: "column", gap: SPACE.md }}>
        <div style={{ fontSize: "12.5px", color: COLOR.textSecondary, lineHeight: 1.6 }}>
          המלון שולם {formatMoney(price, currency)}. האם קיבלתם החזר על הביטול?
        </div>
        <PillSelect
          options={["none", "partial", "full"] as const}
          value={kind}
          onChange={(v) => {
            setKind(v);
            setError(null);
          }}
          labels={{ none: "לא התקבל החזר", partial: "החזר חלקי", full: "החזר מלא" }}
        />
        {kind === "partial" ? (
          <Field label={`סכום ההחזר (${currency})`}>
            <input
              inputMode="decimal"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setError(null);
              }}
              aria-invalid={!!error}
              aria-describedby={error ? "refund-error" : undefined}
              style={inputStyle}
            />
          </Field>
        ) : null}
        {error ? (
          <div id="refund-error" role="alert" style={{ color: COLOR.danger, fontSize: "12px" }}>
            {error}
          </div>
        ) : null}
        <div style={{ fontSize: "12px", color: COLOR.textSecondary }}>
          העלות בפועל שתירשם בטיול: <Money text={formatMoney(after, currency)} />
          {after === 0 ? " — ההוצאה תוסר מהארנק" : ""}
        </div>
        {mode === "cancel" ? <DangerButton onClick={confirm}>ביטול ההזמנה</DangerButton> : <PrimaryButton onClick={confirm}>שמירה</PrimaryButton>}
        <SecondaryButton onClick={onClose}>{mode === "cancel" ? "חזרה בלי לבטל" : "סגירה"}</SecondaryButton>
      </div>
    </Sheet>
  );
}
