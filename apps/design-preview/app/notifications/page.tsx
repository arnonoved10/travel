"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ScreenShell, PageTitle, Card, Badge, CloseIcon, COLOR, SPACE, RADIUS } from "../design-system";
import { LegacyBottomNav } from "../route/legacy-shared";
import { activeTrip } from "../trips-data";
import { today } from "../wallet-data";
import { buildReminders, loadDismissedReminders, saveDismissedReminders, type Reminder, type Tone } from "../reminders";

/** מסך "מרכז ההתראות" (30) — תזכורות אמיתיות שנגזרות מהנתונים של
 * המשתמש (localStorage) בכל פתיחה של המסך. אין שירות-Push מחובר: שום
 * התראה לא נשלחת למכשיר, היא רק מוצגת כאן. הזמנות ופיקדונות תלויי-טיול
 * (currentScopeTripId) — ולכן מהטיול הנוכחי בלבד. */


const TONE_COLOR: Record<Tone, string> = { danger: COLOR.danger, warning: COLOR.warning, primary: COLOR.primaryLight };

function ReminderCard({ r, onDismiss }: { r: Reminder; onDismiss: () => void }) {
  const c = TONE_COLOR[r.tone];
  return (
    <li style={{ display: "flex", alignItems: "flex-start", gap: SPACE.sm, background: COLOR.card, border: `1px solid ${r.tone === "primary" ? COLOR.border : `${c}55`}`, borderInlineStart: `3px solid ${c}`, borderRadius: `${RADIUS.card}px`, padding: "12px 14px" }}>
      <Link href={r.href} style={{ flex: 1, minWidth: 0, textDecoration: "none" }}>
        <span style={{ display: "block", fontSize: "13px", fontWeight: 700, color: COLOR.textPrimary }}>{r.title}</span>
        <span style={{ display: "block", fontSize: "11.5px", color: COLOR.textSecondary, marginTop: "2px" }}>{r.body}</span>
        <span style={{ display: "block", fontSize: "11.5px", fontWeight: 700, color: COLOR.primaryLight, marginTop: SPACE.xs }}>{r.actionLabel} ←</span>
      </Link>
      <button type="button" aria-label={`הסתר את התזכורת: ${r.title}`} onClick={onDismiss} style={{ background: "transparent", border: "none", padding: 6, margin: -4, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", minWidth: 32, minHeight: 32, flexShrink: 0 }}>
        <CloseIcon size={14} color={COLOR.textSecondary} />
      </button>
    </li>
  );
}

export default function NotificationsScreen() {
  // נגזר רק אחרי mount (localStorage + תאריך נוכחי) — למניעת אי-התאמת hydration.
  const [reminders, setReminders] = useState<Reminder[] | null>(null);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [hasActiveTrip, setHasActiveTrip] = useState(false);

  useEffect(() => {
    const list = buildReminders();
    // הסתרות מכל הטיולים; ישנות מ-30 יום נמחקות (ר' pruneDismissedReminderIds).
    const pruned = loadDismissedReminders();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads localStorage after mount to avoid an SSR hydration mismatch
    setReminders(list);
    setDismissed(pruned);
    setHasActiveTrip(!!activeTrip());
  }, []);

  function dismiss(id: string) {
    const next = [...dismissed, id];
    setDismissed(next);
    saveDismissedReminders(next);
  }
  function restoreAll() {
    setDismissed([]);
    saveDismissedReminders([]);
  }

  const ref = reminders ? today() : "";
  const visible = (reminders ?? []).filter((r) => !dismissed.includes(r.id));
  const urgent = visible.filter((r) => r.date <= ref);
  const upcoming = visible.filter((r) => r.date > ref);

  return (
    <ScreenShell>
      <PageTitle title="מרכז ההתראות" right={visible.length > 0 ? <Badge tone={urgent.length > 0 ? "danger" : "primary"}>{visible.length}</Badge> : undefined} />

      <div style={{ fontSize: "11px", color: COLOR.textSecondary, lineHeight: 1.5 }}>
        התזכורות כאן מחושבות מהנתונים שלך בכל פתיחה של המסך — לא נשלחות התראות Push למכשיר. הזמנות ופיקדונות נבדקים בטיול הנוכחי בלבד{hasActiveTrip ? "" : " (אין כרגע טיול פעיל)"}; אירועים נבדקים לשבוע הקרוב.
      </div>

      {reminders === null ? null : visible.length === 0 ? (
        <Card style={{ textAlign: "center", color: COLOR.textSecondary, fontSize: "12.5px", lineHeight: 1.6 }}>
          {reminders.length === 0 ? "אין כרגע תזכורות — אין טיסות, הסעות או צ'ק-אין בשבוע הקרוב, אין פיקדונות שמועד החזרתם הגיע, וכל ימי הטיול הפעיל מתוכננים." : "הסתרת את כל התזכורות הנוכחיות."}
        </Card>
      ) : (
        <>
          {urgent.length > 0 ? (
            <section>
              <h2 style={{ margin: `0 0 ${SPACE.sm}px`, fontSize: "12.5px", fontWeight: 700, color: COLOR.danger }}>דורש טיפול · היום</h2>
              <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: SPACE.sm }}>
                {urgent.map((r) => (
                  <ReminderCard key={r.id} r={r} onDismiss={() => dismiss(r.id)} />
                ))}
              </ul>
            </section>
          ) : null}
          {upcoming.length > 0 ? (
            <section>
              <h2 style={{ margin: `0 0 ${SPACE.sm}px`, fontSize: "12.5px", fontWeight: 700, color: COLOR.textSecondary }}>בימים הקרובים</h2>
              <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: SPACE.sm }}>
                {upcoming.map((r) => (
                  <ReminderCard key={r.id} r={r} onDismiss={() => dismiss(r.id)} />
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}

      {dismissed.length > 0 ? (
        <button type="button" onClick={restoreAll} style={{ alignSelf: "center", background: "transparent", border: "none", color: COLOR.primaryLight, fontSize: "12px", fontWeight: 600, cursor: "pointer", padding: 6 }}>
          הצג שוב {dismissed.length === 1 ? "תזכורת מוסתרת אחת" : `${dismissed.length} תזכורות מוסתרות`}
        </button>
      ) : null}

      <LegacyBottomNav active="more" />
    </ScreenShell>
  );
}
