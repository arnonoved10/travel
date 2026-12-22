import "server-only";
import { createSupabaseServerClient } from "../supabase/server";
import { isLocalDevWithoutAuth } from "../auth-guard";

/**
 * מכסה יומית לזיהוי קבלות חכם (Claude, בתשלום). נספרת במסד הנתונים
 * (dp_ai_quota_take ב-supabase-setup.sql) — לא בזיכרון השרת, שמתאפס בין
 * מופעים. הערכים כאן ניתנים לעריכה; התקרות המקסימליות נאכפות גם ב-SQL.
 */
export const AI_OCR_DAILY_PER_USER = 20;
export const AI_OCR_DAILY_TOTAL = 500;

/** true = מותר להשתמש בזיהוי החכם עכשיו (והשימוש נספר). כל כשל = לא. */
export async function takeAiOcrQuota(): Promise<boolean> {
  if (isLocalDevWithoutAuth()) return true;
  try {
    const sb = await createSupabaseServerClient();
    const { data, error } = await sb.rpc("dp_ai_quota_take", { p_user_limit: AI_OCR_DAILY_PER_USER, p_global_limit: AI_OCR_DAILY_TOTAL });
    if (error) {
      console.warn("[ai-quota] rpc failed:", error.message);
      return false;
    }
    return data === true;
  } catch (err) {
    console.warn("[ai-quota] failed:", err);
    return false;
  }
}
