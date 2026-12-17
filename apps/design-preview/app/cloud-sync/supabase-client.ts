import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { readSupabasePublishableKey, readSupabaseUrl } from "@/lib/supabase/env";
import type { CloudSyncClient } from "./engine";
import type { RemoteRow } from "./merge";
import type { ShareClient, ShareLink, SharedTripSnapshot } from "./share";

/**
 * מתאמי Supabase ל-CloudSyncClient/ShareClient. כל השאר (מיזוג/מנוע/סינון)
 * לא יודע על Supabase — כך שהבדיקות רצות עם זיוף בזיכרון, ובלי משתני
 * הסביבה האפליקציה לא יוצרת לקוח בכלל ונשארת מקומית לגמרי.
 */

/** האם יש חיבור לענן (משתני Supabase הוגדרו). */
export function isCloudConfigured(): boolean {
  return Boolean(readSupabaseUrl() && readSupabasePublishableKey());
}

let browserClient: SupabaseClient | null = null;
/** לקוח הדפדפן, או null כשאין חיבור לענן. */
export function getCloudBrowserClient(): SupabaseClient | null {
  if (!isCloudConfigured()) return null;
  try {
    browserClient ??= createSupabaseBrowserClient();
    return browserClient;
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
          .select("key,value,updated_at,deleted")
          .eq("user_id", userId)
          .order("key")
          .range(from, from + PAGE_SIZE - 1);
        if (error) throw new Error(error.message);
        const page = (data ?? []) as KvRow[];
        for (const r of page) {
          const updatedAt = Date.parse(r.updated_at);
          if (Number.isFinite(updatedAt)) rows.push({ key: r.key, value: r.value, updatedAt, deleted: r.deleted });
        }
        if (page.length < PAGE_SIZE) break;
      }
      return rows;
    },
    async push(rows) {
      for (let i = 0; i < rows.length; i += PUSH_BATCH) {
        const batch = rows.slice(i, i + PUSH_BATCH).map((r) => ({
          key: r.key,
          value: r.deleted ? null : r.value,
          updated_at: new Date(r.updatedAt).toISOString(),
          deleted: r.deleted,
        }));
        const { error } = await sb.rpc("dp_kv_upsert", { p_rows: batch });
        if (error) throw new Error(error.message);
      }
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
        .order("created_at", { ascending: false })
        .limit(1);
      if (error) throw new Error(error.message);
      const row = (data ?? [])[0] as { token: string; created_at: string } | undefined;
      return row ? ({ token: row.token, createdAt: row.created_at } satisfies ShareLink) : null;
    },
    async insertLink({ token, tripId, snapshot }) {
      const userId = await currentUserId(sb);
      if (!userId) throw new Error("not signed in");
      const { error } = await sb.from(SHARE_TABLE).insert({ token, user_id: userId, trip_id: tripId, snapshot });
      if (error) throw new Error(error.message);
    },
    async updateSnapshot(token: string, snapshot: SharedTripSnapshot) {
      const { error } = await sb.from(SHARE_TABLE).update({ snapshot }).eq("token", token);
      if (error) throw new Error(error.message);
    },
    async revokeLink(token) {
      const { error } = await sb.from(SHARE_TABLE).update({ revoked: true }).eq("token", token);
      if (error) throw new Error(error.message);
    },
  };
}
