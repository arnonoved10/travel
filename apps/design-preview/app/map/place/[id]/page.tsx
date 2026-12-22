"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { ScreenShell, ScreenHeader, Card, Badge, Field, PrimaryButton, ShareIcon, NavigateIcon, EditIcon, textareaStyle, COLOR, SPACE } from "../../../design-system";
import { FlagIcon, COUNTRY_BY_CODE } from "../../../country-currency-data";
import { loadStops, updateStop, deleteStop, type TripStop } from "../../../trip-content";
import { currentScopeTripId } from "../../../trips-data";
import { shareOrCopy, buildPlaceShareText, osmLink, type ShareOutcome } from "../../../share-link";
import { ShareFeedback } from "../../../share-feedback";
import { StopEditSheet } from "../../../route/stop-edit-sheet";

/** מסך "פרטי מקום" לתחנה במסלול. מציג רק נתונים אמיתיים מהתחנה עצמה (עיר,
 * מדינה, תאריכים, מלון, סטטוס, אטרקציות, מסעדות, קואורדינטות, הערה) — כולם
 * ניתנים לעריכה כאן (גיליון עריכת-התחנה של מסך המסלול + הערה ישירה).
 * הוסרו ערכים קבועים שהיו כאן קודם (דירוג "4.8 ★", "שעות פתיחה 08:00-18:00",
 * תיאורים קבועים ל-4 ערים בלבד, וכפתור "שמירה" שלא נשמר לשום מקום). */
export default function PlaceDetailsScreen() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const [tripId] = useState(() => currentScopeTripId());
  const [stop, setStop] = useState<TripStop | null | undefined>(undefined);
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState("");
  const [noteSaved, setNoteSaved] = useState(false);
  const [shareOutcome, setShareOutcome] = useState<ShareOutcome | null>(null);

  useEffect(() => {
    const found = loadStops(tripId).find((s) => s.id === params.id) ?? null;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads localStorage after mount to avoid an SSR hydration mismatch
    setStop(found);
    setNote(found?.note ?? "");
  }, [params.id, tripId]);

  if (stop === undefined) return null;
  if (stop === null) {
    return (
      <ScreenShell>
        <ScreenHeader title="פרטי מקום" />
        <Card style={{ textAlign: "center", color: COLOR.textSecondary }}>
          התחנה לא נמצאה בטיול הנוכחי.{" "}
          <Link href="/route" style={{ color: COLOR.primaryLight, fontWeight: 700 }}>
            למסלול הטיול
          </Link>
        </Card>
      </ScreenShell>
    );
  }

  const current = stop;
  const countryName = COUNTRY_BY_CODE[current.countryCode]?.nameHe ?? current.countryCode;
  const hasCoords = current.lat != null && current.lon != null;
  const shareText = buildPlaceShareText(current, countryName);
  const noteDirty = note.trim() !== (current.note ?? "");

  function reload(updated: TripStop | null) {
    setStop(updated);
    setNote(updated?.note ?? "");
  }

  function handleSaveNote() {
    reload(updateStop(tripId, current.id, { note: note.trim() || undefined }));
    setNoteSaved(true);
  }

  async function handleShare() {
    // טקסט ולא קישור לאפליקציה: נתוני התחנה שמורים רק במכשיר הזה.
    setShareOutcome(await shareOrCopy({ title: current.city, text: shareText }));
  }

  function openMapsLink() {
    window.open(osmLink(current, countryName), "_blank", "noopener,noreferrer");
  }

  return (
    <ScreenShell>
      <ScreenHeader
        title={current.city}
        subtitle={countryName}
        action={
          <button
            type="button"
            onClick={() => setEditing(true)}
            aria-label="עריכת התחנה"
            style={{ width: "40px", height: "40px", borderRadius: "50%", background: COLOR.card, border: `1px solid ${COLOR.border}`, color: COLOR.textPrimary, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}
          >
            <EditIcon />
          </button>
        }
      />

      <div style={{ position: "relative", height: "140px", borderRadius: "16px", background: `linear-gradient(160deg, ${COLOR.primary}55, ${COLOR.cardElevated})`, border: `1px solid ${COLOR.border}`, display: "flex", alignItems: "center", justifyContent: "center" }}>
        <FlagIcon countryCode={current.countryCode} size={48} />
        {current.status ? (
          <span style={{ position: "absolute", top: SPACE.md, insetInlineStart: SPACE.md }}>
            <Badge tone={current.status === "בוצע" ? "success" : current.status === "מאושר" ? "primary" : "warning"}>{current.status}</Badge>
          </span>
        ) : null}
      </div>

      <ShareFeedback outcome={shareOutcome} text={shareText} onDismiss={() => setShareOutcome(null)} />

      <div style={{ display: "flex", gap: SPACE.sm }}>
        <IconAction icon={<ShareIcon size={17} />} label="שיתוף" onClick={() => void handleShare()} />
        <IconAction icon={<NavigateIcon size={17} />} label="פתיחה במפה" active onClick={openMapsLink} />
        <IconAction icon={<EditIcon />} label="עריכה" onClick={() => setEditing(true)} />
      </div>

      <Card>
        <InfoRow label="מדינה" value={countryName} />
        <InfoRow label="תאריכים" value={fmtRange(current.startDate, current.endDate)} />
        <InfoRow label="מלון" value={current.hotel || null} />
        <InfoRow label="תחבורה לתחנה הבאה" value={current.transportToNext || null} />
        <InfoRow label="מיקום" value={hasCoords ? <span dir="ltr">{current.lat!.toFixed(4)}, {current.lon!.toFixed(4)}</span> : null} emptyLabel="טרם אותר" last />
      </Card>

      <PlaceList title="אטרקציות" items={current.attractions ?? []} onEdit={() => setEditing(true)} />
      <PlaceList title="מסעדות" items={current.restaurants ?? []} onEdit={() => setEditing(true)} />

      <Field label="הערות על המקום">
        <textarea
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
            setNoteSaved(false);
          }}
          placeholder="למשל: מה לא לפספס, טיפים, שעות שבדקתם בעצמכם"
          style={textareaStyle}
        />
      </Field>
      {noteDirty ? (
        <PrimaryButton onClick={handleSaveNote}>שמירת ההערה</PrimaryButton>
      ) : noteSaved ? (
        <div role="status" style={{ fontSize: "12.5px", color: COLOR.success }}>
          ההערה נשמרה
        </div>
      ) : null}

      {editing ? (
        <StopEditSheet
          initial={current}
          onClose={() => setEditing(false)}
          onSave={(patch) => {
            reload(updateStop(tripId, current.id, patch));
            setEditing(false);
          }}
          onDelete={() => {
            if (!confirm(`למחוק את התחנה "${current.city}"?`)) return;
            deleteStop(tripId, current.id);
            router.push("/route");
          }}
        />
      ) : null}
    </ScreenShell>
  );
}

// תאריכי-תחנה הם "YYYY-MM-DD" (UTC חצות) — מציגים ב-UTC כדי שלא יזוזו יום אחורה באזורי-זמן שליליים.
function fmtRange(startDate: string, endDate: string): string {
  const fmt = (iso: string) => (iso ? new Date(iso).toLocaleDateString("he-IL", { day: "numeric", month: "long", timeZone: "UTC" }) : "—");
  return `${fmt(startDate)} – ${fmt(endDate)}`;
}

function InfoRow({ label, value, emptyLabel = "לא הוזן", last }: { label: string; value: React.ReactNode; emptyLabel?: string; last?: boolean }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: SPACE.sm, padding: "8px 0", borderBottom: last ? "none" : `1px solid ${COLOR.border}` }}>
      <span style={{ fontSize: "12.5px", color: COLOR.textSecondary }}>{label}</span>
      <span style={{ fontSize: "13px", fontWeight: 700, color: value ? COLOR.textPrimary : COLOR.textSecondary, textAlign: "end", minWidth: 0 }}>{value || emptyLabel}</span>
    </div>
  );
}

function PlaceList({ title, items, onEdit }: { title: string; items: string[]; onEdit: () => void }) {
  return (
    <Card>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: items.length ? SPACE.sm : 0 }}>
        <span style={{ fontSize: "13px", fontWeight: 700, color: COLOR.textPrimary }}>{title}</span>
        <button type="button" onClick={onEdit} style={{ minHeight: "32px", padding: "0 8px", margin: "-6px -8px", background: "none", border: "none", color: COLOR.primaryLight, fontSize: "12px", fontWeight: 700, cursor: "pointer" }}>
          {items.length ? "עריכה" : "+ הוספה"}
        </button>
      </div>
      {items.length ? (
        <ul style={{ margin: 0, paddingInlineStart: "18px", display: "flex", flexDirection: "column", gap: "4px", fontSize: "12.5px", color: COLOR.textSecondary }}>
          {items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      ) : null}
    </Card>
  );
}

function IconAction({ icon, label, active, onClick }: { icon: React.ReactNode; label: string; active?: boolean; onClick?: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: "4px", padding: "10px 4px", borderRadius: "14px", background: active ? `${COLOR.primary}22` : COLOR.card, border: `1px solid ${active ? COLOR.primary : COLOR.border}`, color: active ? COLOR.primaryLight : COLOR.textPrimary, cursor: "pointer" }}
    >
      {icon}
      <span style={{ fontSize: "10px", fontWeight: 700, color: active ? COLOR.primaryLight : COLOR.textSecondary }}>{label}</span>
    </button>
  );
}
