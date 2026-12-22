"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ScreenShell, ScreenHeader, PrimaryButton, COLOR, SPACE, RADIUS } from "../../design-system";
import { CurrencyPickerButton } from "../../pickers";
import { MONEY_SOURCE_LABEL, formatMoney, today, parseAmountInput, amountInputError, type MoneySource } from "../../wallet-data";
import { useWalletStore } from "../../wallet-store";
import { useSubmitLock } from "../../use-submit-lock";

const QUICK_AMOUNTS = [500, 1000, 2000, 5000];
const SOURCES: MoneySource[] = ["cash_from_home", "atm_withdrawal", "transfer", "refund", "extra_income", "other"];

export default function AddMoneyScreen() {
  const router = useRouter();
  const store = useWalletStore();
  const [currency, setCurrency] = useState("ILS");
  // טקסט גולמי (לא type="number") — כדי ש-"1,5" לא ייבלע בשקט כ-0.
  const [amountText, setAmountText] = useState("");
  const parsedAmount = parseAmountInput(amountText);
  const amount = Number.isFinite(parsedAmount) ? parsedAmount : 0;
  const [source, setSource] = useState<MoneySource>("cash_from_home");
  const [error, setError] = useState<string | null>(null);
  const submitLock = useSubmitLock();

  if (!store.hydrated) return null;

  function handleSubmit() {
    if (submitLock.isLocked()) return;
    const amountError = amountInputError(amountText);
    if (amountError) return setError(amountError);
    setError(null);
    submitLock.lock();
    store.addMoney(currency, amount, source, today(), "");
    router.push("/wallet");
  }

  return (
    <ScreenShell>
      <ScreenHeader title="הוספת כסף" />
      <CurrencyPickerButton selectedCode={currency} onSelect={(c) => setCurrency(c)} priorityCodes={store.balances.map((b) => b.code)} />

      <div style={{ textAlign: "center", padding: `${SPACE.xl}px 0` }}>
        <input
          type="text"
          inputMode="decimal"
          value={amountText}
          onChange={(e) => {
            setAmountText(e.target.value);
            if (error) setError(null);
          }}
          onFocus={(e) => e.target.select()}
          placeholder="0"
          aria-label="סכום"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "add-money-error" : undefined}
          style={{
            width: "100%",
            textAlign: "center",
            fontSize: "36px",
            fontWeight: 700,
            color: COLOR.textPrimary,
            background: "transparent",
            border: "none",
            outline: "none",
          }}
        />
        {amount > 0 ? <div style={{ fontSize: "13px", color: COLOR.textSecondary, marginTop: SPACE.xs, overflowWrap: "anywhere" }}>{formatMoney(amount, currency)}</div> : null}
      </div>

      <div style={{ display: "flex", gap: SPACE.sm }}>
        {QUICK_AMOUNTS.map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => {
              setAmountText(String(Math.round((amount + q) * 100) / 100));
              setError(null);
            }}
            style={{ flex: 1, padding: "10px 0", borderRadius: `${RADIUS.pill}px`, background: COLOR.card, border: `1px solid ${COLOR.border}`, color: COLOR.textPrimary, fontSize: "13px", fontWeight: 700, cursor: "pointer" }}
          >
            {q.toLocaleString()}
          </button>
        ))}
      </div>

      <div>
        <div style={{ fontSize: "12.5px", fontWeight: 600, color: COLOR.textSecondary, marginBottom: SPACE.sm }}>שיטת פעולה</div>
        <div style={{ display: "flex", flexDirection: "column", gap: SPACE.xs }}>
          {SOURCES.map((s) => (
            <label key={s} style={{ display: "flex", alignItems: "center", gap: SPACE.sm, padding: "10px 12px", borderRadius: "12px", background: COLOR.card, border: `1px solid ${source === s ? COLOR.primary : COLOR.border}`, cursor: "pointer" }}>
              <input type="radio" name="wallet-add-source" checked={source === s} onChange={() => setSource(s)} />
              <span style={{ fontSize: "13px", color: COLOR.textPrimary }}>{MONEY_SOURCE_LABEL[s]}</span>
            </label>
          ))}
        </div>
      </div>

      {error ? (
        <div id="add-money-error" role="alert" style={{ color: COLOR.danger, fontSize: "12.5px" }}>
          {error}
        </div>
      ) : null}
      <PrimaryButton onClick={handleSubmit}>
        הוספת כסף
      </PrimaryButton>
    </ScreenShell>
  );
}
