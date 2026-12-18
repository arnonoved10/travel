"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { getSyncStatus, readSyncDeviceState, subscribeSyncStatus, syncNow, type SyncStatus } from "./engine";
import { createSupabaseSyncClient, getCloudBrowserClient, isCloudConfigured } from "./supabase-client";

// אותה פלטה כמו שאר מסך ההגדרות (more/page.tsx).
import { COLOR } from "../shared";

export const CLOUD_NOT_CONFIGURED_MESSAGE = "גיבוי וסנכרון בענן דורשים חיבור לענן, שעדיין לא הוגדר באפליקציה. בינתיים כל הנתונים נשמרים רק במכשיר הזה.";

const SERVER_STATUS: SyncStatus = { state: "idle" };
const DEFERRED_MESSAGE = "יש עדכונים מהענן — הם ייכנסו כשתסיימו למלא את הטופס הפתוח.";

function fmtTime(ms: number): string {
  return new Date(ms).toLocaleString("he-IL", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function describe(status: SyncStatus, configured: boolean, lastSyncedAt: number | undefined): { text: string; tone: "muted" | "danger" } {
  if (!configured) return { text: "לא מחובר לענן — הנתונים נשמרים רק במכשיר הזה", tone: "muted" };
  switch (status.state) {
    case "syncing":
      return { text: "מסנכרן…", tone: "muted" };
    case "signed-out":
      return { text: "לא מחובר לחשבון — התחברו כדי לגבות לענן", tone: "muted" };
    case "ok":
      return { text: `סונכרן לאחרונה: ${fmtTime(status.at)}`, tone: "muted" };
    case "error":
      return { text: status.message, tone: "danger" };
    case "deferred":
      return { text: DEFERRED_MESSAGE, tone: "muted" };
    default:
      return { text: lastSyncedAt ? `סונכרן לאחרונה: ${fmtTime(lastSyncedAt)}` : "טרם סונכרן", tone: "muted" };
  }
}

/** שורת "גיבוי בענן" במסך ההגדרות: מצב + "סנכרן עכשיו". */
export function CloudBackupRow({ showToast }: { showToast: (message: string) => void }) {
  const status = useSyncExternalStore(subscribeSyncStatus, getSyncStatus, () => SERVER_STATUS);
  const [configured, setConfigured] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | undefined>(undefined);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads env/localStorage after mount to avoid an SSR hydration mismatch
    setConfigured(isCloudConfigured());
    setLastSyncedAt(readSyncDeviceState(localStorage).lastSyncedAt);
  }, [status]);

  async function handleSync() {
    const sb = await getCloudBrowserClient();
    if (!sb) {
      showToast(CLOUD_NOT_CONFIGURED_MESSAGE);
      return;
    }
    const result = await syncNow(createSupabaseSyncClient(sb));
    if (result.state === "ok") showToast(result.pulled || result.pushed ? `הסנכרון הושלם (${result.pushed} נשלחו, ${result.pulled} התקבלו)` : "הכול מסונכרן");
    else if (result.state === "signed-out") showToast("צריך להתחבר לחשבון כדי לסנכרן");
    else if (result.state === "error") showToast(result.message);
    else if (result.state === "deferred") showToast(DEFERRED_MESSAGE);
  }

  const { text, tone } = describe(status, configured, lastSyncedAt);
  const busy = status.state === "syncing";
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px" }}>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: "13px", fontWeight: 700, color: "#fff" }}>גיבוי בענן</div>
        <div role="status" style={{ fontSize: "11px", color: tone === "danger" ? COLOR.danger : COLOR.textSecondary, marginTop: "2px", lineHeight: 1.5 }}>
          {text}
        </div>
      </div>
      <button
        type="button"
        onClick={() => void handleSync()}
        disabled={busy}
        aria-busy={busy}
        style={{ flexShrink: 0, padding: "8px 14px", borderRadius: "10px", background: "rgba(138,90,223,0.18)", border: `1px solid ${COLOR.purple}55`, color: "#c9b3ff", fontSize: "12px", fontWeight: 700, cursor: busy ? "default" : "pointer", opacity: busy ? 0.6 : 1 }}
      >
        סנכרן עכשיו
      </button>
    </div>
  );
}
