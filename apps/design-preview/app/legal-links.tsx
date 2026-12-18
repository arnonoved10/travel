import Link from "next/link";
import { COLOR } from "./design-system";

/**
 * שורת קישורים למסמכים הציבוריים (נגישות, פרטיות, תנאים) — במסכים שגם מי
 * שלא מחובר רואה: התחברות, הרשמה וטיול משותף. הצהרת הנגישות חייבת להיות
 * זמינה "במקום בולט" (ר' docs/review-2026-12/accessibility-statement-draft.md).
 */
const LINKS = [
  { href: "/accessibility", label: "הצהרת נגישות" },
  { href: "/privacy", label: "מדיניות פרטיות" },
  { href: "/terms", label: "תנאי שימוש" },
] as const;

export function LegalLinks() {
  return (
    <nav aria-label="מסמכים" style={{ display: "flex", justifyContent: "center", flexWrap: "wrap", gap: "4px 14px", fontSize: "11.5px" }}>
      {LINKS.map((link) => (
        <Link key={link.href} href={link.href} style={{ color: COLOR.textSecondary, display: "inline-flex", alignItems: "center", minHeight: "24px", textDecoration: "underline" }}>
          {link.label}
        </Link>
      ))}
    </nav>
  );
}
