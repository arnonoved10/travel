"use client";

import { useSubmitLock } from "../../../../use-submit-lock";
import { useEffect, useState, Suspense } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { useSafeBack } from "../../../../use-safe-back";
import { ScreenShell, ScreenHeader, Card, Field, PrimaryButton, IconPill, inputStyle, textareaStyle, COLOR, SPACE, PinIcon, SuitcaseIcon, DocumentIcon } from "../../../../design-system";
import { saveActivity, deleteActivity, findActivity, loadStops, type TripActivity } from "../../../../trip-content";
import { nextId, today, isValidISODate } from "../../../../wallet-data";
import { findAnyTrip, type DemoTrip } from "../../../../trips-data";
import { geocodeQueryAction } from "../../../../actions";

const CATEGORIES: { key: TripActivity["category"]; label: string }[] = [
  { key: "עוד", label: "עוד" },
  { key: "טיול", label: "טיול" },
  { key: "קניות", label: "קניות" },
  { key: "אוכל", label: "אוכל" },
  { key: "אתר", label: "אתר" },
];

const TITLE_ERROR = "יש להזין שם פעילות";
const DATE_ERROR = "יש לבחור תאריך";

function AddActivityForm() {
  const goBack = useSafeBack();
  const params = useParams<{ id: string }>();
  const search = useSearchParams();
  const editId = search.get("id");
  // תאריך ניתן-לעריכה: ברירת-המחדל היא היום שממנו הגענו (?day=), ובעריכה —
  // התאריך השמור של הפעילות; שינוי מעביר את הפעילות ליום אחר. ?day= שאינו
  // תאריך אמיתי (למשל "not-a-date") לא נכנס לשדה — אחרת הוא נשמר כמפתח-יום
  // שבור; במקומו היום, או היום הראשון של הטיול (ר' האפקט למטה).
  const dayParam = search.get("day");
  const [date, setDate] = useState(() => (isValidISODate(dayParam) ? dayParam : today()));
  // undefined = עוד לא נטען (localStorage זמין רק אחרי mount), null = לא קיים.
  const [trip, setTrip] = useState<DemoTrip | null | undefined>(undefined);
  const [originalDate, setOriginalDate] = useState<string | null>(null);
  // הפעילות המקורית בעריכה — כדי לשמר שדות שאין להם שדה בטופס (למשל order,
  // סדר-ביקור ידני מגרירה/מיטוב), ולא לבנות את האובייקט מחדש ולאבד אותם.
  const [existingActivity, setExistingActivity] = useState<TripActivity | null>(null);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<TripActivity["category"]>("אתר");
  const [time, setTime] = useState("09:00");
  const [duration, setDuration] = useState("שעה");
  const [location, setLocation] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const submitLock = useSubmitLock();
  const [existingLatLon, setExistingLatLon] = useState<{ lat?: number; lon?: number }>({});

  // טיול שלא קיים: לא מציגים טופס ולא מאפשרים שמירה — אחרת הפעילות נשמרת
  // תחת מפתח של טיול שאין לו שום מסך שמציג אותו.
  useEffect(() => {
    const loaded = findAnyTrip(params.id);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads localStorage after mount to avoid an SSR hydration mismatch
    setTrip(loaded);
    if (loaded && !editId && !isValidISODate(dayParam) && (today() < loaded.startDate || today() > loaded.endDate)) setDate(loaded.startDate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.id]);

  // עריכה (לא רק הוספה): אם הגענו עם ?id=, טוענים את הפעילות הקיימת
  // ושומרים תחת אותו id — לפני התיקון הזה "עריכת פעילות" יצרה בטעות
  // פעילות כפולה חדשה במקום לעדכן את הקיימת. נמצא ונתפס בבדיקה.
  useEffect(() => {
    if (!editId) return;
    const found = findActivity(params.id, editId);
    if (!found) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time prefill of the edit form from localStorage after mount
    setTitle(found.activity.title);
    setCategory(found.activity.category);
    setTime(found.activity.time);
    setDuration(found.activity.durationLabel);
    setLocation(found.activity.location);
    setNotes(found.activity.notes);
    setExistingLatLon({ lat: found.activity.lat, lon: found.activity.lon });
    setDate(found.date);
    setOriginalDate(found.date);
    setExistingActivity(found.activity);
  }, [editId, params.id]);

  async function handleSave() {
    if (submitLock.isLocked()) return; // לחיצה כפולה מהירה — לא שומרים פעמיים
    if (!title.trim() || saving) return setError(title.trim() ? null : TITLE_ERROR);
    if (!date || !isValidISODate(date)) return setError(DATE_ERROR);
    if (!findAnyTrip(params.id)) return setError("הטיול לא נמצא — לא ניתן לשמור את הפעילות");
    setError(null);
    submitLock.lock();
    setSaving(true);
    // מאתרים קואורדינטות אמיתיות למיקום (על בסיס העיר של התחנה שהיום הזה
    // שייך אליה, כדי לא לבלבל בין מקומות באותו שם) — רק אם הוזן מיקום
    // ואין עדיין אחד שמור, כדי לא לשלוח קריאה מיותרת בכל שמירה.
    let lat = existingLatLon.lat;
    let lon = existingLatLon.lon;
    if (location.trim() && (lat == null || lon == null)) {
      const stop = loadStops(params.id).find((s) => date >= s.startDate && date <= s.endDate);
      const geo = await geocodeQueryAction(stop ? `${location.trim()}, ${stop.city}` : location.trim(), stop?.countryCode);
      lat = geo?.lat;
      lon = geo?.lon;
    }
    // מעבר ליום אחר בעריכה: מסירים מהיום הקודם לפני השמירה ביום החדש.
    if (editId && originalDate && originalDate !== date) deleteActivity(params.id, editId);
    // order שייך לסדר של יום מסוים — במעבר ליום אחר הוא לא רלוונטי ולכן לא נשמר.
    const base: Partial<TripActivity> = existingActivity ? { ...existingActivity } : {};
    if (originalDate && originalDate !== date) delete base.order;
    saveActivity(params.id, date, { ...base, id: editId ?? nextId("act"), time, durationLabel: duration, title: title.trim(), category, location, notes, lat, lon });
    goBack();
  }

  if (trip === undefined) return null;
  if (trip === null) {
    return (
      <ScreenShell>
        <ScreenHeader title={editId ? "עריכת פעילות" : "הוספת פעילות"} />
        <Card style={{ textAlign: "center", color: COLOR.textSecondary }}>הטיול לא נמצא</Card>
      </ScreenShell>
    );
  }

  return (
    <ScreenShell>
      <ScreenHeader title={editId ? "עריכת פעילות" : "הוספת פעילות"} />
      <Field label="שם הפעילות">
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="הכנס שם פעילות" aria-invalid={error === TITLE_ERROR ? true : undefined} aria-describedby={error === TITLE_ERROR ? "activity-error" : undefined} style={inputStyle} />
      </Field>
      <div>
        <div style={{ fontSize: "12.5px", fontWeight: 600, color: COLOR.textSecondary, marginBottom: SPACE.sm }}>קטגוריה</div>
        <div style={{ display: "flex", gap: SPACE.sm, overflowX: "auto" }}>
          {CATEGORIES.map((c) => (
            <IconPill key={c.key} label={c.label} icon={<SuitcaseIcon color={category === c.key ? COLOR.primaryLight : COLOR.textSecondary} />} active={category === c.key} onClick={() => setCategory(c.key)} />
          ))}
        </div>
      </div>
      <Field label="תאריך">
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-invalid={error === DATE_ERROR ? true : undefined} aria-describedby={error === DATE_ERROR ? "activity-error" : undefined} style={inputStyle} />
      </Field>
      <div style={{ display: "flex", gap: SPACE.sm }}>
        <Field label="שעת התחלה">
          <input type="time" value={time} onChange={(e) => setTime(e.target.value)} style={inputStyle} />
        </Field>
        <Field label="משך זמן">
          <input value={duration} onChange={(e) => setDuration(e.target.value)} placeholder="שעה" style={inputStyle} />
        </Field>
      </div>
      <Field label="מיקום">
        <input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="הכנס מיקום או בחר מהמפה" style={inputStyle} />
      </Field>
      <Field label="הערות">
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="הערות (אופציונלי)" style={textareaStyle} />
      </Field>
      {error ? <div id="activity-error" role="alert" style={{ color: COLOR.danger, fontSize: "12.5px" }}>{error}</div> : null}
      <PrimaryButton onClick={handleSave} disabled={saving}>{saving ? "מאתר מיקום..." : editId ? "עדכן פעילות" : "שמור פעילות"}</PrimaryButton>
    </ScreenShell>
  );
}

export default function AddActivityScreen() {
  return (
    <Suspense fallback={null}>
      <AddActivityForm />
    </Suspense>
  );
}
