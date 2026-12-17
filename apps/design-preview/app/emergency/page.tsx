"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ScreenShell, ScreenHeader, Card, PrimaryButton, Ltr, PhoneIcon, EditIcon, COLOR, SPACE } from "../design-system";
import { inputStyle } from "../ui-kit";
import { activeTrip, currentScopeTripId } from "../trips-data";
import { loadBookings } from "../bookings-data";
import { loadJSON, tripScopedKey, SK, type ProfileInfo } from "../wallet-data";
import { COUNTRY_BY_CODE } from "../country-currency-data";
import { EMERGENCY_NUMBERS, FALLBACK_INTERNATIONAL_NUMBER, emergencyNumbersFor, type EmergencyNumbers } from "../emergency-numbers";

/** מוקד-החירום (חדר המצב) של משרד החוץ — 24/7, מספר ציבורי שמפורסם ב-gov.il. */
const MFA_SITUATION_ROOM_PHONE = "+972-2-5303155";

type CountrySource = "trip" | "geo" | "manual";
const SOURCE_LABEL: Record<CountrySource, string> = {
  trip: "לפי יעד הטיול הפעיל",
  geo: "לפי מיקום המכשיר",
  manual: "לפי המדינה שנבחרה בארנק",
};

interface Contact {
  key: string;
  label: string;
  sublabel?: string;
  phone: string;
  /** נתיב-עריכה במקום שבו הנתון נשמר בפועל; חסר רק למספר ציבורי קבוע. */
  editHref?: string;
}

const SERVICE_ORDER: { key: keyof Omit<EmergencyNumbers, "note">; label: string }[] = [
  { key: "general", label: "חירום כללי" },
  { key: "police", label: "משטרה" },
  { key: "ambulance", label: "אמבולנס" },
  { key: "fire", label: "כבאות" },
  { key: "tourist", label: "משטרת תיירים" },
];

/** מאחד שירותים שחולקים אותו מספר (למשל ביפן 119 = אמבולנס וכבאות). */
function groupNumbers(entry: EmergencyNumbers): { number: string; label: string }[] {
  const groups: { number: string; labels: string[] }[] = [];
  for (const s of SERVICE_ORDER) {
    const num = entry[s.key];
    if (!num) continue;
    const existing = groups.find((g) => g.number === num);
    if (existing) existing.labels.push(s.label);
    else groups.push({ number: num, labels: [s.label] });
  }
  return groups.map((g) => ({ number: g.number, label: g.labels.join(" / ") }));
}

function countryName(code: string): string {
  return COUNTRY_BY_CODE[code]?.nameHe ?? code;
}

const SELECTABLE_COUNTRIES = Object.keys(EMERGENCY_NUMBERS).sort((a, b) => countryName(a).localeCompare(countryName(b), "he"));

/** מסך "אנשי קשר לחירום" (33) — מספרי-חירום מקומיים לפי מדינת-היעד (טבלה
 * סטטית ב-emergency-numbers.ts), ואנשי-קשר אמיתיים מהפרופיל ומהזמנות-המלון
 * של הטיול הנוכחי. כל הנתונים נקראים מ-localStorage רק אחרי mount. */
export default function EmergencyScreen() {
  const [locationStatus, setLocationStatus] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [detected, setDetected] = useState<{ code: string; source: CountrySource } | null>(null);
  const [overrideCode, setOverrideCode] = useState<string>("");
  const [contacts, setContacts] = useState<Contact[]>([]);

  useEffect(() => {
    const tripId = currentScopeTripId();
    const trip = activeTrip();
    const geo = loadJSON<string | null>(tripScopedKey(SK.geoCountry, tripId), null);
    const manual = loadJSON<string | null>(tripScopedKey(SK.manualCountry, tripId), null);
    // אותו סדר-עדיפויות כמו בארנק (resolveLocalCurrency): בחירה ידנית קודם —
    // בטיול רב-מדינות זו הדרך של המשתמש לומר "אני עכשיו במדינה אחרת".
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads localStorage after mount to avoid an SSR hydration mismatch
    if (manual) setDetected({ code: manual.toUpperCase(), source: "manual" });
    else if (trip?.countryCode) setDetected({ code: trip.countryCode.toUpperCase(), source: "trip" });
    else if (geo) setDetected({ code: geo.toUpperCase(), source: "geo" });

    const list: Contact[] = [];
    const profile = loadJSON<Partial<ProfileInfo>>(SK.profile, {});
    const ecPhone = profile.emergencyContactPhone?.trim();
    if (ecPhone) {
      list.push({ key: "profile-ec", label: profile.emergencyContactName?.trim() || "איש קשר לחירום", sublabel: "מהפרופיל שלך", phone: ecPhone, editHref: "/profile" });
    }
    for (const b of loadBookings()) {
      if (b.category !== "hotel" || b.status === "cancelled" || !b.phone?.trim()) continue;
      list.push({ key: `bk-${b.id}`, label: b.title, sublabel: b.address ? `מקום לינה · ${b.address}` : "מקום לינה", phone: b.phone.trim(), editHref: `/bookings/${b.id}` });
    }
    setContacts(list);
    setHydrated(true);
  }, []);

  const countryCode = overrideCode || detected?.code || null;
  const entry = emergencyNumbersFor(countryCode);
  const numbers = useMemo(() => (entry ? groupNumbers(entry) : [{ number: FALLBACK_INTERNATIONAL_NUMBER, label: "חירום בינלאומי" }]), [entry]);

  async function handleShareLocation() {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setLocationStatus("המכשיר אינו תומך באיתור מיקום");
      return;
    }
    setLocationStatus("מאתר מיקום...");
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const url = `https://www.openstreetmap.org/?mlat=${pos.coords.latitude}&mlon=${pos.coords.longitude}#map=16/${pos.coords.latitude}/${pos.coords.longitude}`;
        if (navigator.share) {
          try {
            await navigator.share({ title: "המיקום שלי", url });
            setLocationStatus(null);
            return;
          } catch {
            // המשתמש ביטל את השיתוף
          }
        }
        try {
          if (!navigator.clipboard) throw new Error("no clipboard");
          await navigator.clipboard.writeText(url);
          setLocationStatus("קישור למיקום שלך הועתק");
        } catch {
          // העתקה נכשלת לעיתים ("Document is not focused") — מציגים את הקישור עצמו.
          setLocationStatus(url);
        }
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) setLocationStatus("ההרשאה לאיתור מיקום נדחתה");
        else if (err.code === err.TIMEOUT) setLocationStatus("איתור המיקום לקח יותר מדי זמן. נסו שוב.");
        else setLocationStatus("לא ניתן לאתר את המיקום כרגע");
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  }

  let headline: string;
  if (!hydrated) headline = "טוען מספרי חירום...";
  else if (countryCode && entry) headline = `מספרי חירום — ${countryName(countryCode)}`;
  else if (countryCode) headline = `אין לנו מספרים מאומתים עבור ${countryName(countryCode)}`;
  else headline = "לא נקבעה מדינת יעד";

  return (
    <ScreenShell>
      <ScreenHeader title="אנשי קשר לחירום" action={<PhoneIcon />} />

      <div style={{ background: `${COLOR.danger}1A`, border: `1px solid ${COLOR.danger}55`, borderRadius: "16px", padding: SPACE.md, textAlign: "center" }}>
        <div style={{ fontSize: "12.5px", fontWeight: 700, color: COLOR.danger }}>{headline}</div>
        {hydrated && countryCode && !overrideCode && detected ? (
          <div style={{ fontSize: "10.5px", color: COLOR.textSecondary, marginTop: "3px" }}>{SOURCE_LABEL[detected.source]}</div>
        ) : null}
      </div>

      <div style={{ display: "flex", gap: SPACE.sm, flexWrap: "wrap" }}>
        {numbers.map((n) => (
          <a key={n.number} href={`tel:${n.number}`} aria-label={`חיוג ${n.label} ${n.number}`} style={{ flex: "1 1 30%", minWidth: "90px", textDecoration: "none" }}>
            <Card style={{ textAlign: "center", borderColor: `${COLOR.danger}55`, padding: `${SPACE.md}px` }}>
              <div style={{ fontSize: "20px", fontWeight: 700, color: COLOR.danger }}><Ltr text={n.number} /></div>
              <div style={{ fontSize: "10.5px", color: COLOR.textSecondary, marginTop: "4px" }}>{n.label}</div>
            </Card>
          </a>
        ))}
      </div>

      {hydrated && !entry ? (
        <div style={{ fontSize: "11.5px", color: COLOR.textSecondary, textAlign: "center", lineHeight: 1.5 }}>
          112 הוא מספר החירום הבינלאומי — פועל מטלפון נייד באירופה ובמדינות רבות נוספות, אך לא בכל מקום. כדאי לברר את המספר המקומי במלון או באתר הרשמי של המדינה.
        </div>
      ) : null}
      {entry?.note ? <div style={{ fontSize: "11.5px", color: COLOR.warning, textAlign: "center" }}>{entry.note}</div> : null}
      <div style={{ fontSize: "10.5px", color: COLOR.textSecondary, textAlign: "center" }}>המספרים נאספו ממקורות רשמיים, אך עשויים להשתנות — מומלץ לאמת מקומית.</div>

      <label style={{ display: "flex", alignItems: "center", gap: SPACE.sm, fontSize: "11.5px", color: COLOR.textSecondary }}>
        <span style={{ whiteSpace: "nowrap" }}>הצגת מספרים של מדינה אחרת</span>
        <select value={overrideCode} onChange={(e) => setOverrideCode(e.target.value)} style={{ ...inputStyle(), padding: "7px 10px", fontSize: "12.5px" }}>
          <option value="">{detected ? `${countryName(detected.code)} (ברירת מחדל)` : "ללא — 112 בינלאומי"}</option>
          {SELECTABLE_COUNTRIES.map((c) => (
            <option key={c} value={c}>{countryName(c)}</option>
          ))}
        </select>
      </label>

      <div>
        <div style={{ fontSize: "13px", fontWeight: 700, color: COLOR.textPrimary, marginBottom: SPACE.sm }}>אנשי קשר חשובים</div>
        <div style={{ display: "flex", flexDirection: "column", gap: SPACE.sm }}>
          {hydrated && contacts.length === 0 ? (
            <Card style={{ fontSize: "12px", color: COLOR.textSecondary, lineHeight: 1.6 }}>
              עדיין אין אנשי קשר לחירום. אפשר להוסיף{" "}
              <Link href="/profile" style={{ color: COLOR.primaryLight, fontWeight: 700 }}>איש קשר לחירום בפרופיל</Link>
              {" "}או{" "}
              <Link href="/bookings" style={{ color: COLOR.primaryLight, fontWeight: 700 }}>מספר טלפון להזמנת המלון</Link>.
            </Card>
          ) : null}
          {contacts.map((c) => (
            <ContactRow key={c.key} contact={c} />
          ))}
          <ContactRow contact={{ key: "mfa", label: "חדר המצב של משרד החוץ", sublabel: "מוקד חירום לישראלים בחו\"ל, 24/7", phone: MFA_SITUATION_ROOM_PHONE }} />
        </div>
      </div>

      <PrimaryButton onClick={() => void handleShareLocation()}>שיתוף מיקום נוכחי</PrimaryButton>
      {locationStatus ? <div style={{ fontSize: "11.5px", color: COLOR.textSecondary, textAlign: "center" }}>{locationStatus}</div> : null}
    </ScreenShell>
  );
}

function ContactRow({ contact: c }: { contact: Contact }) {
  return (
    <Card style={{ display: "flex", alignItems: "center", gap: SPACE.sm }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: "13px", fontWeight: 700, color: COLOR.textPrimary }}>{c.label}</div>
        {c.sublabel ? <div style={{ fontSize: "10.5px", color: COLOR.textSecondary, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.sublabel}</div> : null}
        <div style={{ fontSize: "11px", color: COLOR.textSecondary }}><Ltr text={c.phone} /></div>
      </div>
      {c.editHref ? (
        <Link href={c.editHref} aria-label={`עריכת ${c.label}`} style={{ width: "36px", height: "36px", borderRadius: "50%", border: `1px solid ${COLOR.border}`, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
          <EditIcon size={15} />
        </Link>
      ) : null}
      <a href={`tel:${c.phone.replace(/[^\d+]/g, "")}`} aria-label={`התקשרות ל${c.label}`} style={{ width: "36px", height: "36px", borderRadius: "50%", background: COLOR.primary, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
        <PhoneIcon color="#fff" size={16} />
      </a>
    </Card>
  );
}
