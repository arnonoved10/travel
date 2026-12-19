"use client";
import Link from "next/link";
import { LegacyCard, LegacyScreenHeader, LegacyScreenShell, LegacyBottomNav, LEGACY_COLOR } from "../route/legacy-shared";

// רכיבי תתי-המסכים (מטבעות, גיבוי, מסמכים, פרופיל, הגדרות, עזרה) נמצאים ב-sections.tsx —
// קובץ דף ב-Next מייצא רק את רכיב הדף.

// עודכן: כל שורה מובילה לכתובת-URL אמיתית ונפרדת (לא section-switching
// פנימי) — כל מסך חייב "כתובת פנימית ברורה" לפי חבילת-העיצוב המחייבת.
// רכיבי ה-Section עצמם לא שוכתבו, רק מוצגים כעת גם דרך ה-URL הישיר.
const LINKS: { href: string; label: string; description: string }[] = [
  { href: "/trips", label: "הטיולים שלי", description: "כל הטיולים, טיול חדש ומעבר בין טיולים" },
  { href: "/notifications", label: "מרכז ההתראות", description: "תזכורות, עדכונים והתראות על הטיול" },
  { href: "/currencies", label: "ניהול מטבעות", description: "הוספה, מחיקה, סדר, מטבע מקומי ומטבע בסיס" },
  { href: "/wallet/cards", label: "ניהול כרטיסי אשראי", description: "הוספה, עריכה, מחיקה וכרטיס ראשי" },
  { href: "/backup", label: "גיבוי ושחזור", description: "גיבוי נתוני הארנק, שחזור וייצוא דוח הוצאות" },
  { href: "/documents", label: "מסמכים וביטוח", description: "פוליסת ביטוח, דרכון, כרטיסי טיסה ומלון" },
  { href: "/profile", label: "פרופיל", description: "פרטים אישיים, מדינה, שפה ואיש קשר לחירום" },
  { href: "/settings", label: "הגדרות", description: "מטבע בסיס, יחידות טמפרטורה, התראות ואיפוס" },
  { href: "/help", label: "עזרה ואודות", description: "שאלות נפוצות, מדריכים, פנייה לתמיכה וגרסה" },
  { href: "/accessibility", label: "נגישות", description: "הצהרת נגישות ופנייה בנושא נגישות" },
];

function LegacyChevronIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, color: LEGACY_COLOR.textMuted }}>
      <path d="M15 5 8 12l7 7" />
    </svg>
  );
}

export default function MorePreviewScreen() {
  return (
    <LegacyScreenShell>
      <LegacyScreenHeader title="עוד" subtitle="הגדרות, ניהול ותמיכה" />
      <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
        {LINKS.map((link) => (
          <Link key={link.href} href={link.href} style={{ display: "block", width: "100%", textAlign: "start", textDecoration: "none", cursor: "pointer" }}>
            <LegacyCard style={{ display: "flex", alignItems: "center", gap: "12px" }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: "14px", fontWeight: 700, color: "#fff" }}>{link.label}</div>
                <div style={{ fontSize: "11.5px", color: LEGACY_COLOR.textSecondary, marginTop: "2px" }}>{link.description}</div>
              </div>
              <LegacyChevronIcon />
            </LegacyCard>
          </Link>
        ))}
      </div>
      <LegacyBottomNav active="more" />
    </LegacyScreenShell>
  );
}
