"use client";

import { useEffect } from "react";
import { setSyncStatus, startAutoSync } from "./engine";
import { createSupabaseSyncClient, getCloudBrowserClient, isCloudConfigured } from "./supabase-client";

/**
 * מותקן תמיד ב-layout.tsx (באותו דפוס כמו ImageMigrationRunner). בלי משתני
 * Supabase — לא עושה כלום בכלל, והאפליקציה מקומית בדיוק כמו קודם. עם
 * חיבור: משיכה בהתחברות ובחזרת רשת, דחיפה מושהית אחרי כל שינוי מקומי.
 */
export function CloudSyncRunner(): null {
  useEffect(() => {
    if (!isCloudConfigured()) {
      setSyncStatus({ state: "not-configured" });
      return;
    }
    const sb = getCloudBrowserClient();
    if (!sb) return;
    return startAutoSync(createSupabaseSyncClient(sb), {
      subscribeAuth: (cb) => {
        const { data } = sb.auth.onAuthStateChange((_event, session) => {
          // מחוץ ל-callback: קריאה ל-Supabase מתוך onAuthStateChange עלולה להיתקע.
          const signedIn = Boolean(session?.user);
          setTimeout(() => cb(signedIn), 0);
        });
        return () => data.subscription.unsubscribe();
      },
    });
  }, []);
  return null;
}
