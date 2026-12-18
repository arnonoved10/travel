"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ScreenShell, ScreenHeader, Card, Field, PrimaryButton, Money, COLOR, SPACE, inputStyle } from "../../design-system";
import { CurrencyPickerButton } from "../../pickers";
import { formatMoney, today, nowTime, defaultCurrencyPriority, parseAmountInput, amountInputError, amountToInput, MAX_AMOUNT } from "../../wallet-data";
import { useWalletStore } from "../../wallet-store";
import { useSubmitLock } from "../../use-submit-lock";

export default function ConvertScreen() {
  return (
    <Suspense fallback={null}>
      <ConvertForm />
    </Suspense>
  );
}

function ConvertForm() {
  const router = useRouter();
  const store = useWalletStore();
  const searchParams = useSearchParams();
  const editId = searchParams.get("edit");
  const editing = store.hydrated ? store.conversions.find((c) => c.id === editId) ?? null : null;
  const isEditMode = !!editId;

  // "from" מתמלא-מראש ממטבע-המקור שבו המשתמש כבר היה (למשל לחיצה על
  // "המרה" ממסך פרטי-מטבע ספציפי) — לפי בקשה מפורשת שלא יהיה צורך לבחור
  // אותו שוב מאפס בכל פעם. "to" מתמלא כברירת-מחדל במטבע המקומי של הטיול
  // הפעיל (בדרך כלל לאן שבאמת ממירים אליו), אך נשאר לגמרי ניתן-לעריכה.
  const fromParam = searchParams.get("from");
  const [from, setFrom] = useState(fromParam ? fromParam.toUpperCase() : "USD");
  const [to, setTo] = useState("JPY");
  // טקסט גולמי (לא type="number") — כדי ש-"1,5" לא ייבלע בשקט כ-0.
  const [fromText, setFromText] = useState("");
  const [toText, setToText] = useState("");
  const fromAmount = parseAmountInput(fromText) || 0;
  const toAmount = parseAmountInput(toText) || 0;
  const [date, setDate] = useState(today());
  const [time, setTime] = useState(nowTime());
  const [error, setError] = useState<string | null>(null);
  // עמלה אופציונלית (ריק = 0) — כמו בחלונית ההמרה במסך /wallet; לא ערך קבוע.
  const [feeText, setFeeText] = useState("");
  const [feeError, setFeeError] = useState<string | null>(null);
  const prefilled = useRef(false);
  const toTouched = useRef(false);
  const submitLock = useSubmitLock();
  function selectTo(code: string) {
    toTouched.current = true;
    setTo(code);
  }

  useEffect(() => {
    if (editing && !prefilled.current) {
      prefilled.current = true;
      setFrom(editing.fromCurrency);
      setTo(editing.toCurrency);
      setFromText(amountToInput(editing.fromAmount));
      setToText(amountToInput(editing.toAmount));
      setFeeText(editing.fee != null ? amountToInput(editing.fee) : "");
      const [d, t] = editing.dateTime.includes("T") ? editing.dateTime.split("T") : [editing.dateTime, nowTime()];
      setDate(d!);
      setTime((t ?? nowTime()).slice(0, 5));
    }
  }, [editing]);

  useEffect(() => {
    if (store.hydrated && !isEditMode && !toTouched.current && store.localCurrency.currencyCode !== from) {
      setTo(store.localCurrency.currencyCode);
    }
  }, [store.hydrated, store.localCurrency.currencyCode, isEditMode, from]);

  const marketRate = store.hydrated ? store.convertAmount(1, from, to) : null;
  const rateStillLoading = store.rates.status === "loading";
  const rateUnavailable = !rateStillLoading && marketRate == null;

  const effectiveToAmount = toAmount > 0 ? toAmount : marketRate != null ? Math.round(fromAmount * marketRate * 100) / 100 : 0;

  if (!store.hydrated) return null;
  if (isEditMode && !editing) {
    return (
      <ScreenShell>
        <ScreenHeader title="עריכת המרה" />
        <Card style={{ textAlign: "center", color: COLOR.textSecondary }}>ההמרה לא נמצאה</Card>
        <PrimaryButton onClick={() => router.push("/wallet")}>חזרה לארנק</PrimaryButton>
      </ScreenShell>
    );
  }

  const canSubmit = effectiveToAmount > 0 && fromAmount > 0;

  function handleSubmit() {
    if (submitLock.isLocked()) return;
    const feeErr = feeText.trim() === "" ? null : amountInputError(feeText, { allowZero: true });
    if (feeErr) return setFeeError(feeErr);
    const fee = feeText.trim() === "" ? 0 : parseAmountInput(feeText);
    setFeeError(null);
    // סכום לא-ריק אבל לא-תקין (דו-משמעי / 1e3 / שלילי / ענק) — הודעה מדויקת, לא "יש להזין סכום גדול מ-0".
    const fromErr = fromText.trim() !== "" ? amountInputError(fromText) : null;
    if (fromErr) return setError(fromErr);
    if (toText.trim() !== "") {
      const toErr = amountInputError(toText);
      if (toErr) return setError(`הסכום שיתקבל: ${toErr}`);
    }
    if (effectiveToAmount > MAX_AMOUNT) return setError(`הסכום שיתקבל גדול מדי — המקסימום הוא ${MAX_AMOUNT.toLocaleString("en-US")}`);
    if (!canSubmit) {
      if (rateStillLoading) return setError("שער ההמרה עדיין נטען — נסו שוב בעוד רגע");
      if (rateUnavailable) return setError(`אין שער חי זמין ל-${to} כרגע — יש להזין ידנית את הסכום שהתקבל בפועל בשדה "אל"`);
      return setError(fromAmount > 0 ? "יש להזין סכום תקין שיתקבל" : "יש להזין סכום גדול מ-0 להמרה");
    }
    const dateTime = `${date}T${time}:00`;
    submitLock.lock();
    const ok = isEditMode
      ? store.updateConversion(editId!, from, fromAmount, to, effectiveToAmount, fee, "", dateTime)
      : store.convertCurrency(from, fromAmount, to, effectiveToAmount, fee, "", dateTime);
    if (!ok) {
      submitLock.release();
      return setError("היתרה במטבע המקור אינה מספיקה");
    }
    router.push("/wallet");
  }

  function handleDelete() {
    if (!editing) return;
    if (!confirm(`למחוק את ההמרה ל-${to}?`)) return;
    // המסך נסגר מיד — ההודעה עם "בטל" עוברת למסך הארנק.
    store.deleteConversion(editing.id, { carryToNextScreen: true });
    router.push("/wallet");
  }

  return (
    <ScreenShell>
      <ScreenHeader title={isEditMode ? "עריכת המרה" : "המרת מטבע"} />

      <Card>
        <div style={{ fontSize: "11.5px", color: COLOR.textSecondary, marginBottom: SPACE.sm }}>מהם</div>
        <div style={{ display: "flex", alignItems: "center", gap: SPACE.sm }}>
          <CurrencyPickerButton selectedCode={from} onSelect={setFrom} priorityCodes={defaultCurrencyPriority(store.localCurrency.currencyCode)} />
          <input type="text" inputMode="decimal" aria-label="הסכום להמרה" aria-invalid={error && !(fromAmount > 0) ? true : undefined} aria-describedby={error ? "convert-error" : undefined} value={fromText} onChange={(e) => { setFromText(e.target.value); setError(null); }} onFocus={(e) => e.target.select()} placeholder="0" style={{ ...inputStyle, width: "110px", textAlign: "left" }} />
        </div>
      </Card>

      <div style={{ textAlign: "center" }}>
        <button
          type="button"
          onClick={() => {
            setFrom(to);
            selectTo(from);
          }}
          aria-label="החלפה"
          style={{ width: "40px", height: "40px", borderRadius: "50%", background: COLOR.primary, border: "none", color: "#fff", cursor: "pointer" }}
        >
          ⇅
        </button>
      </div>

      <Card>
        <div style={{ fontSize: "11.5px", color: COLOR.textSecondary, marginBottom: SPACE.sm }}>אל</div>
        <div style={{ display: "flex", alignItems: "center", gap: SPACE.sm }}>
          <CurrencyPickerButton selectedCode={to} onSelect={selectTo} priorityCodes={defaultCurrencyPriority(store.localCurrency.currencyCode)} />
          <input type="text" inputMode="decimal" aria-label="הסכום שמתקבל" value={toText !== "" ? toText : effectiveToAmount ? String(effectiveToAmount) : ""} onChange={(e) => { setToText(e.target.value); setError(null); }} onFocus={(e) => e.target.select()} style={{ ...inputStyle, width: "110px", textAlign: "left" }} />
        </div>
      </Card>

      {marketRate != null ? (
        <div style={{ fontSize: "11.5px", color: COLOR.textSecondary, textAlign: "center" }}>שער המרה: 1 {from} = {marketRate.toFixed(2)} {to}</div>
      ) : rateStillLoading ? (
        <div style={{ fontSize: "11.5px", color: COLOR.textSecondary, textAlign: "center" }}>טוען שער המרה...</div>
      ) : rateUnavailable ? (
        <div style={{ fontSize: "11.5px", color: COLOR.warning, textAlign: "center" }}>אין שער חי זמין ל-{to} כרגע — הזינו ידנית את הסכום שהתקבל בפועל</div>
      ) : null}

      <Card style={{ display: "flex", justifyContent: "space-between" }}>
        <span style={{ fontSize: "12px", color: COLOR.textSecondary }}>סכום שיתקבל</span>
        <span style={{ fontSize: "14px", fontWeight: 700, color: COLOR.textPrimary }}>
          <Money text={formatMoney(effectiveToAmount, to)} />
        </span>
      </Card>
      <Field label="עמלה (לא חובה)">
        <input
          type="text"
          inputMode="decimal"
          value={feeText}
          onChange={(e) => {
            setFeeText(e.target.value);
            setFeeError(null);
          }}
          onFocus={(e) => e.target.select()}
          placeholder="0"
          aria-invalid={feeError ? true : undefined}
          aria-describedby={feeError ? "convert-fee-error" : undefined}
          style={{ ...inputStyle, textAlign: "left", ...(feeError ? { borderColor: COLOR.danger } : {}) }}
        />
      </Field>
      {feeError ? (
        <div id="convert-fee-error" role="alert" style={{ color: COLOR.danger, fontSize: "12.5px" }}>
          {feeError}
        </div>
      ) : null}

      <div style={{ display: "flex", gap: SPACE.sm }}>
        <div style={{ flex: 1 }}>
          <Field label="תאריך">
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={inputStyle} />
          </Field>
        </div>
        <div style={{ flex: 1 }}>
          <Field label="שעה">
            <input type="time" value={time} onChange={(e) => setTime(e.target.value)} style={inputStyle} />
          </Field>
        </div>
      </div>

      {error ? (
        <div id="convert-error" role="alert" style={{ color: COLOR.danger, fontSize: "12.5px", textAlign: "center" }}>
          {error}
        </div>
      ) : null}
      <PrimaryButton onClick={handleSubmit}>{rateStillLoading && !canSubmit ? "טוען שער המרה..." : isEditMode ? "עדכון ההמרה" : "המר עכשיו"}</PrimaryButton>
      {isEditMode ? (
        <button type="button" onClick={handleDelete} style={{ width: "100%", padding: "13px", borderRadius: "12px", background: "none", border: `1px solid ${COLOR.danger}55`, color: COLOR.danger, fontSize: "13.5px", fontWeight: 700, cursor: "pointer" }}>
          מחיקת ההמרה
        </button>
      ) : null}
    </ScreenShell>
  );
}
