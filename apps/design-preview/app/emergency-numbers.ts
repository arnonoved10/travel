/**
 * מספרי-חירום מקומיים לפי מדינה (ISO 3166-1 alpha-2) — טבלה סטטית ומצומצמת
 * למסך "אנשי קשר לחירום" (app/emergency/page.tsx).
 *
 * מקור: מספרי-החירום הציבוריים הרשמיים של כל מדינה כפי שמפורסמים ע"י
 * הרשויות המקומיות, דפי-המדינה של משרדי-חוץ (gov.il, travel.state.gov,
 * gov.uk foreign travel advice) ורשימת 112 של הנציבות האירופית. נכללו רק
 * מספרים שיש בהם ודאות גבוהה; כשאין ודאות לגבי שירות מסוים, השדה הושמט
 * (ואז המסך מפנה למספר הכללי). מספרים משתנים מעת לעת ולעיתים לפי אזור —
 * יש לאמת מול מקור מקומי לפני הנסיעה (verify before travel).
 *
 * 112 עובד בכל מדינות האיחוד האירופי (ובמדינות נוספות) מכל טלפון נייד.
 */

export interface EmergencyNumbers {
  /** מספר-חירום אחיד לכל השירותים, כשקיים. */
  general?: string;
  police?: string;
  ambulance?: string;
  fire?: string;
  /** משטרת-תיירים, רק במדינות שבהן היא שירות ייעודי ומוכר. */
  tourist?: string;
  /** הערה קצרה בעברית כשיש מלכודת ידועה (למשל 112 = משטרה בדרום-קוריאה). */
  note?: string;
}

const EU112 = "112";

export const EMERGENCY_NUMBERS: Record<string, EmergencyNumbers> = {
  // ---------- אירופה (איחוד אירופי + שכנות) ----------
  AT: { general: EU112, police: "133", ambulance: "144", fire: "122" },
  BE: { general: EU112, police: "101", ambulance: EU112, fire: EU112 },
  BG: { general: EU112 },
  HR: { general: EU112, police: "192", ambulance: "194", fire: "193" },
  CY: { general: EU112, note: "גם 199 פועל כמספר חירום כללי" },
  CZ: { general: EU112, police: "158", ambulance: "155", fire: "150" },
  DK: { general: EU112 },
  EE: { general: EU112 },
  FI: { general: EU112 },
  FR: { general: EU112, police: "17", ambulance: "15", fire: "18" },
  DE: { general: EU112, police: "110", ambulance: EU112, fire: EU112 },
  GR: { general: EU112, police: "100", ambulance: "166", fire: "199", tourist: "1571" },
  HU: { general: EU112, police: "107", ambulance: "104", fire: "105" },
  IE: { general: EU112, note: "גם 999 פועל לכל השירותים" },
  IT: { general: EU112, police: "113", ambulance: "118", fire: "115" },
  LT: { general: EU112 },
  LU: { general: EU112, police: "113" },
  MT: { general: EU112 },
  NL: { general: EU112 },
  PL: { general: EU112, police: "997", ambulance: "999", fire: "998" },
  PT: { general: EU112 },
  RO: { general: EU112 },
  SK: { general: EU112, police: "158", ambulance: "155", fire: "150" },
  SI: { general: EU112, police: "113" },
  ES: { general: EU112, police: "091" },
  SE: { general: EU112 },
  IS: { general: EU112 },
  NO: { general: EU112, police: EU112, ambulance: "113", fire: "110" },
  CH: { general: EU112, police: "117", ambulance: "144", fire: "118" },
  GB: { general: "999", note: "גם 112 פועל מכל טלפון" },
  ME: { general: EU112, police: "122", ambulance: "124", fire: "123" },
  AL: { general: EU112, police: "129", ambulance: "127", fire: "128" },
  RS: { police: "192", ambulance: "194", fire: "193" },
  TR: { general: EU112, police: "155" },
  GE: { general: EU112 },

  // ---------- המזרח התיכון ואפריקה ----------
  IL: { police: "100", ambulance: "101", fire: "102" },
  AE: { police: "999", ambulance: "998", fire: "997" },
  JO: { general: "911" },
  EG: { police: "122", ambulance: "123", fire: "180", tourist: "126" },
  MA: { police: "19", ambulance: "15", fire: "15" },
  ZA: { general: EU112, police: "10111", ambulance: "10177", note: "112 פועל מטלפון נייד בלבד" },

  // ---------- אסיה ואוקיאניה ----------
  JP: { police: "110", ambulance: "119", fire: "119" },
  KR: { police: "112", ambulance: "119", fire: "119", note: "בדרום-קוריאה 112 הוא המשטרה, לא מספר כללי" },
  CN: { police: "110", ambulance: "120", fire: "119" },
  HK: { general: "999" },
  TW: { police: "110", ambulance: "119", fire: "119" },
  TH: { police: "191", ambulance: "1669", fire: "199", tourist: "1155" },
  VN: { police: "113", fire: "114", ambulance: "115" },
  SG: { police: "999", ambulance: "995", fire: "995" },
  MY: { general: "999" },
  ID: { general: EU112, police: "110", fire: "113" },
  PH: { general: "911" },
  IN: { general: EU112, police: "100", fire: "101", ambulance: "108" },
  LK: { police: "119", ambulance: "1990", fire: "110" },
  AU: { general: "000", note: "112 פועל גם מטלפון נייד" },
  NZ: { general: "111" },

  // ---------- אמריקה ----------
  US: { general: "911" },
  CA: { general: "911" },
  MX: { general: "911" },
  CR: { general: "911" },
  DO: { general: "911" },
  CO: { general: "123" },
  BR: { police: "190", ambulance: "192", fire: "193" },
  AR: { police: "101", ambulance: "107", fire: "100" },
  CL: { ambulance: "131", fire: "132", police: "133" },
  PE: { police: "105", ambulance: "106", fire: "116" },
};

/** מספר החירום הבינלאומי לשימוש כשהמדינה לא ידועה/לא בטבלה. */
export const FALLBACK_INTERNATIONAL_NUMBER = "112";

export function emergencyNumbersFor(countryCode: string | null | undefined): EmergencyNumbers | null {
  if (!countryCode) return null;
  return EMERGENCY_NUMBERS[countryCode.toUpperCase()] ?? null;
}
