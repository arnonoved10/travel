import { SK, loadJSON } from "./wallet-data";

/**
 * הסכמה מפורשת (opt-in) לשליחת תמונות-קבלה לזיהוי חכם אצל ספק בינה-מלאכותית
 * חיצוני (Claude של Anthropic). ברירת-המחדל כבויה: בלי הסכמה הקבלה מזוהה
 * רק במנוע Tesseract שרץ בשרת האפליקציה עצמה, ולא נשלחת לשום ספק חיצוני.
 * נשמרת יחד עם שאר ההגדרות (design-preview-settings-v1).
 */
export function readAiReceiptConsent(): boolean {
  if (typeof localStorage === "undefined") return false;
  const settings = loadJSON<{ aiReceiptScan?: unknown }>(SK.settings, {});
  return settings?.aiReceiptScan === true;
}
