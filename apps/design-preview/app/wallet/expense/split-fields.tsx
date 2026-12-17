"use client";

import Link from "next/link";
import { COLOR, SPACE, inputStyle, PillTabs } from "../../design-system";
import { companionColor, formatMoney, type Companion, parseAmountInput } from "../../wallet-data";
import { NO_ACTIVE_TRIP_ID } from "../../trips-data";
import { ME_ID, customSplitDifference, splitEqualCents, type SplitMode } from "../../split-logic";

/** מצב-הטופס של חלוקת-הוצאה — מוחזק ע"י טופס-ההוצאה (expense/new). */
export interface SplitFormState {
  shared: boolean;
  paidBy: string;
  splitWith: string[];
  splitMode: SplitMode;
  /** טקסט-קלט גולמי לכל משתתף (מצב "custom"). */
  customAmounts: Record<string, string>;
}

export function emptySplitState(): SplitFormState {
  return { shared: false, paidBy: ME_ID, splitWith: [], splitMode: "equal", customAmounts: {} };
}

/** שדות-החלוקה שיישמרו על ההוצאה, או שגיאה בעברית. הוצאה לא-משותפת
 * מחזירה אובייקט עם כל השדות undefined (= "אני שילמתי, לא משותפת"). */
export function splitFieldsForSave(state: SplitFormState, amount: number): { ok: true; fields: { paidBy?: string; splitWith?: string[]; splitMode?: SplitMode; splitAmounts?: Record<string, number> } } | { ok: false; error: string } {
  if (!state.shared) return { ok: true, fields: { paidBy: undefined, splitWith: undefined, splitMode: undefined, splitAmounts: undefined } };
  if (state.splitWith.length === 0) return { ok: false, error: "יש לבחור לפחות משתתף אחד בחלוקה" };
  if (state.splitWith.length === 1 && state.splitWith[0] === state.paidBy) return { ok: false, error: "הוצאה שמשולמת ומתחלקת רק על אותו אדם אינה משותפת — בטלו את \"הוצאה משותפת\" או הוסיפו משתתפים" };
  if (state.splitMode === "custom") {
    const amounts: Record<string, number> = {};
    for (const id of state.splitWith) {
      const v = parseAmountInput(state.customAmounts[id] || "0"); // ריק = 0, כמו קודם
      if (!Number.isFinite(v) || v < 0) return { ok: false, error: "סכומי החלוקה חייבים להיות מספרים חיוביים" };
      amounts[id] = v;
    }
    const diff = customSplitDifference(amount, amounts, state.splitWith);
    if (diff !== 0) return { ok: false, error: diff > 0 ? `סכומי החלוקה קטנים מסכום ההוצאה ב-${diff.toLocaleString()}` : `סכומי החלוקה גדולים מסכום ההוצאה ב-${Math.abs(diff).toLocaleString()}` };
    return { ok: true, fields: { paidBy: state.paidBy, splitWith: state.splitWith, splitMode: "custom", splitAmounts: amounts } };
  }
  return { ok: true, fields: { paidBy: state.paidBy, splitWith: state.splitWith, splitMode: "equal", splitAmounts: undefined } };
}

const MODE_TABS: { key: SplitMode; label: string }[] = [
  { key: "equal", label: "חלוקה שווה" },
  { key: "custom", label: "סכומים מותאמים" },
];

function Chip({ label, color, active, onClick }: { label: string; color: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      style={{
        flexShrink: 0,
        display: "inline-flex",
        alignItems: "center",
        gap: "6px",
        minHeight: "40px",
        padding: "8px 13px",
        borderRadius: "999px",
        background: active ? `${COLOR.primary}22` : COLOR.card,
        border: `1px solid ${active ? COLOR.primary : COLOR.border}`,
        color: active ? COLOR.primaryLight : COLOR.textSecondary,
        fontSize: "12.5px",
        fontWeight: 700,
        cursor: "pointer",
      }}
    >
      <span aria-hidden style={{ width: "10px", height: "10px", borderRadius: "50%", background: color }} />
      {label}
    </button>
  );
}

export function SplitFields({ state, onChange, companions, amount, currency, tripId }: { state: SplitFormState; onChange: (next: SplitFormState) => void; companions: Companion[]; amount: number; currency: string; tripId: string }) {
  const manageHref = `/trips/${encodeURIComponent(tripId)}/companions`;
  const people = [{ id: ME_ID, name: "אני", color: COLOR.primaryLight }, ...companions.map((c) => ({ id: c.id, name: c.name, color: companionColor(c) }))];
  // משתתף שנשמר על ההוצאה אבל השותף נמחק מאז — עדיין מוצג (כדי שאפשר יהיה
  // להסיר אותו מהחלוקה), לא נעלם בשקט.
  for (const id of [state.paidBy, ...state.splitWith]) {
    if (!people.some((p) => p.id === id)) people.push({ id, name: "שותף שהוסר", color: COLOR.textSecondary });
  }
  const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? "";

  const hasTrip = tripId !== NO_ACTIVE_TRIP_ID;
  if (companions.length === 0 && !state.shared) {
    if (!hasTrip) return null;
    return (
      <div style={{ fontSize: "12px", color: COLOR.textSecondary }}>
        עדיין אין שותפים לטיול הזה לחלוקת הוצאות —{" "}
        <Link href={manageHref} style={{ color: COLOR.primaryLight, fontWeight: 700 }}>
          הוספת שותפים
        </Link>
      </div>
    );
  }

  function toggleParticipant(id: string) {
    const has = state.splitWith.includes(id);
    onChange({ ...state, splitWith: has ? state.splitWith.filter((x) => x !== id) : [...state.splitWith, id] });
  }

  const equalPreview = state.splitWith.length > 0 && amount > 0 ? splitEqualCents(Math.round(amount * 100), state.splitWith) : {};
  const customNumbers: Record<string, number> = {};
  for (const id of state.splitWith) customNumbers[id] = parseAmountInput(state.customAmounts[id] ?? "") || 0;
  const remaining = amount > 0 ? customSplitDifference(amount, customNumbers, state.splitWith) : 0;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: SPACE.md, padding: SPACE.md, borderRadius: "14px", border: `1px solid ${COLOR.border}`, background: COLOR.card }}>
      <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm, cursor: "pointer" }}>
        <span style={{ fontSize: "13.5px", fontWeight: 700, color: COLOR.textPrimary }}>הוצאה משותפת</span>
        <input
          type="checkbox"
          checked={state.shared}
          onChange={(e) => onChange({ ...state, shared: e.target.checked, splitWith: e.target.checked && state.splitWith.length === 0 ? people.map((p) => p.id) : state.splitWith })}
          style={{ width: "20px", height: "20px", accentColor: COLOR.primary }}
        />
      </label>

      {state.shared ? (
        <>
          <div>
            <div style={{ fontSize: "12.5px", fontWeight: 600, color: COLOR.textSecondary, marginBottom: SPACE.sm }}>מי שילם?</div>
            <div role="radiogroup" aria-label="מי שילם" style={{ display: "flex", gap: SPACE.sm, overflowX: "auto" }}>
              {people.map((p) => (
                <Chip key={p.id} label={p.name} color={p.color} active={state.paidBy === p.id} onClick={() => onChange({ ...state, paidBy: p.id })} />
              ))}
            </div>
            {state.paidBy !== ME_ID ? <div style={{ fontSize: "11px", color: COLOR.textSecondary, marginTop: "4px" }}>הסכום לא יורד מהארנק שלך — רק נרשם כחוב בחלוקה</div> : null}
          </div>

          <div>
            <div style={{ fontSize: "12.5px", fontWeight: 600, color: COLOR.textSecondary, marginBottom: SPACE.sm }}>בין מי מתחלקת ההוצאה?</div>
            <div style={{ display: "flex", gap: SPACE.sm, flexWrap: "wrap" }}>
              {people.map((p) => (
                <Chip key={p.id} label={p.name} color={p.color} active={state.splitWith.includes(p.id)} onClick={() => toggleParticipant(p.id)} />
              ))}
            </div>
          </div>

          <PillTabs options={MODE_TABS} value={state.splitMode} onChange={(m) => onChange({ ...state, splitMode: m })} />

          {state.splitWith.length > 0 ? (
            <div style={{ display: "flex", flexDirection: "column", gap: SPACE.sm }}>
              {state.splitWith.map((id) => (
                <div key={id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
                  <span style={{ fontSize: "13px", color: COLOR.textPrimary }}>{nameOf(id)}</span>
                  {state.splitMode === "custom" ? (
                    <input
                      type="text"
                      inputMode="decimal"
                      min={0}
                      aria-label={`הסכום של ${nameOf(id)}`}
                      value={state.customAmounts[id] ?? ""}
                      onChange={(e) => onChange({ ...state, customAmounts: { ...state.customAmounts, [id]: e.target.value } })}
                      onFocus={(e) => e.target.select()}
                      placeholder="0"
                      style={{ ...inputStyle, width: "120px", textAlign: "left" }}
                    />
                  ) : (
                    <span dir="ltr" style={{ fontSize: "13px", fontWeight: 700, color: COLOR.textSecondary }}>
                      {amount > 0 ? formatMoney((equalPreview[id] ?? 0) / 100, currency) : "—"}
                    </span>
                  )}
                </div>
              ))}
              {state.splitMode === "custom" && amount > 0 ? (
                <div style={{ fontSize: "11.5px", fontWeight: 700, color: remaining === 0 ? COLOR.success : COLOR.warning }}>
                  {remaining === 0 ? "החלוקה מאוזנת" : remaining > 0 ? `נותר לחלק: ${formatMoney(remaining, currency)}` : `חולק יותר מדי: ${formatMoney(Math.abs(remaining), currency)}`}
                </div>
              ) : null}
            </div>
          ) : null}

          {hasTrip ? (
            <Link href={manageHref} style={{ fontSize: "12px", color: COLOR.primaryLight, fontWeight: 700 }}>
              ניהול שותפים וסגירת חשבונות ←
            </Link>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
