// שמות המפתחות לפי דוקומנטציית Supabase העדכנית: publishable (sb_publishable_...)
// החליף את anon, ושני הפורמטים תקינים כערך של אותו משתנה בתקופת המעבר.
// NEXT_PUBLIC_SUPABASE_ANON_KEY נתמך כגיבוי — זה השם שאינטגרציית Supabase של
// Vercel Marketplace מגדירה אוטומטית כשמחברים מסד-נתונים מלשונית Storage.

/** ה-URL, או undefined אם לא הוגדר (לבדיקות "האם מוגדר" בלי לזרוק). */
export function readSupabaseUrl(): string | undefined {
  return process.env.NEXT_PUBLIC_SUPABASE_URL || undefined;
}

/** המפתח הציבורי, או undefined אם לא הוגדר. */
export function readSupabasePublishableKey(): string | undefined {
  return process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || undefined;
}

export function getSupabaseUrl(): string {
  const url = readSupabaseUrl();
  if (!url) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL חסר. יש להגדיר אותו ב-.env.local ובמשתני הסביבה של פרויקט design-preview ב-Vercel.");
  }
  return url;
}

// מפתח בטוח לחשיפה בצד לקוח — נשען על Row Level Security, לעולם לא עוקף אותו.
export function getSupabasePublishableKey(): string {
  const key = readSupabasePublishableKey();
  if (!key) {
    throw new Error("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (או NEXT_PUBLIC_SUPABASE_ANON_KEY) חסר. יש להגדיר אותו ב-.env.local ובמשתני הסביבה של פרויקט design-preview ב-Vercel.");
  }
  return key;
}
