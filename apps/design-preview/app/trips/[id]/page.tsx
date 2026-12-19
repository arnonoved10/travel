"use client";

import { useDialog } from "../../use-dialog";
import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ScreenShell, ScreenHeader, Card, ElevatedCard, Badge, PrimaryButton, DangerButton, Field, Money, COLOR, SPACE, ShareIcon, SuitcaseIcon, CalendarIcon, ProfileIcon, ChevronIcon, inputStyle } from "../../design-system";
import { FlagIcon } from "../../country-currency-data";
import { CountryPickerButton } from "../../pickers";
import { findAnyTrip, updateTrip, deleteCustomTrip, setActiveTrip, duplicateTrip, activeTrip, type DemoTrip } from "../../trips-data";
import { loadStops, loadActivities, countActivities, type TripStop } from "../../trip-content";
import { addDaysISO, diffDaysISO, shiftTripContent, countOutOfRange } from "../../trip-stats";
import { DateRangePicker } from "../../date-range-picker";
import { useWalletStore } from "../../wallet-store";
import { formatMoney, today } from "../../wallet-data";
import { myShareOf } from "../../split-logic";
import { shareOrCopy, buildTripShareText, type ShareOutcome } from "../../share-link";
import { ShareFeedback } from "../../share-feedback";
import { ShareTripLinkSheet } from "../../cloud-sync/share-trip-sheet";

export default function TripOverviewScreen() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const [trip, setTrip] = useState<DemoTrip | null | undefined>(undefined);
  const [stops, setStops] = useState<TripStop[]>([]);
  const [activityCount, setActivityCount] = useState(0);
  const [editingDates, setEditingDates] = useState(false);
  const [editingDetails, setEditingDetails] = useState(false);
  const [duplicating, setDuplicating] = useState(false);
  const [sharingLink, setSharingLink] = useState(false);
  const [shareOutcome, setShareOutcome] = useState<ShareOutcome | null>(null);
  const [shareText, setShareText] = useState("");
  // תמיד נקרא (חוקי-Hooks), גם אם הטיול הזה אינו הפעיל — אבל מה שהוא
  // מחזיר שייך תמיד ל"הטיול הפעיל" (currentScopeTripId), ולכן משתמשים בו
  // בפועל רק כש-canEditRoute (למטה) אמיתי, אחרת היינו מציגים תקציב/הוצאות
  // של טיול אחר בטעות.
  const store = useWalletStore();

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads localStorage after mount to avoid an SSR hydration mismatch
    setTrip(findAnyTrip(params.id));
    setStops(loadStops(params.id));
    setActivityCount(countActivities(params.id));
  }, [params.id]);

  if (trip === undefined) return null;
  if (trip === null) {
    return (
      <ScreenShell>
        <ScreenHeader title="הטיול" />
        <Card style={{ textAlign: "center", color: COLOR.textSecondary }}>הטיול לא נמצא</Card>
      </ScreenShell>
    );
  }

  const destinationNames = Array.from(new Set(stops.map((s) => s.city)));
  const missingTransportCount = stops.slice(0, -1).filter((s) => !s.transportToNext.trim()).length;
  const canEditRoute = trip.status === "active";

  async function handleShareTrip() {
    if (!trip) return;
    // טקסט ולא קישור: נתוני הטיול שמורים רק במכשיר הזה — קישור היה מציג "לא נמצא" אצל המקבל.
    const text = buildTripShareText(trip, stops);
    setShareText(text);
    setShareOutcome(await shareOrCopy({ title: trip.name, text }));
  }

  return (
    <ScreenShell>
      <ScreenHeader
        title="סקירת הטיול"
        action={
          <button
            type="button"
            aria-label="שיתוף"
            onClick={() => void handleShareTrip()}
            style={{ width: "40px", height: "40px", borderRadius: "50%", background: COLOR.card, border: `1px solid ${COLOR.border}`, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}
          >
            <ShareIcon />
          </button>
        }
      />
      <ShareFeedback outcome={shareOutcome} text={shareText} onDismiss={() => setShareOutcome(null)} />

      <div style={{ position: "relative", height: "150px", borderRadius: "16px", overflow: "hidden", background: `linear-gradient(160deg, ${COLOR.primary}55, ${COLOR.cardElevated})`, border: `1px solid ${COLOR.border}`, display: "flex", alignItems: "center", justifyContent: "center" }}>
        <FlagIcon countryCode={trip.countryCode} size={56} />
        <span style={{ position: "absolute", top: SPACE.md, insetInlineStart: SPACE.md }}>
          <Badge tone={trip.status === "active" ? "success" : "primary"}>{trip.status === "active" ? "✓ הטיול הפעיל" : trip.status === "completed" ? "הסתיים" : "מתוכנן"}</Badge>
        </span>
      </div>

      {trip.status !== "active" ? (
        <PrimaryButton
          onClick={() => {
            const updated = setActiveTrip(trip.id);
            if (updated) setTrip(updated);
          }}
        >
          הפוך לטיול הפעיל
        </PrimaryButton>
      ) : null}

      <div style={{ display: "flex", alignItems: "center", gap: SPACE.sm }}>
        <FlagIcon countryCode={trip.countryCode} size={22} />
        <span style={{ fontSize: "16px", fontWeight: 700, color: COLOR.textPrimary }}>{trip.name}</span>
        <span style={{ fontSize: "12px", color: COLOR.textSecondary }}>
          {fmt(trip.startDate)} - {fmt(trip.endDate)}
        </span>
      </div>

      <div style={{ display: "flex", gap: SPACE.sm }}>
        <button
          type="button"
          onClick={() => setEditingDetails(true)}
          style={{ flex: 1, padding: "8px 10px", borderRadius: "10px", background: COLOR.card, border: `1px solid ${COLOR.border}`, color: COLOR.textPrimary, fontSize: "12px", fontWeight: 700, cursor: "pointer" }}
        >
          עריכת פרטי הטיול
        </button>
        <button
          type="button"
          onClick={() => setEditingDates(true)}
          style={{ flex: 1, padding: "8px 10px", borderRadius: "10px", background: `${COLOR.primary}22`, border: `1px solid ${COLOR.primary}55`, color: COLOR.primaryLight, fontSize: "12px", fontWeight: 700, cursor: "pointer" }}
        >
          עריכת תאריכים
        </button>
      </div>

      <div style={{ display: "flex", gap: SPACE.sm }}>
        <StatChip icon={<CalendarIcon size={16} />} label={`${trip.nights} לילות`} />
        <StatChip icon={<CalendarIcon size={16} />} label={`${trip.nights + 1} ימים`} />
        <StatChip icon={<ProfileIcon />} label={`${trip.travelers} נוסעים`} onClick={() => setEditingDetails(true)} />
      </div>

      <Card>
        <h2 style={{ margin: 0, fontSize: "14px", fontWeight: 700, color: COLOR.textPrimary, marginBottom: SPACE.md }}>סיכום הטיול</h2>
        <SummaryRow
          label="יעדים"
          value={destinationNames.length > 0 ? destinationNames.join(", ") : trip.name}
          badge={destinationNames.length > 0 ? String(stops.length) : undefined}
          onClick={canEditRoute ? () => router.push("/route") : undefined}
        />
        <SummaryRow label="פעילויות" value="" badge={String(activityCount)} onClick={() => router.push(`/trips/${trip.id}/plan`)} />
        <SummaryRow
          label="תחבורה"
          value={stops.length <= 1 ? "אין מעברים להגדיר" : missingTransportCount === 0 ? "הכול מוגדר" : "חסרה הגדרת תחבורה"}
          badge={stops.length > 1 && missingTransportCount > 0 ? String(missingTransportCount) : undefined}
          onClick={canEditRoute && stops.length > 1 ? () => router.push("/route") : undefined}
        />
        <SummaryRow
          label="תקציב"
          value={!canEditRoute ? "הפכו לטיול הפעיל כדי לנהל תקציב" : !store.hydrated ? "טוען..." : store.budget == null ? "טרם הוגדר תקציב" : "הוצאתי מתוך התקציב"}
          badge={
            canEditRoute && store.hydrated && store.budget != null
              ? (() => {
                  // "החלק שלי" — אותה הגדרה כמו בדוחות ובתקציב (ר' split-logic.ts).
                  const spentILS = store.expenses.reduce((sum, e) => sum + (store.convertAmount(myShareOf(e), e.currency, "ILS") ?? 0), 0);
                  const budgetILS = store.convertAmount(store.budget.amount, store.budget.currency, "ILS");
                  return budgetILS != null ? <Money text={`${formatMoney(spentILS, "ILS")} / ${formatMoney(budgetILS, "ILS")}`} /> : undefined;
                })()
              : undefined
          }
          onClick={canEditRoute ? () => router.push("/wallet/reports") : undefined}
          last
        />
      </Card>

      <Card>
        <h2 style={{ margin: 0, fontSize: "14px", fontWeight: 700, color: COLOR.textPrimary, marginBottom: SPACE.xs }}>כלים לטיול</h2>
        <SummaryRow label="דוח טיול להדפסה / PDF" value="" badge={<ChevronIcon />} onClick={() => router.push(`/trips/${trip.id}/report`)} />
        <SummaryRow label="מלווים וחלוקת הוצאות" value="" badge={<ChevronIcon />} onClick={() => router.push(`/trips/${trip.id}/companions`)} />
        <SummaryRow label="שכפול הטיול לתאריכים חדשים" value="" badge={<ChevronIcon />} onClick={() => setDuplicating(true)} />
        <SummaryRow label="שיתוף בקישור" value="" badge={<ChevronIcon />} onClick={() => setSharingLink(true)} last />
      </Card>

      <div style={{ display: "flex", gap: SPACE.sm }}>
        <DangerButton
          onClick={() => {
            if (confirm(`למחוק את הטיול "${trip.name}"?`)) {
              deleteCustomTrip(trip.id);
              router.push("/trips");
            }
          }}
        >
          מחק טיול
        </DangerButton>
        <PrimaryButton onClick={() => router.push(`/trips/${trip.id}/plan`)}>צפה בתוכנית</PrimaryButton>
      </div>

      {editingDates ? (
        <DateRangePicker
          title="עריכת תאריכי הטיול"
          initialStartDate={trip.startDate}
          initialEndDate={trip.endDate}
          onClose={() => setEditingDates(false)}
          onConfirm={(startDate, endDate) => {
            const updated = updateTrip(trip.id, { startDate, endDate });
            if (updated) setTrip(updated);
            setEditingDates(false);
          }}
        />
      ) : null}

      {editingDetails ? (
        <EditTripDetailsSheet
          trip={trip}
          onClose={() => setEditingDetails(false)}
          onSave={(patch) => {
            const updated = updateTrip(trip.id, patch);
            if (updated) setTrip(updated);
            setEditingDetails(false);
          }}
        />
      ) : null}

      {duplicating ? (
        <DuplicateTripSheet
          trip={trip}
          onClose={() => setDuplicating(false)}
          onCreate={(startDate, endDate) => {
            const created = duplicateTrip(trip.id, startDate, endDate);
            setDuplicating(false);
            if (created) router.push(`/trips/${created.id}`);
            else alert("שכפול הטיול נכשל — הטיול המקורי לא נמצא או שהתאריכים לא תקינים.");
          }}
        />
      ) : null}

      {sharingLink ? <ShareTripLinkSheet trip={trip} onClose={() => setSharingLink(false)} /> : null}
    </ScreenShell>
  );
}

function fmt(iso: string) {
  return new Date(iso).toLocaleDateString("he-IL", { day: "2-digit", month: "2-digit" });
}

/** שכפול טיול (הועבר מ-apps/web .../duplicate): המשתמש בוחר תאריכים
 * לעותק (ברירת-מחדל לסיום: אותו אורך כמו המקור), והמסלול/הפעילויות מוזזים
 * כך שהיום הראשון של המקור נופל על תאריך-ההתחלה החדש. הוצאות/הזמנות לא
 * מועתקות — נאמר במפורש בגיליון כדי שלא יהיה ניחוש. */
function DuplicateTripSheet({ trip, onClose, onCreate }: { trip: DemoTrip; onClose: () => void; onCreate: (startDate: string, endDate: string) => void }) {
  const [range, setRange] = useState<{ start: string; end: string } | null>(null);
  const [picking, setPicking] = useState(false);
  const [content] = useState(() => ({ stops: loadStops(trip.id), activities: loadActivities(trip.id) }));
  const sourceDays = diffDaysISO(trip.startDate, trip.endDate) + 1;
  const activityDays = Object.values(content.activities).filter((l) => l?.length).length;
  // saveCustomTrip הופך עותק שטווח-התאריכים שלו כולל את היום לטיול הפעיל
  // (ומוריד את הפעיל הנוכחי) — מציגים את זה במפורש לפני האישור.
  const [currentActive] = useState(() => activeTrip());
  const todayISO = today();
  const willBecomeActive = !!range && range.start <= todayISO && range.end >= todayISO;

  const outOfRange = range
    ? countOutOfRange(shiftTripContent(content.stops, content.activities, diffDaysISO(trip.startDate, range.start), (p) => p), range.start, range.end)
    : null;

  const dialogRef = useDialog(onClose);
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 200, display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
      <div onClick={onClose} style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.6)" }} />
      <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label="שכפול טיול" style={{ position: "relative", width: "100%", maxWidth: "480px", background: "#0e1930", borderTop: "1px solid rgba(120,150,200,0.2)", borderTopLeftRadius: "20px", borderTopRightRadius: "20px", padding: "16px", maxHeight: "85vh", overflowY: "auto", display: "flex", flexDirection: "column", gap: SPACE.md }}>
        <div style={{ fontSize: "15px", fontWeight: 800, color: "#f4f6fb" }}>שכפול הטיול</div>
        <div style={{ fontSize: "12.5px", color: COLOR.textSecondary, lineHeight: 1.6 }}>
          ייווצר טיול חדש בשם <strong style={{ color: COLOR.textPrimary }}>עותק של {trip.name}</strong> עם אותו יעד ונוסעים, {content.stops.length} תחנות ופעילויות ב-{activityDays} ימים — מוזזים לתאריכים החדשים.
          <br />
          הוצאות, הזמנות, תקציב ורשימת אריזה <strong style={{ color: COLOR.textPrimary }}>לא</strong> מועתקים.
        </div>
        <Field label="תאריכי העותק">
          <button type="button" onClick={() => setPicking(true)} style={{ ...inputStyle, textAlign: "start", cursor: "pointer" }}>
            {range ? `${fmt(range.start)} - ${fmt(range.end)} (${diffDaysISO(range.start, range.end) + 1} ימים)` : "בחירת תאריך התחלה וסיום"}
          </button>
        </Field>
        <div style={{ fontSize: "11.5px", color: COLOR.textSecondary }}>אורך הטיול המקורי: {sourceDays} ימים ({fmt(trip.startDate)} - {fmt(trip.endDate)}). כדי לשמור על אותו אורך, לחצו פעמיים על יום ההתחלה ביומן — תאריך הסיום יושלם אוטומטית.</div>
        {outOfRange && (outOfRange.stops > 0 || outOfRange.activityDays > 0) ? (
          <div style={{ fontSize: "12px", color: COLOR.warning }}>
            שימו לב: {outOfRange.stops > 0 ? `${outOfRange.stops} תחנות` : ""}
            {outOfRange.stops > 0 && outOfRange.activityDays > 0 ? " ו-" : ""}
            {outOfRange.activityDays > 0 ? `פעילויות ב-${outOfRange.activityDays} ימים` : ""} יחרגו מתאריכי העותק. הן יועתקו בכל זאת ותוכלו לערוך אותן בתוכנית.
          </div>
        ) : null}
        {willBecomeActive ? (
          <div role="note" style={{ fontSize: "12px", color: COLOR.warning, lineHeight: 1.6 }}>
            שימו לב: התאריכים שבחרתם כוללים את היום, ולכן העותק יהפוך ל<strong>טיול הפעיל</strong>
            {currentActive && currentActive.id !== trip.id ? <> במקום &quot;{currentActive.name}&quot;</> : currentActive ? <> במקום הטיול הזה</> : null}
            {" "}— הארנק, המסלול והבית יציגו מעכשיו את העותק. אפשר להחזיר את הטיול הקודם כפעיל בכל רגע מסקירת הטיול שלו.
          </div>
        ) : null}
        <PrimaryButton disabled={!range} onClick={() => range && onCreate(range.start, range.end)}>
          יצירת עותק
        </PrimaryButton>
      </div>
      {picking ? (
        <DateRangePicker
          title="תאריכים לעותק הטיול"
          initialStartDate={range?.start}
          initialEndDate={range?.end}
          onClose={() => setPicking(false)}
          onConfirm={(start, end) => {
            // בחירת יום אחד בלבד (התחלה = סיום) מתפרשת כ"תאריך התחלה" — הסיום
            // משלים אוטומטית לאותו אורך כמו המקור, כמו באפליקציה הישנה.
            setRange({ start, end: start === end && sourceDays > 1 ? addDaysISO(start, sourceDays - 1) : end });
            setPicking(false);
          }}
        />
      ) : null}
    </div>
  );
}

function EditTripDetailsSheet({ trip, onClose, onSave }: { trip: DemoTrip; onClose: () => void; onSave: (patch: Partial<Omit<DemoTrip, "id">>) => void }) {
  const [name, setName] = useState(trip.name);
  const [countryCode, setCountryCode] = useState<string | null>(trip.countryCode);
  const [adults, setAdults] = useState(String(trip.adults));
  const [children, setChildren] = useState(String(trip.children));

  const canSave = name.trim().length > 0 && !!countryCode && Number(adults) >= 1;

  const dialogRef = useDialog(onClose);
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 200, display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
      <div onClick={onClose} style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.6)" }} />
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-label={"עריכת פרטי הטיול"} tabIndex={-1} style={{ position: "relative", width: "100%", maxWidth: "480px", background: "#0e1930", borderTop: "1px solid rgba(120,150,200,0.2)", borderTopLeftRadius: "20px", borderTopRightRadius: "20px", padding: "16px", maxHeight: "85vh", overflowY: "auto", display: "flex", flexDirection: "column", gap: SPACE.md }}>
        <div style={{ fontSize: "15px", fontWeight: 800, color: "#f4f6fb" }}>עריכת פרטי הטיול</div>
        <Field label="שם הטיול">
          <input value={name} onChange={(e) => setName(e.target.value)} style={inputStyle} />
        </Field>
        <Field label="יעד">
          <CountryPickerButton selectedCode={countryCode} onSelect={(c) => setCountryCode(c.code)} placeholder="בחר יעד" />
        </Field>
        <Field label="מבוגרים">
          <input type="number" min={1} value={adults} onChange={(e) => setAdults(e.target.value)} style={inputStyle} />
        </Field>
        <Field label="ילדים">
          <input type="number" min={0} value={children} onChange={(e) => setChildren(e.target.value)} style={inputStyle} />
        </Field>
        <PrimaryButton
          disabled={!canSave}
          onClick={() => canSave && countryCode && onSave({ name: name.trim(), countryCode, adults: Number(adults), children: Number(children) || 0 })}
        >
          שמירה
        </PrimaryButton>
      </div>
    </div>
  );
}

function StatChip({ icon, label, onClick }: { icon: React.ReactNode; label: string; onClick?: () => void }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      type={onClick ? "button" : undefined}
      onClick={onClick}
      style={{ display: "flex", alignItems: "center", gap: "6px", padding: "8px 12px", borderRadius: "12px", background: COLOR.card, border: `1px solid ${COLOR.border}`, flex: 1, justifyContent: "center", cursor: onClick ? "pointer" : undefined, fontFamily: "inherit" }}
    >
      {icon}
      <span style={{ fontSize: "12px", fontWeight: 700, color: COLOR.textPrimary }}>{label}</span>
    </Tag>
  );
}

function SummaryRow({ label, value, badge, last, onClick }: { label: string; value: string; badge?: React.ReactNode; last?: boolean; onClick?: () => void }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      type={onClick ? "button" : undefined}
      onClick={onClick}
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        width: "100%",
        padding: "10px 0",
        background: "transparent",
        border: "none",
        borderBottom: last ? "none" : `1px solid ${COLOR.border}`,
        cursor: onClick ? "pointer" : "default",
        fontFamily: "inherit",
        textAlign: "start" as const,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: SPACE.sm }}>
        <SuitcaseIcon size={16} />
        <span style={{ fontSize: "12.5px", color: COLOR.textSecondary }}>{label}</span>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: SPACE.sm }}>
        {value ? <span style={{ fontSize: "12.5px", color: COLOR.textPrimary, fontWeight: 600 }}>{value}</span> : null}
        {badge ? typeof badge === "string" ? <Badge tone="primary">{badge}</Badge> : badge : null}
      </div>
    </Tag>
  );
}
