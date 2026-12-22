"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ScreenShell, ScreenHeader, Card, Badge, Money, PrimaryButton, SecondaryButton, DangerButton, Field, EditIcon, COLOR, SPACE, inputStyle, textareaStyle } from "../../../design-system";
import { Sheet } from "../../../ui-kit";
import { useSubmitLock } from "../../../use-submit-lock";
import { CurrencyPickerButton } from "../../../pickers";
import { getDemoCurrencyRatesAction, type DemoCurrencyResult } from "../../../actions";
import { findAnyTrip, currentScopeTripId, type DemoTrip } from "../../../trips-data";
import {
  SK,
  LOCAL_DATA_CHANGED_EVENT,
  COMPANION_COLORS,
  companionColor,
  formatMoney,
  loadJSON,
  saveJSON,
  tripScopedKey,
  loadCompanions,
  saveCompanions,
  loadSettlements,
  saveSettlements,
  nextId,
  today,
  parseAmountInput,
  amountInputError,
  amountToInput,
  applyBalanceDeltas,
  editBalanceDeltas,
  settlementBalanceDeltas,
  type BalanceDelta,
  type CurrencyBalance,
  type Companion,
  type Expense,
  type Settlement,
} from "../../../wallet-data";
import { ME_ID, computeBalances, suggestTransfers, isSharedExpense, hasInvalidSplit, payerOf, myShareOf, type Transfer } from "../../../split-logic";

/**
 * מסך "שותפים וחלוקת הוצאות" לטיול — ניהול שותפי-טיול, יתרות "מי חייב
 * למי" במטבע-הבסיס של הטיול, הצעת מספר-העברות מינימלי (split-logic.ts)
 * ורישום החזרים ("סמן כסגור"). הכל מקומי (localStorage, לכל טיול בנפרד).
 * נקרא מ-localStorage רק אחרי mount.
 */

type CompanionDraft = { id?: string; name: string; phone: string; email: string; color: string };
type SettlementDraft = { id?: string; fromId: string; toId: string; amount: string; date: string; note: string; adjustWallet: boolean };

export default function TripCompanionsScreen() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const tripId = params.id;

  const [trip, setTrip] = useState<DemoTrip | null | undefined>(undefined);
  const [isWalletTrip, setIsWalletTrip] = useState(false);
  const [companions, setCompanions] = useState<Companion[]>([]);
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [baseCurrency, setBaseCurrency] = useState("ILS");
  const [rates, setRates] = useState<{ status: "loading" | "success" | "error"; data: DemoCurrencyResult | null }>({ status: "loading", data: null });
  const [companionDraft, setCompanionDraft] = useState<CompanionDraft | null>(null);
  const [settlementDraft, setSettlementDraft] = useState<SettlementDraft | null>(null);
  // נעילה נגד לחיצה כפולה על שמירה — משוחררת בכל פתיחה מחדש של חלונית.
  const settlementLock = useSubmitLock();
  const companionLock = useSubmitLock();
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    function reload() {
      setTrip(findAnyTrip(tripId));
      setIsWalletTrip(currentScopeTripId() === tripId);
      setCompanions(loadCompanions(tripId));
      setSettlements(loadSettlements(tripId));
      setExpenses(loadJSON<Expense[]>(tripScopedKey(SK.expenses, tripId), []));
      setBaseCurrency(loadJSON(tripScopedKey(SK.baseCcy, tripId), "ILS"));
    }
    reload();
    // חזרה מטופס-ההוצאה בלי mount מחדש — מרעננים לפי שינוי-נתון אמיתי.
    const onChange = (e: Event) => {
      const key = (e as CustomEvent<{ key?: string }>).detail?.key ?? "";
      if (key.endsWith(`::trip-${tripId}`)) reload();
    };
    window.addEventListener(LOCAL_DATA_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(LOCAL_DATA_CHANGED_EVENT, onChange);
  }, [tripId]);

  useEffect(() => {
    getDemoCurrencyRatesAction()
      .then((res) => setRates({ status: res ? "success" : "error", data: res }))
      .catch(() => setRates({ status: "error", data: null }));
  }, []);

  const sharedExpenses = useMemo(() => expenses.filter(isSharedExpense), [expenses]);
  // חלוקה מותאמת שלא מסתכמת לסכום ההוצאה — לא נכללת ביתרות; מוצגת אזהרה
  // גלויה עם דרך-תיקון, במקום שההוצאה "תיעלם" בשקט מהחישוב.
  const invalidSplitExpenses = useMemo(() => expenses.filter(hasInvalidSplit), [expenses]);

  const result = useMemo(() => {
    const participantIds = [ME_ID, ...companions.map((c) => c.id)];
    return computeBalances({ participantIds, expenses, settlements, baseCurrency, rateToILS: rates.data?.ratesToILS ?? {} });
  }, [companions, expenses, settlements, baseCurrency, rates.data]);
  const transfers = useMemo(() => suggestTransfers(result.net), [result.net]);

  if (trip === undefined) return null;
  if (trip === null) {
    return (
      <ScreenShell>
        <ScreenHeader title="שותפים וחלוקת הוצאות" />
        <Card style={{ textAlign: "center", color: COLOR.textSecondary }}>הטיול לא נמצא</Card>
      </ScreenShell>
    );
  }

  const nameOf = (id: string) => (id === ME_ID ? "אני" : companions.find((c) => c.id === id)?.name ?? "שותף שהוסר");
  const colorOf = (id: string) => {
    if (id === ME_ID) return COLOR.primaryLight;
    const c = companions.find((x) => x.id === id);
    return c ? companionColor(c) : COLOR.textSecondary;
  };
  // מזהים שמופיעים ביתרות אך כבר אינם ברשימת-השותפים (שותף שהוסר בגרסה
  // ישנה / מגיבוי) — מוצגים בכנות במקום להיעלם מהחישוב.
  const balanceIds = [ME_ID, ...companions.map((c) => c.id), ...Object.keys(result.net).filter((id) => id !== ME_ID && !companions.some((c) => c.id === id))];

  // ---------- שותפים ----------
  function openNewCompanion() {
    setFormError(null);
    companionLock.release();
    setCompanionDraft({ name: "", phone: "", email: "", color: COMPANION_COLORS[companions.length % COMPANION_COLORS.length]! });
  }
  function openEditCompanion(c: Companion) {
    setFormError(null);
    companionLock.release();
    setCompanionDraft({ id: c.id, name: c.name, phone: c.phone ?? "", email: c.email ?? "", color: companionColor(c) });
  }
  function saveCompanionDraft() {
    if (!companionDraft || companionLock.isLocked()) return;
    const name = companionDraft.name.trim();
    if (!name) return setFormError("יש להזין שם");
    const sameName = (a: string) => a.trim().toLocaleLowerCase() === name.toLocaleLowerCase();
    if (companions.some((c) => c.id !== companionDraft.id && sameName(c.name))) return setFormError("כבר יש שותף בשם הזה — יש לבחור שם אחר (למשל להוסיף שם משפחה)");
    const email = companionDraft.email.trim();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setFormError("כתובת האימייל אינה תקינה");
    companionLock.lock();
    const fields = { name, phone: companionDraft.phone.trim() || undefined, email: email || undefined, color: companionDraft.color || undefined };
    const next = companionDraft.id
      ? companions.map((c) => (c.id === companionDraft.id ? { ...c, ...fields } : c))
      : [...companions, { id: nextId("cmp"), createdAt: today(), ...fields }];
    setCompanions(next);
    saveCompanions(tripId, next);
    setCompanionDraft(null);
  }
  function companionUsage(id: string): number {
    const inExpenses = expenses.filter((e) => payerOf(e) === id || (e.splitWith ?? []).includes(id)).length;
    const inSettlements = settlements.filter((s) => s.fromId === id || s.toId === id).length;
    return inExpenses + inSettlements;
  }
  function deleteCompanion(id: string) {
    const usage = companionUsage(id);
    if (usage > 0) {
      setFormError(`לא ניתן להסיר — השותף מופיע ב-${usage} הוצאות/החזרים. יש להסיר אותו מהן קודם (עריכת ההוצאה או מחיקת ההחזר).`);
      return;
    }
    if (!confirm(`להסיר את ${nameOf(id)} מהשותפים לטיול?`)) return;
    const next = companions.filter((c) => c.id !== id);
    setCompanions(next);
    saveCompanions(tripId, next);
    setCompanionDraft(null);
  }

  // ---------- החזרים ----------
  function openSettle(t: Transfer) {
    setFormError(null);
    settlementLock.release();
    setSettlementDraft({ fromId: t.fromId, toId: t.toId, amount: amountToInput(t.amount), date: today(), note: "", adjustWallet: true });
  }
  function openEditSettlement(s: Settlement) {
    setFormError(null);
    settlementLock.release();
    // החזר ישן שנרשם לפני האפשרות — לא עדכן את הארנק, וברירת-המחדל בעריכה
    // משקפת את מה שקרה בפועל (לא מפעילה השפעה רטרואקטיבית בשקט).
    setSettlementDraft({ id: s.id, fromId: s.fromId, toId: s.toId, amount: amountToInput(s.amount), date: s.date, note: s.note ?? "", adjustWallet: s.walletAdjusted ?? false });
  }
  /** מעדכן את יתרות-הארנק של הטיול הזה ישירות באחסון (המסך הזה אינו מחזיק
   * את useWalletStore) — אותו מפתח שהארנק קורא ממנו בעלייה. */
  function applyWalletDeltas(deltas: BalanceDelta[]) {
    if (deltas.length === 0) return;
    const key = tripScopedKey(SK.balances, tripId);
    saveJSON(key, applyBalanceDeltas(loadJSON<CurrencyBalance[]>(key, []), deltas, today()));
  }
  function saveSettlementDraft() {
    if (!settlementDraft || settlementLock.isLocked()) return;
    const amountError = amountInputError(settlementDraft.amount);
    if (amountError) return setFormError(amountError);
    const amount = parseAmountInput(settlementDraft.amount);
    if (settlementDraft.fromId === settlementDraft.toId) return setFormError("המשלם והמקבל חייבים להיות שונים");
    settlementLock.lock();
    const existing = settlementDraft.id ? settlements.find((s) => s.id === settlementDraft.id) : undefined;
    const record: Settlement = {
      id: existing?.id ?? nextId("stl"),
      fromId: settlementDraft.fromId,
      toId: settlementDraft.toId,
      amount,
      // החזר קיים נשאר במטבע שבו נרשם; חדש — במטבע-הבסיס הנוכחי.
      currency: existing?.currency ?? baseCurrency,
      date: settlementDraft.date || today(),
      note: settlementDraft.note.trim() || undefined,
      walletAdjusted: (settlementDraft.fromId === ME_ID || settlementDraft.toId === ME_ID) && settlementDraft.adjustWallet ? true : undefined,
    };
    const next = existing ? settlements.map((s) => (s.id === record.id ? record : s)) : [record, ...settlements];
    setSettlements(next);
    saveSettlements(tripId, next);
    applyWalletDeltas(editBalanceDeltas(existing ? settlementBalanceDeltas(existing) : [], settlementBalanceDeltas(record)));
    setSettlementDraft(null);
  }
  function deleteSettlement(id: string) {
    const existing = settlements.find((s) => s.id === id);
    if (!confirm(existing?.walletAdjusted ? "למחוק את רישום ההחזר? היתרות יחושבו מחדש בלעדיו, ויתרת המזומן בארנק תוחזר בהתאם." : "למחוק את רישום ההחזר? היתרות יחושבו מחדש בלעדיו.")) return;
    const next = settlements.filter((s) => s.id !== id);
    setSettlements(next);
    saveSettlements(tripId, next);
    if (existing) applyWalletDeltas(settlementBalanceDeltas(existing, -1));
    setSettlementDraft(null);
  }

  function changeBaseCurrency(code: string) {
    setBaseCurrency(code);
    saveJSON(tripScopedKey(SK.baseCcy, tripId), code);
  }

  const sectionTitle = { fontSize: "13.5px", fontWeight: 700, color: COLOR.textPrimary, marginBottom: SPACE.sm } as const;
  const people = [{ id: ME_ID, name: "אני" }, ...companions.map((c) => ({ id: c.id, name: c.name }))];
  const settlementDraftCurrency = settlementDraft?.id ? settlements.find((s) => s.id === settlementDraft.id)?.currency ?? baseCurrency : baseCurrency;

  return (
    <ScreenShell>
      <ScreenHeader title="שותפים וחלוקת הוצאות" subtitle={trip.name} />

      {/* ---------- שותפים ---------- */}
      <div>
        <div style={sectionTitle}>שותפים לטיול</div>
        <div style={{ display: "flex", flexDirection: "column", gap: SPACE.sm }}>
          <Card style={{ padding: `${SPACE.md}px` }}>
            <div style={{ display: "flex", alignItems: "center", gap: SPACE.sm }}>
              <span aria-hidden style={{ width: "12px", height: "12px", borderRadius: "50%", background: COLOR.primaryLight }} />
              <span style={{ fontSize: "13.5px", fontWeight: 700, color: COLOR.textPrimary }}>אני</span>
              <span style={{ fontSize: "11px", color: COLOR.textSecondary }}>תמיד חלק מהטיול</span>
            </div>
          </Card>
          {companions.map((c) => (
            <Card key={c.id} onClick={() => openEditCompanion(c)} style={{ padding: `${SPACE.md}px` }}>
              <div style={{ display: "flex", alignItems: "center", gap: SPACE.sm }}>
                <span aria-hidden style={{ width: "12px", height: "12px", borderRadius: "50%", background: companionColor(c), flexShrink: 0 }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: "13.5px", fontWeight: 700, color: COLOR.textPrimary, minWidth: 0, overflowWrap: "anywhere" }}>{c.name}</div>
                  {c.phone || c.email ? (
                    <div dir="ltr" style={{ fontSize: "11px", color: COLOR.textSecondary, textAlign: "right", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {[c.phone, c.email].filter(Boolean).join(" · ")}
                    </div>
                  ) : null}
                </div>
                <button type="button" aria-label={`עריכת ${c.name}`} onClick={(e) => { e.stopPropagation(); openEditCompanion(c); }} style={{ background: "none", border: "none", cursor: "pointer", padding: "8px", minWidth: "44px", minHeight: "44px" }}>
                  <EditIcon />
                </button>
              </div>
            </Card>
          ))}
          {companions.length === 0 ? (
            <Card style={{ textAlign: "center", color: COLOR.textSecondary, fontSize: "12.5px" }}>עדיין לא הוספת שותפים לטיול. הוסיפו את מי שנוסע איתכם כדי לחלק הוצאות ולדעת מי חייב למי.</Card>
          ) : null}
          <PrimaryButton onClick={openNewCompanion}>+ הוספת שותף</PrimaryButton>
        </div>
      </div>

      {/* ---------- מטבע החישוב ---------- */}
      <div>
        <div style={sectionTitle}>מטבע החישוב</div>
        <div style={{ display: "flex", alignItems: "center", gap: SPACE.sm }}>
          <div style={{ width: "160px", flexShrink: 0 }}>
            <CurrencyPickerButton selectedCode={baseCurrency} onSelect={changeBaseCurrency} />
          </div>
          <span style={{ fontSize: "11px", color: COLOR.textSecondary }}>מטבע הבסיס של ארנק הטיול — כל היתרות מומרות אליו</span>
        </div>
      </div>

      {/* ---------- יתרות ---------- */}
      <div>
        <div style={sectionTitle}>מי חייב למי</div>
        {invalidSplitExpenses.length > 0 ? (
          <Card style={{ borderColor: COLOR.warning, marginBottom: SPACE.sm, padding: `${SPACE.md}px` }}>
            <div role="alert" style={{ fontSize: "12.5px", fontWeight: 700, color: COLOR.warning, marginBottom: "6px" }}>
              {invalidSplitExpenses.length === 1 ? "הוצאה משותפת אחת לא נכללת בחישוב" : `${invalidSplitExpenses.length} הוצאות משותפות לא נכללות בחישוב`} — סכומי החלוקה שלהן לא מסתכמים לסכום ההוצאה
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
              {invalidSplitExpenses.map((e) => (
                <div key={e.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm, fontSize: "12px", color: COLOR.textPrimary }}>
                  <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>
                    {e.title} · <Money text={formatMoney(e.amount, e.currency)} />
                  </span>
                  {isWalletTrip ? (
                    <button type="button" onClick={() => router.push(`/wallet/expense/new?edit=${encodeURIComponent(e.id)}`)} style={{ background: "none", border: "none", color: COLOR.primaryLight, fontSize: "12px", fontWeight: 700, cursor: "pointer", padding: "6px 0", minHeight: "32px" }}>
                      תיקון החלוקה ←
                    </button>
                  ) : (
                    <span style={{ fontSize: "11px", color: COLOR.textSecondary }}>ניתן לתקן כשהטיול פעיל</span>
                  )}
                </div>
              ))}
            </div>
          </Card>
        ) : null}
        {rates.status === "loading" ? (
          <Card style={{ textAlign: "center", color: COLOR.textSecondary, fontSize: "12.5px" }}>טוען שערי חליפין...</Card>
        ) : sharedExpenses.length === 0 && settlements.length === 0 ? (
          <Card style={{ textAlign: "center", color: COLOR.textSecondary, fontSize: "12.5px" }}>
            אין עדיין הוצאות משותפות. בהוספת הוצאה בארנק סמנו &quot;הוצאה משותפת&quot;, בחרו מי שילם ובין מי היא מתחלקת.
          </Card>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: SPACE.sm }}>
            <Card style={{ padding: `${SPACE.md}px` }}>
              <div style={{ display: "flex", flexDirection: "column", gap: SPACE.sm }}>
                {balanceIds.map((id) => {
                  const net = result.net[id] ?? 0;
                  return (
                    <div key={id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "13px", color: COLOR.textPrimary, minWidth: 0, overflowWrap: "anywhere" }}>
                        <span aria-hidden style={{ width: "10px", height: "10px", borderRadius: "50%", background: colorOf(id), flexShrink: 0 }} />
                        {nameOf(id)}
                      </span>
                      {net > 0 ? (
                        <span style={{ fontSize: "12.5px", fontWeight: 700, color: COLOR.success }}>
                          {id === ME_ID ? "מגיע לי" : "מגיע לו/לה"} <Money text={formatMoney(net, baseCurrency)} />
                        </span>
                      ) : net < 0 ? (
                        <span style={{ fontSize: "12.5px", fontWeight: 700, color: COLOR.danger }}>
                          {id === ME_ID ? "אני חייב/ת" : "חייב/ת"} <Money text={formatMoney(-net, baseCurrency)} />
                        </span>
                      ) : (
                        <span style={{ fontSize: "12.5px", color: COLOR.textSecondary }}>מאוזן</span>
                      )}
                    </div>
                  );
                })}
              </div>
            </Card>
            {rates.status === "error" ? <div style={{ fontSize: "11px", color: COLOR.warning }}>שערי החליפין אינם זמינים כרגע — נכללו רק סכומים ב{baseCurrency}.</div> : null}
            {result.unconvertedCurrencies.length > 0 ? (
              <div style={{ fontSize: "11px", color: COLOR.warning }}>לא נכלל בחישוב: סכומים במטבע {result.unconvertedCurrencies.join(", ")} — אין שער חליפין זמין עבורם.</div>
            ) : null}

            <div style={{ ...sectionTitle, marginTop: SPACE.sm, marginBottom: 0 }}>הצעה לסגירת חשבון</div>
            {transfers.length === 0 ? (
              <Card style={{ textAlign: "center", color: COLOR.success, fontSize: "12.5px" }}>הכל מאוזן — אין העברות פתוחות</Card>
            ) : (
              transfers.map((t) => (
                <Card key={`${t.fromId}-${t.toId}`} style={{ padding: `${SPACE.md}px` }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
                    <span style={{ fontSize: "13px", color: COLOR.textPrimary, minWidth: 0, overflowWrap: "anywhere" }}>
                      <strong>{nameOf(t.fromId)}</strong> משלם/ת ל<strong>{nameOf(t.toId)}</strong>
                    </span>
                    <span style={{ fontSize: "14px", fontWeight: 700, color: COLOR.textPrimary }}>
                      <Money text={formatMoney(t.amount, baseCurrency)} />
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => openSettle(t)}
                    style={{ width: "100%", marginTop: SPACE.sm, padding: "9px", minHeight: "40px", borderRadius: "10px", background: `${COLOR.success}1A`, border: `1px solid ${COLOR.success}55`, color: COLOR.success, fontSize: "12px", fontWeight: 700, cursor: "pointer" }}
                  >
                    ✓ סמן כסגור
                  </button>
                </Card>
              ))
            )}
          </div>
        )}
      </div>

      {/* ---------- החזרים שנרשמו ---------- */}
      {settlements.length > 0 ? (
        <div>
          <div style={sectionTitle}>החזרים שנרשמו</div>
          <div style={{ display: "flex", flexDirection: "column", gap: SPACE.sm }}>
            {settlements.map((s) => (
              <Card key={s.id} onClick={() => openEditSettlement(s)} style={{ padding: `${SPACE.md}px` }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
                  <span style={{ fontSize: "13px", color: COLOR.textPrimary, minWidth: 0, overflowWrap: "anywhere" }}>
                    {nameOf(s.fromId)} ← {nameOf(s.toId)}
                  </span>
                  <span style={{ fontSize: "13px", fontWeight: 700, color: COLOR.textPrimary }}>
                    <Money text={formatMoney(s.amount, s.currency)} />
                  </span>
                </div>
                <div style={{ fontSize: "11px", color: COLOR.textSecondary, marginTop: "2px", overflowWrap: "anywhere" }}>
                  {s.date}
                  {s.note ? ` · ${s.note}` : ""}
                </div>
              </Card>
            ))}
          </div>
        </div>
      ) : null}

      {/* ---------- הוצאות משותפות ---------- */}
      <div>
        <div style={sectionTitle}>הוצאות משותפות</div>
        {isWalletTrip ? (
          <SecondaryButton onClick={() => router.push("/wallet/expense/new?shared=1")} style={{ marginBottom: SPACE.sm }}>
            + הוספת הוצאה משותפת
          </SecondaryButton>
        ) : (
          <div style={{ fontSize: "11px", color: COLOR.textSecondary, marginBottom: SPACE.sm }}>הוספה ועריכה של הוצאות זמינות כשהטיול הזה הוא הטיול הפעיל (הארנק מוצג תמיד לטיול הפעיל).</div>
        )}
        {sharedExpenses.length === 0 ? (
          <Card style={{ textAlign: "center", color: COLOR.textSecondary, fontSize: "12.5px" }}>אין הוצאות משותפות בטיול הזה</Card>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: SPACE.sm }}>
            {sharedExpenses.map((e) => (
              <Card key={e.id} onClick={isWalletTrip ? () => router.push(`/wallet/expense/new?edit=${encodeURIComponent(e.id)}`) : undefined} style={{ padding: `${SPACE.md}px` }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
                  <span style={{ fontSize: "13px", fontWeight: 700, color: COLOR.textPrimary, minWidth: 0, overflowWrap: "anywhere" }}>{e.title}</span>
                  <span style={{ fontSize: "13px", fontWeight: 700, color: COLOR.textPrimary }}>
                    <Money text={formatMoney(e.amount, e.currency)} />
                  </span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: SPACE.sm, flexWrap: "wrap", marginTop: "4px", fontSize: "11px", color: COLOR.textSecondary }}>
                  <span>{e.date}</span>
                  <span>· שילם/ה: {nameOf(payerOf(e))}</span>
                  <span>· מתחלק בין {(e.splitWith ?? []).map(nameOf).join(", ")}</span>
                  {e.splitMode === "custom" ? <Badge tone={hasInvalidSplit(e) ? "warning" : "primary"}>{hasInvalidSplit(e) ? "חלוקה לא מאוזנת" : "חלוקה מותאמת"}</Badge> : null}
                  {(e.splitWith ?? []).includes(ME_ID) ? (
                    <span>
                      · החלק שלי: <Money text={formatMoney(myShareOf(e), e.currency)} />
                    </span>
                  ) : null}
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>

      {/* ---------- חלונית שותף ---------- */}
      {companionDraft ? (
        <Sheet title={companionDraft.id ? "עריכת שותף" : "הוספת שותף"} onClose={() => setCompanionDraft(null)}>
          <div style={{ display: "flex", flexDirection: "column", gap: SPACE.md }}>
            <Field label="שם">
              <input value={companionDraft.name} onChange={(e) => setCompanionDraft({ ...companionDraft, name: e.target.value })} maxLength={60} autoFocus style={inputStyle} />
            </Field>
            <Field label="טלפון (אופציונלי)">
              <input type="tel" dir="ltr" value={companionDraft.phone} onChange={(e) => setCompanionDraft({ ...companionDraft, phone: e.target.value })} maxLength={30} style={{ ...inputStyle, textAlign: "right" }} />
            </Field>
            <Field label="אימייל (אופציונלי)">
              <input type="email" dir="ltr" value={companionDraft.email} onChange={(e) => setCompanionDraft({ ...companionDraft, email: e.target.value })} maxLength={120} style={{ ...inputStyle, textAlign: "right" }} />
            </Field>
            <Field label="צבע">
              <div role="radiogroup" aria-label="צבע" style={{ display: "flex", gap: SPACE.sm, flexWrap: "wrap" }}>
                {COMPANION_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    role="radio"
                    aria-checked={companionDraft.color === color}
                    aria-label={color}
                    onClick={() => setCompanionDraft({ ...companionDraft, color })}
                    style={{ width: "36px", height: "36px", borderRadius: "50%", background: color, border: companionDraft.color === color ? "3px solid #fff" : `1px solid ${COLOR.border}`, cursor: "pointer" }}
                  />
                ))}
              </div>
            </Field>
            {formError ? <div role="alert" style={{ color: COLOR.danger, fontSize: "12.5px" }}>{formError}</div> : null}
            <PrimaryButton onClick={saveCompanionDraft}>{companionDraft.id ? "שמירת שינויים" : "הוספה"}</PrimaryButton>
            {companionDraft.id ? <DangerButton onClick={() => deleteCompanion(companionDraft.id!)}>הסרת השותף</DangerButton> : null}
          </div>
        </Sheet>
      ) : null}

      {/* ---------- חלונית החזר ---------- */}
      {settlementDraft ? (
        <Sheet title={settlementDraft.id ? "עריכת החזר" : "רישום החזר"} onClose={() => setSettlementDraft(null)}>
          <div style={{ display: "flex", flexDirection: "column", gap: SPACE.md }}>
            <Field label="מי שילם">
              <select value={settlementDraft.fromId} onChange={(e) => setSettlementDraft({ ...settlementDraft, fromId: e.target.value })} style={inputStyle}>
                {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
            <Field label="למי">
              <select value={settlementDraft.toId} onChange={(e) => setSettlementDraft({ ...settlementDraft, toId: e.target.value })} style={inputStyle}>
                {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
            <Field label={`סכום (${settlementDraftCurrency})`}>
              <input type="text" inputMode="decimal" aria-label="סכום ההחזר" value={settlementDraft.amount} onChange={(e) => setSettlementDraft({ ...settlementDraft, amount: e.target.value })} onFocus={(e) => e.target.select()} style={{ ...inputStyle, textAlign: "left" }} />
            </Field>
            <Field label="תאריך">
              <input type="date" value={settlementDraft.date} onChange={(e) => setSettlementDraft({ ...settlementDraft, date: e.target.value })} style={inputStyle} />
            </Field>
            <Field label="הערה (אופציונלי)">
              <textarea value={settlementDraft.note} onChange={(e) => setSettlementDraft({ ...settlementDraft, note: e.target.value })} maxLength={300} placeholder="למשל: העברה בביט" style={textareaStyle} />
            </Field>
            {settlementDraft.fromId === ME_ID || settlementDraft.toId === ME_ID ? (
              <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm, cursor: "pointer", minHeight: "44px" }}>
                <span style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                  <span style={{ fontSize: "13px", fontWeight: 700, color: COLOR.textPrimary }}>עדכן את יתרת המזומן בארנק</span>
                  <span style={{ fontSize: "11px", color: COLOR.textSecondary }}>
                    {settlementDraft.fromId === ME_ID ? "הסכום ירד" : "הסכום יתווסף"} {settlementDraft.fromId === ME_ID ? "מיתרת" : "ליתרת"} {settlementDraftCurrency} בארנק הטיול
                  </span>
                </span>
                <input
                  type="checkbox"
                  checked={settlementDraft.adjustWallet}
                  onChange={(e) => setSettlementDraft({ ...settlementDraft, adjustWallet: e.target.checked })}
                  style={{ width: "20px", height: "20px", accentColor: COLOR.primary, flexShrink: 0 }}
                />
              </label>
            ) : null}
            {formError ? <div role="alert" style={{ color: COLOR.danger, fontSize: "12.5px" }}>{formError}</div> : null}
            <PrimaryButton onClick={saveSettlementDraft}>{settlementDraft.id ? "שמירת שינויים" : "רישום ההחזר"}</PrimaryButton>
            {settlementDraft.id ? <DangerButton onClick={() => deleteSettlement(settlementDraft.id!)}>מחיקת ההחזר</DangerButton> : null}
          </div>
        </Sheet>
      ) : null}
    </ScreenShell>
  );
}
