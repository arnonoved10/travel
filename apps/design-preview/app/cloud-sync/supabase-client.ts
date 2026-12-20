import type { SupabaseClient } from "@supabase/supabase-js";
import { loadSupabaseBrowserClient } from "@/lib/supabase/client";
import { readSupabasePublishableKey, readSupabaseUrl } from "@/lib/supabase/env";
import type { CloudSyncClient } from "./engine";
import type { RemoteRow } from "./merge";
import { shareLinkExpiry, type ShareClient, type ShareLink, type SharedTripSnapshot } from "./share";

/**
 * מתאמי Supabase ל-CloudSyncClient/ShareClient. כל השאר (מיזוג/מנוע/סינון)
 * לא יודע על Supabase — כך שהבדיקות רצות עם זיוף בזיכרון, ובלי משתני
 * הסביבה האפליקציה לא יוצרת לקוח בכלל ונשארת מקומית לגמרי.
 */

/** האם יש חיבור לענן (משתני Supabase הוגדרו). */
export function isCloudConfigured(): boolean {
  return Boolean(readSupabaseUrl() && readSupabasePublishableKey());
}

/** לקוח הדפדפן (נטען לפי דרישה), או null כשאין חיבור לענן. */
export async function getCloudBrowserClient(): Promise<SupabaseClient | null> {
  if (!isCloudConfigured()) return null;
  try {
    return (await loadSupabaseBrowserClient()) as unknown as SupabaseClient;
  } catch (err) {
    console.error("getCloudBrowserClient failed:", err);
    return null;
  }
}

const KV_TABLE = "dp_user_kv";
const PAGE_SIZE = 1000; // ברירת-המחדל של max-rows ב-Supabase
const PUSH_BATCH = 200;

async function currentUserId(sb: SupabaseClient): Promise<string | null> {
  // getSession מקומי (בלי בקשת רשת); האכיפה האמיתית היא RLS בשרת.
  const { data } = await sb.auth.getSession();
  return data.session?.user.id ?? null;
}

interface KvRow {
  key: string;
  value: unknown;
  updated_at: string;
  deleted: boolean;
  is_default: boolean | null;
}

export function createSupabaseSyncClient(sb: SupabaseClient): CloudSyncClient {
  return {
    getUserId: () => currentUserId(sb),
    async pullAll() {
      const userId = await currentUserId(sb);
      if (!userId) throw new Error("not signed in");
      const rows: RemoteRow[] = [];
      for (let from = 0; ; from += PAGE_SIZE) {
        const { data, error } = await sb
          .from(KV_TABLE)
          .select("key,value,updated_at,deleted,is_default")
          .eq("user_id", userId)
          .order("key")
          .range(from, from + PAGE_SIZE - 1);
        if (error) throw new Error(error.message);
        const page = (data ?? []) as KvRow[];
        for (const r of page) {
          const updatedAt = Date.parse(r.updated_at);
          if (!Number.isFinite(updatedAt)) continue;
          const row: RemoteRow = { key: r.key, value: r.value, updatedAt, deleted: r.deleted };
          if (r.is_default && !r.deleted) row.isDefault = true;
          rows.push(row);
        }
        if (page.length < PAGE_SIZE) break;
      }
      return rows;
    },
    async push(rows) {
      const written: string[] = [];
      for (let i = 0; i < rows.length; i += PUSH_BATCH) {
        const batch = rows.slice(i, i + PUSH_BATCH).map((r) => ({
          key: r.key,
          value: r.deleted ? null : r.value,
          updated_at: new Date(r.updatedAt).toISOString(),
          deleted: r.deleted,
          is_default: Boolean(r.isDefault),
        }));
        const { data, error } = await sb.rpc("dp_kv_upsert", { p_rows: batch });
        if (error) throw new Error(error.message);
        // המפתחות שהשרת כתב בפועל; שורה שנדחתה (גרסה חדשה יותר כבר בענן) לא מופיעה.
        if (Array.isArray(data)) for (const k of data) if (typeof k === "string") written.push(k);
      }
      return written;
    },
  };
}

const SHARE_TABLE = "dp_shared_trips";

export function createSupabaseShareClient(sb: SupabaseClient): ShareClient {
  return {
    getUserId: () => currentUserId(sb),
    async findActiveLink(tripId) {
      const { data, error } = await sb
        .from(SHARE_TABLE)
        .select("token,created_at")
        .eq("trip_id", tripId)
        .eq("revoked", false)
        .gt("expires_at", new Date().toISOString())
        .order("created_at", { ascending: false })
        .limit(1);
      if (error) throw new Error(error.message);
      const row = (data ?? [])[0] as { token: string; created_at: string } | undefined;
      return row ? ({ token: row.token, createdAt: row.created_at } satisfies ShareLink) : null;
    },
    async insertLink({ token, tripId, snapshot }) {
      const userId = await currentUserId(sb);
      if (!userId) throw new Error("not signed in");
      const { error } = await sb.from(SHARE_TABLE).insert({ token, user_id: userId, trip_id: tripId, snapshot, expires_at: shareLinkExpiry() });
      if (error) throw new Error(error.message);
    },
    async updateSnapshot(token: string, snapshot: SharedTripSnapshot) {
      const { error } = await sb.from(SHARE_TABLE).update({ snapshot, expires_at: shareLinkExpiry() }).eq("token", token);
      if (error) throw new Error(error.message);
    },
    async revokeLink(token) {
      // מחיקה מלאה (לא רק revoked=true): תמונת-המצב לא נשארת בשרת אחרי הביטול.
      const { error } = await sb.from(SHARE_TABLE).delete().eq("token", token);
      if (error) throw new Error(error.message);
    },
    async revokeLinksForTrip(tripId) {
      const { error } = await sb.from(SHARE_TABLE).delete().eq("trip_id", tripId);
      if (error) throw new Error(error.message);
    },
  };
}

/**
 * "מחיקת כל הנתונים" עם גיבוי בענן: מסמן כל שורה של המשתמש כמחוקה (כך שגם
 * מפתחות שקיימים רק בענן, ולא במכשיר הזה, לא יחזרו, והמחיקה תגיע לכל
 * המכשירים המחוברים) ומוחק את קישורי השיתוף. ר' dp_kv_delete_all ב-SQL.
 */
export async function deleteAllCloudData(sb: SupabaseClient): Promise<void> {
  const { error } = await sb.rpc("dp_kv_delete_all");
  if (error) throw new Error(error.message);
}

/**
 * מחיקת החשבון לצמיתות (ר' dp_delete_my_account ב-SQL): המשתמש, הגיבוי
 * בענן וקישורי השיתוף. אחר כך ניתוק מקומי — הטוקן כבר לא תקף.
 */
export async function deleteMyAccount(sb: SupabaseClient): Promise<void> {
  const { error } = await sb.rpc("dp_delete_my_account");
  if (error) throw new Error(error.message);
  await sb.auth.signOut({ scope: "local" }).catch(() => undefined);
}

/** מזהה המשתמש המחובר לענן כרגע, או null (מקומי, בלי בקשת רשת). */
export function cloudUserId(sb: SupabaseClient): Promise<string | null> {
  return currentUserId(sb);
}
