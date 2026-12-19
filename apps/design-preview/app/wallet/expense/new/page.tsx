"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ScreenShell, ScreenHeader, PillTabs, IconPill, Field, PrimaryButton, Card, CameraIcon, inputStyle, textareaStyle, COLOR, SPACE } from "../../../design-system";
import { CurrencyPickerButton } from "../../../pickers";
import { runDemoReceiptOcrAction } from "../../../actions";
import { readAiReceiptConsent } from "../../../receipt-ai-consent";
import { compressImageFile, today, nowTime, defaultCurrencyPriority, allCategories, addCustomCategory, categoryColor, CATEGORY_GROUPS, BUILTIN_CATEGORIES, type Category, type PaymentMethod, type Expense, parseAmountInput, amountInputError, amountToInput, MAX_AMOUNT } from "../../../wallet-data";
import { useSubmitLock } from "../../../use-submit-lock";
import { useWalletStore } from "../../../wallet-store";
import { getImage } from "../../../image-store";
import { SplitFields, emptySplitState, splitFieldsForSave, type SplitFormState } from "../split-fields";
import { ME_ID } from "../../../split-logic";

const CATEGORY_COLOR: Record<string, string> = { מלון: COLOR.primary, מסעדות: COLOR.warning, תחבורה: "#4f8fe0", פעילויות: COLOR.success, קניות: "#e0699a", אחר: COLOR.textSecondary };
const METHOD_TABS: { key: PaymentMethod; label: string }[] = [
  { key: "cash", label: "מזומן" },
  { key: "credit", label: "כרטיס אשראי" },
];

/**
 * מסך "הוספת/עריכת הוצאה" (20) — הלוגיקה (כולל צילום-קבלה + OCR אמיתי דרך
 * Tesseract, ר' actions.ts) זהה-במדויק ללוגיקה שהייתה בחלונית-ההוצאה
 * הישנה בתוך wallet/page.tsx (חילוץ, לא שכתוב). מסך זה הוא כעת המקור היחיד
 * ליצירה *וגם* לעריכה (?edit=<id>) — הדיאלוג הישן ב-wallet/page.tsx הוסר
 * כדי שלא יהיו שני מימושים מקבילים שיכולים להתבדר זה מזה (בדיוק הבאג
 * שתוקן קודם בהמרת-מטבע).
 */
export default function AddExpenseScreen() {
  return (
    <Suspense fallback={null}>
      <AddExpenseForm />
    </Suspense>
  );
}

function AddExpenseForm() {
  const router = useRouter();
  const store = useWalletStore();
  const searchParams = useSearchParams();
  const editId = searchParams.get("edit");
  const editing = store.hydrated ? store.expenses.find((e) => e.id === editId) ?? null : null;
  const isEditMode = !!editId;

  const [title, setTitle] = useState("");
  const [merchant, setMerchant] = useState("");
  const [category, setCategory] = useState<Category>("אחר");
  const [categories, setCategories] = useState<Category[]>(BUILTIN_CATEGORIES);
  const [addingCategory, setAddingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [categoryError, setCategoryError] = useState<string | null>(null);
  // קטגוריות מאורגנות בקבוצות (CATEGORY_GROUPS) — כל קטגוריה-מותאמת-אישית
  // שהמשתמש הוסיף בעצמו (לא חלק מהחבילות המובנות) מקובצת תחת "שלי" בסוף,
  // כדי שתישאר נגישה-לבחירה-חוזרת בדיוק כמו קודם. openGroup עוקב אחרי
  // הקטגוריה הנבחרת, כדי שהטופס ייפתח תמיד על הקבוצה הנכונה (גם בעריכה).
  const groupedCategories = useMemo(() => {
    const custom = categories.filter((c) => !BUILTIN_CATEGORIES.includes(c));
    // הוצאה ישנה עם קטגוריה-שטוחה שהפכה עכשיו לשם-קבוצה (למשל "תחבורה"
    // מלפני שהתפצלה לתת-סעיפים) לא תימצא באף קבוצה — מוסיפים אותה בכל
    // זאת תחת "שלי" כדי שהעריכה עדיין תציג ותאפשר לבחור אותה, ולא "תיעלם".
    const known = new Set([...BUILTIN_CATEGORIES, ...custom]);
    const mineItems = known.has(category) ? custom : [...custom, category];
    return mineItems.length > 0 ? [...CATEGORY_GROUPS, { label: "שלי", items: mineItems }] : CATEGORY_GROUPS;
  }, [categories, category]);
  const [openGroup, setOpenGroup] = useState<string>(() => groupedCategories.find((g) => g.items.includes("אחר"))?.label ?? CATEGORY_GROUPS[0]!.label);
  useEffect(() => {
    const g = groupedCategories.find((g) => g.items.includes(category));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- open the group of a category set programmatically (edit prefill / OCR)
    if (g) setOpenGroup(g.label);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the category changes; re-running on group list changes would close a group the user opened manually
  }, [category]);
  const [currency, setCurrency] = useState("USD");
  const [amount, setAmount] = useState("");
  const [tip, setTip] = useState("");
  const [tipMode, setTipMode] = useState<"included" | "separate">("included");
  const [date, setDate] = useState(today());
  const [time, setTime] = useState(nowTime());
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [cardId, setCardId] = useState<string | undefined>(undefined);
  const [notes, setNotes] = useState("");
  const [receiptDataUrl, setReceiptDataUrl] = useState<string | null>(null);
  const [ocrState, setOcrState] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [aiConsent, setAiConsent] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads localStorage after mount to avoid an SSR hydration mismatch
    setAiConsent(readAiReceiptConsent());
  }, []);
  const [autoFilled, setAutoFilled] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  // ?shared=1 (מגיע ממסך השותפים) פותח את הטופס ישר במצב "הוצאה משותפת".
  const [split, setSplit] = useState<SplitFormState>(() => ({ ...emptySplitState(), shared: searchParams.get("shared") === "1" }));
  const splitDefaulted = useRef(false);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const prefilled = useRef(false);
  const currencyTouched = useRef(false);
  const submitLock = useSubmitLock();

  useEffect(() => {
    if (typeof window !== "undefined" && window.location.search.includes("autoCamera=1")) {
      cameraInputRef.current?.click();
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- custom categories live in localStorage; read after mount for SSR-safe hydration
    setCategories(allCategories());
  }, []);

  function handleAddCategory() {
    const name = newCategoryName.trim();
    if (!name) return setCategoryError("יש להזין שם לקטגוריה");
    setCategoryError(null);
    addCustomCategory(name);
    setCategories(allCategories());
    setCategory(name);
    setOpenGroup("שלי");
    setNewCategoryName("");
    setAddingCategory(false);
  }

  // ברירת-מחדל למטבע: המטבע המקומי של יעד הטיול הפעיל — רק אם המשתמש עוד
  // לא שינה אותו ידנית, ורק ביצירה חדשה (לא דורס עריכה קיימת).
  useEffect(() => {
    if (store.hydrated && !isEditMode && !currencyTouched.current) {
      setCurrency(store.localCurrency.currencyCode);
    }
  }, [store.hydrated, store.localCurrency.currencyCode, isEditMode]);

  // מילוי-מראש בעת עריכה
  useEffect(() => {
    if (editing && !prefilled.current) {
      prefilled.current = true;
      setTitle(editing.title);
      setMerchant(editing.merchant ?? "");
      setCategory(editing.category);
      setCurrency(editing.currency);
      setAmount(amountToInput(editing.amount));
      setTip(editing.tipAmount ? amountToInput(editing.tipAmount) : "");
      setDate(editing.date);
      setTime(editing.time ?? nowTime());
      setMethod(editing.paymentMethod === "credit" ? "credit" : "cash");
      setCardId(editing.cardId);
      setNotes(editing.notes ?? "");
      if (editing.splitWith && editing.splitWith.length > 0) {
        splitDefaulted.current = true;
        // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time prefill of the edit form once the stored expense has hydrated
        setSplit({
          shared: true,
          paidBy: editing.paidBy || ME_ID,
          splitWith: editing.splitWith,
          splitMode: editing.splitMode === "custom" ? "custom" : "equal",
          customAmounts: Object.fromEntries(Object.entries(editing.splitAmounts ?? {}).map(([id, v]) => [id, String(v)])),
        });
      }
      if (editing.receiptId) {
        const receiptId = editing.receiptId;
        getImage(receiptId).then((url) => { if (url) setReceiptDataUrl(url); });
      }
    }
  }, [editing]);

  // הגעה עם ?shared=1: משתתפי-ברירת-המחדל = אני + כל השותפים (אחרי שנטענו).
  useEffect(() => {
    if (!store.hydrated || splitDefaulted.current || isEditMode) return;
    splitDefaulted.current = true;
    setSplit((prev) => (prev.shared && prev.splitWith.length === 0 ? { ...prev, splitWith: [ME_ID, ...store.companions.map((c) => c.id)] } : prev));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.hydrated]);

  // ברירת-מחדל לכרטיס: הכרטיס הראשי (אם קיים) כשמשלמים באשראי ולא נבחר
  // כרטיס במפורש — נגזר בזמן-רינדור (במקום effect שמסנכרן state), ותמיד
  // undefined כשאמצעי-התשלום אינו אשראי.
  const selectedCardId = method === "credit" ? cardId ?? store.cards.find((c) => c.isPrimary)?.id ?? store.cards[0]?.id : undefined;

  async function handleReceiptFile(file: File) {
    setOcrState("loading");
    try {
      const compressed = await compressImageFile(file);
      setReceiptDataUrl(compressed);
      const base64 = compressed.split(",")[1] ?? "";
      const ocr = await runDemoReceiptOcrAction(base64, "image/jpeg", readAiReceiptConsent());
      if (ocr.ok && ocr.fields.length > 0) {
        const filled: string[] = [];
        for (const f of ocr.fields) {
          if (!f.extractedValue) continue;
          const name = f.fieldName.toLowerCase();
          if ((name.includes("amount") || name.includes("total")) && !amount) {
            const num = f.extractedValue.replace(/[^\d.]/g, "");
            if (num) {
              setAmount(num);
              filled.push("סכום");
            }
          } else if ((name.includes("merchant") || name.includes("vendor")) && !merchant) {
            setMerchant(f.extractedValue);
            filled.push("בית עסק");
          }
        }
        setAutoFilled(filled);
        setOcrState("done");
      } else {
        setOcrState(ocr.ok ? "done" : "error");
      }
    } catch {
      setOcrState("error");
    }
  }

  // הוצאות קודמות לבחירה מהירה — שמות ייחודיים, האחרון-שנרשם מכל שם, כדי
  // שלא יצטרכו להקליד "עיסוי"/"מסאז'" מחדש בכל פעם שחוזרים על אותה הוצאה.
  const recentExpenseSuggestions = useMemo(() => {
    const seen = new Map<string, Expense>();
    for (const e of store.expenses) {
      const key = e.title.trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.set(key, e);
    }
    return Array.from(seen.values()).slice(0, 8);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.expenses.length]);

  function pickSuggestion(e: Expense) {
    setTitle(e.title);
    setCategory(e.category);
    setMerchant(e.merchant ?? "");
    setCurrency(e.currency);
    currencyTouched.current = true;
  }

  if (!store.hydrated) return null;
  if (isEditMode && !editing) {
    return (
      <ScreenShell>
        <ScreenHeader title="עריכת הוצאה" />
        <Card style={{ textAlign: "center", color: COLOR.textSecondary }}>ההוצאה לא נמצאה</Card>
        <PrimaryButton onClick={() => router.push("/wallet")}>חזרה לארנק</PrimaryButton>
      </ScreenShell>
    );
  }

  const amountError = amountInputError(amount);
  const tipError = tip.trim() ? amountInputError(tip, { allowZero: true }) : null;
  const TIP_TOO_BIG = "הטיפ לא יכול להיות גדול מהסכום הכולל";
  const amountFieldInvalid = !!error && (error === amountError || error === TIP_TOO_BIG);

  // שותף שילם → זה לא אמצעי-התשלום/הכרטיס שלי: מסתירים את הבחירה ולא
  // שומרים cardId, כדי שההוצאה לא "תנחת" על הכרטיס הראשי שלי.
  const companionPaid = split.shared && split.paidBy !== ME_ID;

  function handleSave() {
    if (submitLock.isLocked()) return;
    if (!title.trim()) return setError("יש להזין שם הוצאה");
    if (amountError) return setError(amountError);
    if (tipError) return setError(`טיפ: ${tipError}`);
    if (tipMode === "included" && tip && parseAmountInput(tip) > parseAmountInput(amount)) return setError(TIP_TOO_BIG);
    if (tipMode === "separate" && parseAmountInput(amount) + (parseAmountInput(tip) || 0) > MAX_AMOUNT) return setError(`הסכום גדול מדי — המקסימום הוא ${MAX_AMOUNT.toLocaleString("en-US")}`);
    const tipForSplit = tip && parseAmountInput(tip) > 0 ? parseAmountInput(tip) : 0;
    const splitResult = splitFieldsForSave(split, tipMode === "separate" ? parseAmountInput(amount) + tipForSplit : parseAmountInput(amount));
    if (!splitResult.ok) return setError(splitResult.error);
    setError(null);
    // הטיפ נשמר תמיד כתת-סכום של amount (עקבי, לא משנה איך המשתמש הזין
    // אותו): במצב "בנפרד" מנרמלים על-ידי הוספת הטיפ ל-amount בזמן השמירה,
    // כדי שיתרת הארנק/כרטיס תרד בדיוק לפי מה שבאמת שולם.
    const tipValue = tip && parseAmountInput(tip) > 0 ? parseAmountInput(tip) : 0;
    const finalAmount = tipMode === "separate" ? parseAmountInput(amount) + tipValue : parseAmountInput(amount);
    submitLock.lock();
    store.saveExpense(
      { title: title.trim(), merchant: merchant || undefined, category, currency, amount: finalAmount, tipAmount: tipValue > 0 ? tipValue : undefined, date, time, paymentMethod: companionPaid ? "other" : method, cardId: companionPaid ? undefined : selectedCardId, notes: notes || undefined, ...splitResult.fields },
      receiptDataUrl,
      editId ?? undefined
    );
    router.push("/wallet");
  }

  function handleDelete() {
    if (!editing) return;
    if (!confirm(`למחוק את ההוצאה "${editing.title}"?`)) return;
    // ההודעה עם "בטל" מוצגת במסך הארנק (המסך הזה יורד מיד).
    store.deleteExpense(editing.id, { carryToNextScreen: true });
    router.push("/wallet");
  }

  return (
    <ScreenShell>
      <ScreenHeader title={isEditMode ? "עריכת הוצאה" : "הוספת הוצאה"} />

      {!isEditMode ? (
        <button
          type="button"
          onClick={() => router.push("/wallet/expense/batch")}
          style={{ background: "none", border: "none", color: COLOR.primaryLight, fontSize: "12px", fontWeight: 700, cursor: "pointer", padding: "9px 0", margin: "-9px 0", textAlign: "start" }}
        >
          יש לי כמה הוצאות להזין ביחד ←
        </button>
      ) : null}

      {!isEditMode && recentExpenseSuggestions.length > 0 ? (
        <div>
          <div style={{ fontSize: "12.5px", fontWeight: 600, color: COLOR.textSecondary, marginBottom: SPACE.sm }}>מהוצאות קודמות</div>
          <div style={{ display: "flex", gap: SPACE.sm, overflowX: "auto" }}>
            {recentExpenseSuggestions.map((e) => (
              <button
                key={e.id}
                type="button"
                onClick={() => pickSuggestion(e)}
                style={{ flexShrink: 0, display: "flex", flexDirection: "column", alignItems: "flex-start", gap: "2px", padding: "8px 13px", borderRadius: "12px", background: COLOR.card, border: `1px solid ${COLOR.border}`, color: COLOR.textPrimary, cursor: "pointer" }}
              >
                <span style={{ fontSize: "12.5px", fontWeight: 700, maxWidth: "160px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{e.title}</span>
                <span style={{ fontSize: "10px", color: COLOR.textSecondary }}>{e.category}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {companionPaid ? null : <PillTabs options={METHOD_TABS} value={method} onChange={setMethod} />}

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
        <input type="text" inputMode="decimal" aria-label="סכום" aria-invalid={amountFieldInvalid ? true : undefined} aria-describedby={amountFieldInvalid ? "expense-error" : undefined} value={amount} onChange={(e) => setAmount(e.target.value)} onFocus={(e) => e.target.select()} placeholder="0" style={{ ...inputStyle, flex: 1, minWidth: 0, textAlign: "left", fontSize: "20px", fontWeight: 700 }} />
      </div>

      <Field label="טיפ (אופציונלי)">
        <div style={{ display: "flex", gap: SPACE.sm }}>
          <input type="text" inputMode="decimal" aria-label="טיפ" aria-invalid={error && tipError ? true : undefined} aria-describedby={error && tipError ? "expense-error" : undefined} value={tip} onChange={(e) => setTip(e.target.value)} onFocus={(e) => e.target.select()} placeholder="0" style={{ ...inputStyle, flex: 1, textAlign: "left" }} />
          <div style={{ display: "flex", borderRadius: "12px", overflow: "hidden", border: `1px solid ${COLOR.border}`, flexShrink: 0 }}>
            <button
              type="button"
              onClick={() => setTipMode("included")}
              style={{ padding: "0 10px", border: "none", background: tipMode === "included" ? COLOR.primary : "transparent", color: tipMode === "included" ? "#fff" : COLOR.textSecondary, fontSize: "11px", fontWeight: 700, cursor: "pointer" }}
            >
              כלול בסכום
            </button>
            <button
              type="button"
              onClick={() => setTipMode("separate")}
              style={{ padding: "0 10px", border: "none", background: tipMode === "separate" ? COLOR.primary : "transparent", color: tipMode === "separate" ? "#fff" : COLOR.textSecondary, fontSize: "11px", fontWeight: 700, cursor: "pointer" }}
            >
              בנפרד
            </button>
          </div>
        </div>
        <div style={{ fontSize: "11px", color: COLOR.textSecondary, marginTop: "4px" }}>
          {tipMode === "included"
            ? "הסכום שלמעלה כולל את הטיפ (למשל: החשבון 100, מתוכם 10 טיפ)"
            : `הטיפ מתווסף לסכום שלמעלה${amount && tip ? ` — סה״כ ישולם: ${((parseAmountInput(amount) || 0) + (parseAmountInput(tip) || 0)).toLocaleString()}` : ""}`}
        </div>
      </Field>

      {method === "credit" && !companionPaid ? (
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

      <div>
        <div style={{ fontSize: "12.5px", fontWeight: 600, color: COLOR.textSecondary, marginBottom: SPACE.sm }}>קטגוריה</div>
        <div style={{ display: "flex", gap: SPACE.sm, overflowX: "auto", marginBottom: SPACE.sm }}>
          {groupedCategories.map((g) => (
            <IconPill
              key={g.label}
              label={g.label}
              icon={<span aria-hidden style={{ width: "14px", height: "14px", borderRadius: "50%", background: categoryColor(g.items[0]!, CATEGORY_COLOR) }} />}
              active={openGroup === g.label}
              onClick={() => {
                setOpenGroup(g.label);
                // קבוצה עם תת-סעיף יחיד (למשל "מלון") — אין מה לבחור בתוכה,
                // אז לחיצה אחת על הקבוצה כבר בוחרת אותו, בדיוק כמו הבחירה
                // השטוחה הישנה. קבוצה עם כמה תת-סעיפים דורשת בחירה נוספת.
                if (g.items.length === 1) setCategory(g.items[0]!);
              }}
            />
          ))}
        </div>
        <div style={{ display: "flex", gap: SPACE.sm, overflowX: "auto" }}>
          {(groupedCategories.find((g) => g.label === openGroup)?.items ?? []).map((c) => (
            <IconPill
              key={c}
              label={c}
              icon={<span aria-hidden style={{ width: "14px", height: "14px", borderRadius: "50%", background: categoryColor(c, CATEGORY_COLOR) }} />}
              active={category === c}
              onClick={() => setCategory(c)}
            />
          ))}
          <IconPill label="+ חדשה" icon={<span style={{ fontSize: "14px", color: COLOR.textSecondary }}>+</span>} onClick={() => setAddingCategory(true)} />
        </div>
        {addingCategory ? (
          <div style={{ display: "flex", gap: SPACE.sm, marginTop: SPACE.sm }}>
            <input
              value={newCategoryName}
              onChange={(e) => {
                setNewCategoryName(e.target.value);
                setCategoryError(null);
              }}
              placeholder="שם קטגוריה חדשה (למשל: מסאז')"
              maxLength={40}
              aria-label="שם קטגוריה חדשה"
              aria-invalid={categoryError ? true : undefined} aria-describedby={categoryError ? "new-category-error" : undefined}
              autoFocus
              style={{ ...inputStyle, flex: 1 }}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleAddCategory();
              }}
            />
            <button
              type="button"
              onClick={handleAddCategory}
              style={{ padding: "0 16px", borderRadius: "12px", background: COLOR.primary, border: "none", color: "#fff", fontSize: "13px", fontWeight: 700, cursor: "pointer" }}
            >
              הוספה
            </button>
          </div>
        ) : null}
        {addingCategory && categoryError ? (
          <div id="new-category-error" role="alert" style={{ color: COLOR.danger, fontSize: "12.5px", marginTop: "4px" }}>
            {categoryError}
          </div>
        ) : null}
      </div>

      <SplitFields
        state={split}
        onChange={setSplit}
        companions={store.companions}
        amount={tipMode === "separate" ? (parseAmountInput(amount) || 0) + (parseAmountInput(tip) || 0) : parseAmountInput(amount) || 0}
        currency={currency}
        tripId={store.tripId}
      />

      <Field label="שם ההוצאה">
        <input value={title} aria-invalid={error === "יש להזין שם הוצאה" ? true : undefined} aria-describedby={error === "יש להזין שם הוצאה" ? "expense-error" : undefined} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="לדוגמה: מסעדת רעמן" style={inputStyle} />
      </Field>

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

      <Field label="הערות (אופציונלי)">
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} style={textareaStyle} />
      </Field>

      <Field label="צרף קבלה">
        {receiptDataUrl ? (
          <div>
            <img src={receiptDataUrl} alt="קבלה" style={{ width: "100%", maxHeight: "180px", objectFit: "contain", borderRadius: "12px", background: "#000" }} />
            {ocrState === "loading" ? <div style={{ fontSize: "11px", color: COLOR.textSecondary, marginTop: "6px" }}>מזהה פרטים מהקבלה...</div> : null}
            {ocrState === "done" && autoFilled.length > 0 ? <div style={{ fontSize: "11px", color: COLOR.success, marginTop: "6px" }}>זוהו אוטומטית: {autoFilled.join(", ")} — יש לוודא שהערכים נכונים</div> : null}
            {ocrState === "error" ? <div style={{ fontSize: "11px", color: COLOR.textSecondary, marginTop: "6px" }}>לא זוהו פרטים אוטומטית — נא להזין ידנית</div> : null}
          </div>
        ) : (
          <div style={{ display: "flex", gap: SPACE.sm }}>
            <button type="button" onClick={() => cameraInputRef.current?.click()} style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: "6px", padding: "11px", borderRadius: "12px", background: `${COLOR.primary}22`, border: `1px solid ${COLOR.primary}55`, color: COLOR.primaryLight, fontSize: "12.5px", fontWeight: 700, cursor: "pointer" }}>
              <CameraIcon size={16} color={COLOR.primaryLight} />
              צילום קבלה
            </button>
            <button type="button" onClick={() => fileInputRef.current?.click()} style={{ flex: 1, padding: "11px", borderRadius: "12px", background: COLOR.card, border: `1px solid ${COLOR.border}`, color: COLOR.textPrimary, fontSize: "12.5px", fontWeight: 700, cursor: "pointer" }}>
              בחירת תמונה קיימת
            </button>
          </div>
        )}
        {!receiptDataUrl ? (
          <div style={{ fontSize: "10.5px", color: COLOR.textSecondary, marginTop: "6px" }}>
            הקבלה נשלחת לזיהוי סכום ובית עסק ואינה נשמרת בשרת. {aiConsent ? "זיהוי חכם מופעל (Anthropic)." : "זיהוי בסיסי — אפשר להפעיל זיהוי חכם בעוד ← הגדרות."}
          </div>
        ) : null}
        <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" style={{ display: "none" }} onChange={(e) => { const f = e.target.files?.[0]; if (f) handleReceiptFile(f); e.target.value = ""; }} />
        <input ref={fileInputRef} type="file" accept="image/*" style={{ display: "none" }} onChange={(e) => { const f = e.target.files?.[0]; if (f) handleReceiptFile(f); e.target.value = ""; }} />
      </Field>

      {error ? <div id="expense-error" role="alert" style={{ color: COLOR.danger, fontSize: "12.5px" }}>{error}</div> : null}
      <PrimaryButton onClick={handleSave}>{isEditMode ? "עדכון הוצאה" : "שמור הוצאה"}</PrimaryButton>
      {isEditMode ? (
        <button type="button" onClick={handleDelete} style={{ width: "100%", padding: "13px", borderRadius: "12px", background: "none", border: `1px solid ${COLOR.danger}55`, color: COLOR.danger, fontSize: "13.5px", fontWeight: 700, cursor: "pointer" }}>
          מחיקת ההוצאה
        </button>
      ) : null}
    </ScreenShell>
  );
}
