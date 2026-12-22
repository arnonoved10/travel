"use client";

import { useDialog } from "../use-dialog";
import { useEffect, useState } from "react";
import { COLOR, SPACE, PrimaryButton, SecondaryButton, DangerButton, Ltr } from "../design-system";
import { readTripSnapshot, type DemoTrip } from "../trips-data";
import { shareOrCopy } from "../share-link";
import { buildSharedTripSnapshot, createOrRefreshShareLink, loadShareLink, SHARE_LINK_TTL_DAYS, revokeShareLink, sharedTripUrl, type ShareClient, type ShareLink } from "./share";
import { createSupabaseShareClient, getCloudBrowserClient, isCloudConfigured } from "./supabase-client";

type View = { kind: "not-configured" } | { kind: "loading" } | { kind: "error"; message: string } | { kind: "ready"; link: ShareLink | null };

/**
 * גיליון "שיתוף בקישור" בסקירת הטיול: יצירה / עדכון תוכן / ביטול של קישור
 * לקריאה בלבד. בלי חיבור לענן — הודעה ברורה (לא כפתור מת).
 */
export function ShareTripLinkSheet({ trip, onClose }: { trip: DemoTrip; onClose: () => void }) {
  const [client, setClient] = useState<ShareClient | null>(null);
  const [view, setView] = useState<View>(() => (isCloudConfigured() ? { kind: "loading" } : { kind: "not-configured" }));

  // ספריית Supabase נטענת לפי דרישה — רק כשהחלון נפתח ויש חיבור לענן.
  useEffect(() => {
    let active = true;
    void getCloudBrowserClient().then((sb) => {
      if (!active) return;
      if (sb) setClient(createSupabaseShareClient(sb));
      else setView({ kind: "not-configured" });
    });
    return () => {
      active = false;
    };
  }, []);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!client) return;
    let active = true;
    loadShareLink(client, trip.id).then((r) => {
      if (active) setView(r.ok ? { kind: "ready", link: r.link } : { kind: "error", message: r.message });
    });
    return () => {
      active = false;
    };
  }, [client, trip.id]);

  const url = view.kind === "ready" && view.link && typeof window !== "undefined" ? sharedTripUrl(window.location.origin, view.link.token) : "";

  async function createOrRefresh() {
    if (!client) return;
    setBusy(true);
    setNotice(null);
    const snapshot = buildSharedTripSnapshot(trip, readTripSnapshot(trip.id));
    const r = await createOrRefreshShareLink(client, trip.id, snapshot);
    setBusy(false);
    if (r.ok) {
      setNotice(view.kind === "ready" && view.link ? "תוכן הקישור עודכן למצב הנוכחי של הטיול" : "הקישור נוצר");
      setView({ kind: "ready", link: r.link });
    } else setNotice(r.message);
  }

  async function revoke() {
    if (!client || view.kind !== "ready" || !view.link) return;
    if (!confirm("לבטל את הקישור? מי שקיבל אותו לא יוכל לצפות בטיול יותר.")) return;
    setBusy(true);
    const r = await revokeShareLink(client, view.link.token);
    setBusy(false);
    if (r.ok) {
      setView({ kind: "ready", link: null });
      setNotice("הקישור בוטל");
    } else setNotice(r.message);
  }

  async function copyOrShare() {
    if (!url) return;
    const outcome = await shareOrCopy({ title: trip.name, text: url });
    if (outcome === "copied") setNotice("הקישור הועתק");
    else if (outcome === "failed") setNotice("לא ניתן להעתיק אוטומטית — סמנו את הקישור והעתיקו ידנית");
  }

  const textStyle = { fontSize: "12.5px", color: COLOR.textSecondary, lineHeight: 1.6 } as const;

  const dialogRef = useDialog(onClose);
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 200, display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
      <div onClick={onClose} style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.6)" }} />
      <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label="שיתוף בקישור" style={{ position: "relative", width: "100%", maxWidth: "480px", background: "#0e1930", borderTop: "1px solid rgba(120,150,200,0.2)", borderTopLeftRadius: "20px", borderTopRightRadius: "20px", padding: "16px", maxHeight: "85vh", overflowY: "auto", display: "flex", flexDirection: "column", gap: SPACE.md }}>
        <div style={{ fontSize: "15px", fontWeight: 800, color: "#f4f6fb" }}>שיתוף בקישור</div>

        {view.kind === "not-configured" ? (
          <div role="note" style={textStyle}>
            שיתוף בקישור דורש חיבור לענן, שעדיין לא הוגדר באפליקציה — כרגע כל נתוני הטיול שמורים רק במכשיר הזה, ולכן מי שיקבל קישור לא יוכל לראות אותם.
            <br />
            בינתיים אפשר לשתף סיכום של הטיול כטקסט דרך כפתור השיתוף שבראש המסך.
          </div>
        ) : view.kind === "loading" ? (
          <div role="status" style={textStyle}>טוען…</div>
        ) : view.kind === "error" ? (
          <div role="alert" style={{ ...textStyle, color: COLOR.danger }}>{view.message}</div>
        ) : (
          <>
            <div style={textStyle}>
              מי שיקבל את הקישור יראה, בלי התחברות ובלי אפשרות לערוך: תאריכים, יעדים ושמות מלונות, מספרי טיסות ושעותיהן, התוכנית היומית וסיכום ההזמנות.
              <br />
              <strong style={{ color: COLOR.textPrimary }}>לא</strong> משותפים: הוצאות, ארנק ותקציב, כרטיסי אשראי, מספרי אישור, טלפונים וכתובות של הזמנות, הערות אישיות ומסמכים.
              <br />
              הקישור מציג את הטיול כפי שהוא ברגע היצירה או העדכון האחרון.
              <br />
              כל מי שמחזיק בקישור יכול לצפות בו — שתפו רק עם מי שאתם סומכים עליו (הקישור חושף גם מתי אתם לא בבית). תוקפו {SHARE_LINK_TTL_DAYS} יום, ואפשר לבטל אותו בכל רגע.
            </div>
            {view.link ? (
              <>
                <div style={{ padding: "10px 12px", borderRadius: "12px", background: COLOR.cardElevated, border: `1px solid ${COLOR.border}`, fontSize: "12px", userSelect: "all", wordBreak: "break-all" }}>
                  <Ltr text={url} />
                </div>
                <PrimaryButton disabled={busy} onClick={() => void copyOrShare()}>
                  העתקה / שליחה של הקישור
                </PrimaryButton>
                <SecondaryButton disabled={busy} onClick={() => void createOrRefresh()}>
                  עדכון הקישור לתוכן הנוכחי
                </SecondaryButton>
                <DangerButton disabled={busy} onClick={() => void revoke()}>
                  ביטול הקישור
                </DangerButton>
              </>
            ) : (
              <PrimaryButton disabled={busy} onClick={() => void createOrRefresh()}>
                יצירת קישור לשיתוף
              </PrimaryButton>
            )}
          </>
        )}

        {notice ? (
          <div role="status" style={{ fontSize: "12px", color: COLOR.textPrimary }}>
            {notice}
          </div>
        ) : null}
        <SecondaryButton onClick={onClose}>סגירה</SecondaryButton>
      </div>
    </div>
  );
}
