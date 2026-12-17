"use client";

import { useEffect, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export type CurrentUser = { id: string; email: string; displayName: string };

/**
 * שם לתצוגה מתוך פרטי המשתמש. אין עדיין שדה "שם מלא" בטופס ההרשמה, ולכן
 * ברירת המחדל נגזרת מהחלק שלפני ה-@ באימייל. אם ייווסף שדה שם בעתיד הוא
 * יגיע ב-user_metadata ויגבר אוטומטית.
 */
function toDisplayName(email: string, metadataName: unknown): string {
  if (typeof metadataName === "string" && metadataName.trim()) return metadataName.trim();
  const localPart = email.split("@")[0] ?? "";
  const cleaned = localPart.replace(/[._-]+/g, " ").trim();
  return cleaned || email;
}

/**
 * המשתמש המחובר, לשימוש רכיבי לקוח. מחזיר null כל עוד לא ידוע מי מחובר
 * (טעינה ראשונית או משתמש אנונימי) — הקורא אחראי לא להציג שם ריק.
 */
export function useCurrentUser(): CurrentUser | null {
  const [user, setUser] = useState<CurrentUser | null>(null);

  useEffect(() => {
    let isActive = true;
    let unsubscribe: (() => void) | undefined;

    try {
      const supabase = createSupabaseBrowserClient();

      supabase.auth.getUser().then(({ data }) => {
        if (!isActive) return;
        const email = data.user?.email;
        const id = data.user?.id;
        setUser(email && id ? { id, email, displayName: toDisplayName(email, data.user?.user_metadata?.full_name) } : null);
      });

      const { data } = supabase.auth.onAuthStateChange((_event, session) => {
        if (!isActive) return;
        const email = session?.user?.email;
        const id = session?.user?.id;
        setUser(email && id ? { id, email, displayName: toDisplayName(email, session?.user?.user_metadata?.full_name) } : null);
      });
      unsubscribe = () => data.subscription.unsubscribe();
    } catch {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- sync fallback when the Supabase client can't be created (external auth system)
      if (isActive) setUser(null);
    }

    return () => {
      isActive = false;
      unsubscribe?.();
    };
  }, []);

  return user;
}

/**
 * מוחק את עותקי המסכים שה-service worker שמר לשימוש בלי אינטרנט — אחרי
 * התנתקות, מי שיפתח את האפליקציה בלי רשת לא יקבל את מסכי המשתמש הקודם.
 * נתוני המשתמש עצמם (localStorage/IndexedDB) לא נמחקים: כרגע הם קיימים רק
 * במכשיר, ומחיקה הייתה מאבדת אותם לצמיתות.
 */
async function clearOfflinePageCache(): Promise<void> {
  try {
    if (typeof caches === "undefined") return;
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith("design-preview-shell")).map((k) => caches.delete(k)));
  } catch {
    // מטמון לא זמין (דפדפן פרטי וכו') — אין מה לנקות.
  }
}

/**
 * התנתקות. מחזיר הודעת שגיאה אם נכשלה, או null בהצלחה — כדי שכל כפתור
 * יוכל להציג את הכישלון בדרך שלו במקום לבלוע אותו.
 */
export async function signOutCurrentUser(): Promise<string | null> {
  try {
    const { error } = await createSupabaseBrowserClient().auth.signOut();
    if (!error) await clearOfflinePageCache();
    return error ? error.message : null;
  } catch (error) {
    return error instanceof Error ? error.message : "שגיאה לא צפויה בהתנתקות";
  }
}
