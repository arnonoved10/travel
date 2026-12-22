"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ScreenShell, ScreenHeader, Card, Badge, PrimaryButton, EditIcon, TrashIcon, COLOR, SPACE, pressable } from "../../design-system";
import { type CreditCardInfo, parseAmountInput } from "../../wallet-data";
import { useWalletStore } from "../../wallet-store";
import { ToastBar } from "../../toast-bar";

const CARD_COLORS = ["#7C3AED", "#4f8fe0", "#34D399", "#EF4444"];

export default function CreditCardsScreen() {
  return (
    <Suspense fallback={null}>
      <CreditCardsScreenInner />
    </Suspense>
  );
}

function CreditCardsScreenInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const store = useWalletStore();
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [nickname, setNickname] = useState("");
  const [issuer, setIssuer] = useState("Visa");
  const [last4, setLast4] = useState("");
  const [creditLimit, setCreditLimit] = useState("");
  const [formError, setFormError] = useState<{ field: "nickname" | "last4" | "creditLimit"; message: string } | null>(null);
  const openedFromQuery = searchParams.get("edit");

  useEffect(() => {
    if (openedFromQuery && store.hydrated) {
      const c = store.cards.find((card) => card.id === openedFromQuery);
      if (c) openEditForm(c);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openedFromQuery, store.hydrated]);

  if (!store.hydrated) return null;

  function openAddForm() {
    setEditingId(null);
    setNickname("");
    setIssuer("Visa");
    setLast4("");
    setCreditLimit("");
    setFormError(null);
    setFormOpen(true);
  }

  function openEditForm(c: CreditCardInfo) {
    setEditingId(c.id);
    setNickname(c.nickname);
    setIssuer(c.issuer);
    setLast4(c.last4);
    setCreditLimit(c.creditLimit != null ? String(c.creditLimit) : "");
    setFormError(null);
    setFormOpen(true);
  }

  function handleSubmit() {
    if (!nickname.trim()) return setFormError({ field: "nickname", message: "יש להזין כינוי לכרטיס" });
    if (!/^\d{4}$/.test(last4)) return setFormError({ field: "last4", message: "יש להזין בדיוק 4 ספרות אחרונות של הכרטיס" });
    const creditLimitNum = creditLimit ? parseAmountInput(creditLimit) : undefined;
    if (creditLimitNum != null && !(creditLimitNum > 0)) return setFormError({ field: "creditLimit", message: "מסגרת האשראי חייבת להיות סכום גדול מ-0 (או להשאיר ריק)" });
    setFormError(null);
    if (editingId) {
      const existing = store.cards.find((c) => c.id === editingId);
      store.saveCard(
        { nickname: nickname.trim(), issuer, last4, currency: existing?.currency ?? "ILS", color: existing?.color ?? CARD_COLORS[0]!, isPrimary: existing?.isPrimary ?? false, creditLimit: creditLimitNum },
        editingId
      );
    } else {
      store.saveCard({ nickname: nickname.trim(), issuer, last4, currency: "ILS", color: CARD_COLORS[store.cards.length % CARD_COLORS.length]!, isPrimary: store.cards.length === 0, creditLimit: creditLimitNum });
    }
    setFormOpen(false);
    setEditingId(null);
  }

  function handleDelete(c: CreditCardInfo) {
    if (!confirm(store.cardDeleteConfirmText(c.id))) return;
    store.deleteCard(c.id);
  }

  return (
    <ScreenShell>
      <ScreenHeader title="כרטיסי אשראי" />
      <ToastBar toast={store.toast} />
      <PrimaryButton onClick={() => (formOpen ? setFormOpen(false) : openAddForm())}>{formOpen ? "ביטול" : "+ הוסף כרטיס"}</PrimaryButton>

      {formOpen ? (
        <Card style={{ display: "flex", flexDirection: "column", gap: SPACE.sm }}>
          <input value={nickname} onChange={(e) => { setNickname(e.target.value); setFormError(null); }} placeholder="כינוי הכרטיס" aria-label="כינוי הכרטיס" aria-invalid={formError?.field === "nickname" ? true : undefined} aria-describedby={formError?.field === "nickname" ? "card-form-error" : undefined} style={{ padding: "10px", borderRadius: "10px", background: COLOR.cardElevated, border: `1px solid ${formError?.field === "nickname" ? COLOR.danger : COLOR.border}`, color: COLOR.textPrimary }} />
          <input value={issuer} onChange={(e) => setIssuer(e.target.value)} placeholder="חברה מנפיקה" aria-label="חברה מנפיקה" style={{ padding: "10px", borderRadius: "10px", background: COLOR.cardElevated, border: `1px solid ${COLOR.border}`, color: COLOR.textPrimary }} />
          <input value={last4} onChange={(e) => { setLast4(e.target.value.replace(/\D/g, "").slice(0, 4)); setFormError(null); }} inputMode="numeric" placeholder="4 ספרות אחרונות" aria-label="4 ספרות אחרונות" aria-invalid={formError?.field === "last4" ? true : undefined} aria-describedby={formError?.field === "last4" ? "card-form-error" : undefined} style={{ padding: "10px", borderRadius: "10px", background: COLOR.cardElevated, border: `1px solid ${formError?.field === "last4" ? COLOR.danger : COLOR.border}`, color: COLOR.textPrimary }} />
          <input
            type="text" inputMode="decimal"
            min={0}
            value={creditLimit}
            onChange={(e) => {
              setCreditLimit(e.target.value);
              setFormError(null);
            }}
            onFocus={(e) => e.target.select()}
            placeholder="מסגרת אשראי (לא חובה)"
            aria-label="מסגרת אשראי (לא חובה)"
            aria-invalid={formError?.field === "creditLimit" ? true : undefined}
            aria-describedby={formError?.field === "creditLimit" ? "card-form-error" : undefined}
            style={{ padding: "10px", borderRadius: "10px", background: COLOR.cardElevated, border: `1px solid ${formError?.field === "creditLimit" ? COLOR.danger : COLOR.border}`, color: COLOR.textPrimary }}
          />
          {formError ? (
            <div id="card-form-error" role="alert" style={{ color: COLOR.danger, fontSize: "12.5px" }}>
              {formError.message}
            </div>
          ) : null}
          <PrimaryButton onClick={handleSubmit}>{editingId ? "שמירת שינויים" : "שמור כרטיס"}</PrimaryButton>
        </Card>
      ) : null}

      <div style={{ display: "flex", flexDirection: "column", gap: SPACE.sm }}>
        {store.cards.length === 0 ? (
          <div style={{ fontSize: "12.5px", color: COLOR.textSecondary, padding: "6px 2px" }}>לא נוספו כרטיסי אשראי</div>
        ) : (
          store.cards.map((c) => (
            <Card key={c.id} style={{ display: "flex", alignItems: "center", gap: SPACE.md }}>
              <div {...pressable(() => router.push(`/wallet/cards/${c.id}`))} style={{ display: "flex", alignItems: "center", gap: SPACE.md, flex: 1, minWidth: 0, cursor: "pointer" }}>
                <div style={{ width: "36px", height: "24px", borderRadius: "5px", background: c.color, flexShrink: 0 }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: "13px", fontWeight: 700, color: COLOR.textPrimary }}>
                    {c.issuer} •••• {c.last4}
                  </div>
                  <div style={{ fontSize: "11px", color: COLOR.textSecondary }}>{c.nickname}</div>
                </div>
              </div>
              {c.isPrimary ? (
                <Badge tone="success">מועדף</Badge>
              ) : (
                <button type="button" onClick={() => store.setPrimaryCard(c.id)} style={{ background: "none", border: "none", cursor: "pointer", fontSize: "10.5px", fontWeight: 700, color: COLOR.primaryLight, whiteSpace: "nowrap" }}>
                  הפוך למועדף
                </button>
              )}
              <button type="button" onClick={() => openEditForm(c)} aria-label="עריכת הכרטיס" style={{ background: "none", border: "none", cursor: "pointer", display: "flex", padding: "8px", margin: "-7px -2px" }}>
                <EditIcon />
              </button>
              <button type="button" onClick={() => handleDelete(c)} aria-label="מחיקת הכרטיס" style={{ background: "none", border: "none", cursor: "pointer", display: "flex", padding: "8px", margin: "-7px -2px" }}>
                <TrashIcon size={16} color={COLOR.danger} />
              </button>
            </Card>
          ))
        )}
      </div>
    </ScreenShell>
  );
}
