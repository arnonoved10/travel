"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { useEffect } from "react";
import { configureSyncEnv, setSyncStatus, startAutoSync } from "./engine";
import { isSyncableKey, SHARE_REVOKE_QUEUE_KEY } from "./keys";
import { revokeTripShareLinks } from "./share";
import { createSupabaseShareClient, createSupabaseSyncClient, getCloudBrowserClient, isCloudConfigured } from "./supabase-client";

// אותם שמות-אירועים כמו ב-wallet-data.ts / trips-data.ts — מחרוזות מפורשות
// כדי לא למשוך את מודולי-הנתונים לכאן.
const LOCAL_DATA_CHANGED_EVENT = "design-preview-local-data-changed";
const TRIP_DELETED_EVENT = "design-preview-trip-deleted";

/** מסכים שכולם טופס (הוספה/עריכה) — לא מרעננים בזמן שהמשתמש בהם. */
const FORM_ROUTES = /^\/(bookings\/new|trips\/new|trips\/[^/]+\/plan\/add|wallet\/(add|convert|deposit\/new|expense\/(new|batch|scan)|cards\/[^/]+)|route\/reorder|profile|backup|login|register)\/?$/;

/**
 * האם המשתמש באמצע מילוי טופס: שדה בפוקוס, חלונית פתוחה, או מסך-טופס.
 * בזמן כזה לא מחילים שינויים מהענן ולא מרעננים — כדי לא לאבד את מה שהוקלד.
 */
export function isUserEditing(): boolean {
  if (typeof document === "undefined") return false;
  const el = document.activeElement as HTMLElement | null;
  if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable)) return true;
  if (document.querySelector('dialog[open], [role="dialog"], [aria-modal="true"]')) return true;
  return FORM_ROUTES.test(window.location.pathname);
}

let reloadPending = false;
/**
 * רענון הדף אחרי שנתונים השתנו מתחת למסכים (משיכה מהענן / לשונית אחרת).
 * מסכים רבים טוענים פעם אחת ומחזיקים את הנתונים בזיכרון; בלי רענון, הפעולה
 * הבאה שלהם הייתה כותבת את הגרסה הישנה מעל מה שנמשך — ובסנכרון הבא זה היה
 * נראה כמו מחיקה מכוונת של הרשומות החדשות. לא מרעננים באמצע טופס או כשהדף
 * מוסתר — מחכים לסיום (blur / סגירת החלונית / חזרה לדף).
 */
function scheduleReload() {
  if (reloadPending) return;
  reloadPending = true;
  const tryReload = () => {
    if (document.visibilityState === "hidden" || isUserEditing()) return false;
    window.location.reload();
    return true;
  };
  if (tryReload()) return;
  const timer = setInterval(() => {
    if (tryReload()) clearInterval(timer);
  }, 2000);
}

function notifyApplied(keys: string[]) {
  window.dispatchEvent(new CustomEvent(LOCAL_DATA_CHANGED_EVENT, { detail: { key: "cloud-sync", keys } }));
}

// ============================== ביטול קישורי שיתוף של טיול שנמחק ==============================

function readRevokeQueue(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(SHARE_REVOKE_QUEUE_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}
function writeRevokeQueue(ids: string[]) {
  try {
    if (ids.length) localStorage.setItem(SHARE_REVOKE_QUEUE_KEY, JSON.stringify(ids));
    else localStorage.removeItem(SHARE_REVOKE_QUEUE_KEY);
  } catch (err) {
    console.error("share revoke queue write failed:", err);
  }
}

/**
 * מותקן תמיד ב-layout.tsx (באותו דפוס כמו ImageMigrationRunner). בלי משתני
 * Supabase — לא עושה כלום בכלל, והאפליקציה מקומית בדיוק כמו קודם. עם
 * חיבור: משיכה בהתחברות, בחזרת רשת, בחזרה לאפליקציה ומחזורית; דחיפה מושהית
 * אחרי כל שינוי מקומי; רענון המסכים אחרי שינויים מהענן; ביטול קישורי-שיתוף
 * של טיולים שנמחקו.
 */
export function CloudSyncRunner(): null {
  useEffect(() => {
    if (!isCloudConfigured()) {
      setSyncStatus({ state: "not-configured" });
      return;
    }
    // ספריית Supabase נטענת לפי דרישה, כדי שלא תכביד על הטעינה של כל מסך.
    let cancelled = false;
    let stop: (() => void) | undefined;
    void getCloudBrowserClient().then((sb) => {
      if (cancelled || !sb) return;
      stop = startCloudSync(sb);
    });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);
  return null;
}

/** מפעיל את הסנכרון והאזנות האירועים; מחזיר פונקציית עצירה. */
function startCloudSync(sb: SupabaseClient): () => void {
  configureSyncEnv({
    canApply: () => !isUserEditing(),
    onApplied: (keys) => {
      notifyApplied(keys);
      scheduleReload();
    },
  });

  // לשונית אחרת שינתה נתונים (סנכרון או עריכה) — אותה בעיית "נתונים ישנים בזיכרון".
  const onStorage = (e: StorageEvent) => {
    if (e.storageArea !== localStorage) return;
    if (e.key !== null && !isSyncableKey(e.key)) return;
    notifyApplied(e.key ? [e.key] : []);
    scheduleReload();
  };
  window.addEventListener("storage", onStorage);

  const shareClient = createSupabaseShareClient(sb);
  let draining = false;
  const drainRevokeQueue = async () => {
    if (draining) return;
    draining = true;
    try {
      for (const tripId of readRevokeQueue()) {
        const r = await revokeTripShareLinks(shareClient, tripId);
        if (!r.ok) break; // לא מחובר / אין רשת — ננסה בהתחברות הבאה
        writeRevokeQueue(readRevokeQueue().filter((id) => id !== tripId));
      }
    } finally {
      draining = false;
    }
  };
  const onTripDeleted = (e: Event) => {
    const tripId = (e as CustomEvent<{ tripId?: string }>).detail?.tripId;
    if (!tripId) return;
    const queue = readRevokeQueue();
    if (!queue.includes(tripId)) writeRevokeQueue([...queue, tripId]);
    void drainRevokeQueue();
  };
  window.addEventListener(TRIP_DELETED_EVENT, onTripDeleted);

  const stopAutoSync = startAutoSync(createSupabaseSyncClient(sb), {
    subscribeAuth: (cb) => {
      const { data } = sb.auth.onAuthStateChange((_event, session) => {
        // מחוץ ל-callback: קריאה ל-Supabase מתוך onAuthStateChange עלולה להיתקע.
        const signedIn = Boolean(session?.user);
        setTimeout(() => {
          cb(signedIn);
          if (signedIn) void drainRevokeQueue();
        }, 0);
      });
      return () => data.subscription.unsubscribe();
    },
  });
  return () => {
    stopAutoSync();
    configureSyncEnv({});
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(TRIP_DELETED_EVENT, onTripDeleted);
  };
}
