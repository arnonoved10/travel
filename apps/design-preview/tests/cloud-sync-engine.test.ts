import { afterEach, describe, expect, it, vi } from "vitest";
import { collectLocal, createDebouncer, getSyncStatus, readSyncDeviceState, startAutoSync, syncNow, type CloudSyncClient } from "../app/cloud-sync/engine";
import { onLocalWrite, readSyncMeta, stampLocalChange } from "../app/cloud-sync/meta";
import { SYNC_META_KEY, SYNC_STATE_KEY } from "../app/cloud-sync/keys";
import type { RemoteRow } from "../app/cloud-sync/merge";
import { SK, removeStoredKey, saveJSON, tripScopedKey } from "../app/wallet-data";

const EXP = tripScopedKey(SK.expenses, "trip-a");
const STOPS = tripScopedKey("design-preview-trip-stops-v1", "trip-a");
const GEO = tripScopedKey(SK.geoCountry, "trip-a");

/** ענן מזויף בזיכרון — אותה סמנטיקה כמו dp_kv_upsert (שורה ישנה לא דורסת חדשה). */
class FakeCloud implements CloudSyncClient {
  rows = new Map<string, RemoteRow>();
  userId: string | null = "user-1";
  failPull = false;
  failPush = false;
  pulls = 0;
  pushes: RemoteRow[][] = [];
  beforePullReturns?: () => void;
  async getUserId() {
    return this.userId;
  }
  async pullAll() {
    this.pulls++;
    if (this.failPull) throw new Error("network down");
    this.beforePullReturns?.();
    return [...this.rows.values()].map((r) => structuredClone(r));
  }
  async push(rows: RemoteRow[]) {
    if (this.failPush) throw new Error("push rejected");
    this.pushes.push(rows);
    for (const r of rows) {
      const cur = this.rows.get(r.key);
      if (!cur || r.updatedAt >= cur.updatedAt) this.rows.set(r.key, structuredClone(r));
    }
  }
}

function dumpStorage(): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)!;
    out[k] = localStorage.getItem(k)!;
  }
  return out;
}
function seedLocal(key: string, value: unknown, t: number) {
  localStorage.setItem(key, JSON.stringify(value));
  const meta = readSyncMeta();
  meta[key] = { t };
  localStorage.setItem(SYNC_META_KEY, JSON.stringify(meta));
}
function markSynced(userId = "user-1") {
  localStorage.setItem(SYNC_STATE_KEY, JSON.stringify({ userId, lastSyncedAt: 1 }));
}

afterEach(() => {
  vi.useRealTimers();
});

describe("write path stamps modification times", () => {
  it("saveJSON stamps only when the value actually changed", () => {
    vi.spyOn(Date, "now").mockReturnValue(1000);
    saveJSON(EXP, [{ id: "e1" }]); // יצירה ראשונה — זמן אמיתי + דגל "ברירת מחדל" (לא זמן מזויף)
    expect(readSyncMeta()[EXP]).toEqual({ t: 1000, def: true });
    saveJSON(EXP, [{ id: "e1" }, { id: "e2" }]); // עריכה אמיתית — הדגל יורד; אותו מילישנייה → מונוטוני
    expect(readSyncMeta()[EXP]).toEqual({ t: 1001 });
    vi.spyOn(Date, "now").mockReturnValue(2000);
    saveJSON(EXP, [{ id: "e1" }, { id: "e2" }]); // אותו ערך (שמירה-מחדש בטעינת מסך) — לא חותם
    expect(readSyncMeta()[EXP]).toEqual({ t: 1001 });
    saveJSON(EXP, [{ id: "e3" }]);
    expect(readSyncMeta()[EXP]).toEqual({ t: 2000 });
    vi.restoreAllMocks();
  });
  it("re-creating a deleted key is stamped just after its own tombstone (monotonic), as a default", () => {
    vi.spyOn(Date, "now").mockReturnValue(4000); // שעון שחזר אחורה
    stampLocalChange(EXP, true, 5000);
    saveJSON(EXP, ["again"]);
    vi.restoreAllMocks();
    expect(readSyncMeta()[EXP]).toEqual({ t: 5001, def: true });
  });
  it("is monotonic when the device clock goes backwards", () => {
    stampLocalChange(EXP, false, 5000);
    stampLocalChange(EXP, false, 4000);
    expect(readSyncMeta()[EXP]!.t).toBe(5001);
  });
  it("never stamps device-only keys", () => {
    saveJSON(GEO, "JP");
    saveJSON(SK.lastBackupAt, "2026-01-01");
    expect(readSyncMeta()).toEqual({});
  });
  it("removeStoredKey records a tombstone only for keys that existed", () => {
    removeStoredKey(EXP);
    expect(readSyncMeta()[EXP]).toBeUndefined();
    saveJSON(EXP, []);
    removeStoredKey(EXP);
    expect(localStorage.getItem(EXP)).toBeNull();
    expect(readSyncMeta()[EXP]?.d).toBe(true);
  });
  it("notifies local-write listeners (used for debounced push)", () => {
    const seen: string[] = [];
    const off = onLocalWrite((k) => seen.push(k));
    saveJSON(EXP, [1]);
    saveJSON(GEO, "JP");
    off();
    saveJSON(EXP, [2]);
    expect(seen).toEqual([EXP]);
  });
  it("collectLocal reads values, times and tombstones, skipping excluded and non-JSON keys", () => {
    seedLocal(EXP, [1], 10);
    localStorage.setItem(GEO, JSON.stringify("JP"));
    localStorage.setItem("design-preview-broken-v1", "{not json");
    localStorage.setItem("sb-x-auth-token", "secret");
    localStorage.setItem(STOPS, JSON.stringify([]));
    const meta = readSyncMeta();
    meta["design-preview-gone-v1"] = { t: 30, d: true };
    localStorage.setItem(SYNC_META_KEY, JSON.stringify(meta));
    const snap = collectLocal(localStorage);
    expect([...snap.keys()].sort()).toEqual([EXP, STOPS, "design-preview-gone-v1"].sort());
    expect(snap.get(EXP)!.entry).toEqual({ value: [1], updatedAt: 10, deleted: false });
    expect(snap.get(STOPS)!.entry.updatedAt).toBe(0);
    expect(snap.get("design-preview-gone-v1")!.entry).toEqual({ value: null, updatedAt: 30, deleted: true });
  });
});

describe("syncNow", () => {
  it("pulls, applies remote changes locally, pushes local changes and records state", async () => {
    const cloud = new FakeCloud();
    markSynced();
    seedLocal(EXP, [{ id: "e1" }], 100);
    cloud.rows.set(STOPS, { key: STOPS, value: [{ id: "s1", city: "קיוטו" }], updatedAt: 200, deleted: false });
    const applied: string[][] = [];
    const status = await syncNow(cloud, { now: () => 5000, onApplied: (k) => applied.push(k) });
    expect(status).toEqual({ state: "ok", at: 5000, pulled: 1, pushed: 1 });
    expect(JSON.parse(localStorage.getItem(STOPS)!)).toEqual([{ id: "s1", city: "קיוטו" }]);
    expect(readSyncMeta()[STOPS]).toEqual({ t: 200 });
    expect(cloud.rows.get(EXP)).toEqual({ key: EXP, value: [{ id: "e1" }], updatedAt: 100, deleted: false });
    expect(applied).toEqual([[STOPS]]);
    expect(readSyncDeviceState(localStorage)).toEqual({ userId: "user-1", lastSyncedAt: 5000 });
    expect(getSyncStatus()).toEqual(status);
  });

  it("pull failure → error status and local data untouched", async () => {
    const cloud = new FakeCloud();
    cloud.failPull = true;
    seedLocal(EXP, [1], 100);
    const before = dumpStorage();
    const status = await syncNow(cloud);
    expect(status.state).toBe("error");
    expect(status.state === "error" && status.reason).toBe("failed");
    expect(status.state === "error" && status.message).toContain("לא נפגעו");
    expect(dumpStorage()).toEqual(before);
  });

  it("push failure → error status, remote changes not applied, nothing local changed", async () => {
    const cloud = new FakeCloud();
    markSynced();
    cloud.failPush = true;
    seedLocal(EXP, [1], 100);
    cloud.rows.set(STOPS, { key: STOPS, value: ["remote"], updatedAt: 200, deleted: false });
    const before = dumpStorage();
    const status = await syncNow(cloud);
    expect(status.state).toBe("error");
    expect(dumpStorage()).toEqual(before);
  });

  it("signed out → no network calls besides auth, nothing touched", async () => {
    const cloud = new FakeCloud();
    cloud.userId = null;
    seedLocal(EXP, [1], 100);
    const before = dumpStorage();
    expect(await syncNow(cloud)).toEqual({ state: "signed-out" });
    expect(cloud.pulls).toBe(0);
    expect(dumpStorage()).toEqual(before);
  });

  it("refuses to mix data when the device was synced with a different account", async () => {
    const cloud = new FakeCloud();
    markSynced("someone-else");
    seedLocal(EXP, [1], 100);
    const before = dumpStorage();
    const status = await syncNow(cloud);
    expect(status.state === "error" && status.reason).toBe("different-user");
    expect(cloud.pulls).toBe(0);
    expect(dumpStorage()).toEqual(before);
  });

  it("first sync with existing local data merges both sides without losing anything", async () => {
    const cloud = new FakeCloud();
    // נתונים מקומיים מלפני שהסנכרון היה קיים (בלי חתימות).
    localStorage.setItem(EXP, JSON.stringify([{ id: "e-phone", amount: 10 }]));
    localStorage.setItem(GEO, JSON.stringify("JP"));
    localStorage.setItem("design-preview-custom-trips-v1", JSON.stringify([{ id: "trip-a", name: "יפן" }]));
    cloud.rows.set(EXP, { key: EXP, value: [{ id: "e-laptop", amount: 20 }], updatedAt: 300, deleted: false });
    cloud.rows.set(STOPS, { key: STOPS, value: [{ id: "s1" }], updatedAt: 300, deleted: false });
    cloud.rows.set("design-preview-hidden-trips-v1", { key: "design-preview-hidden-trips-v1", value: null, updatedAt: 300, deleted: true });

    const status = await syncNow(cloud, { now: () => 9000, onApplied: () => {} });
    expect(status.state).toBe("ok");
    const merged = [{ id: "e-laptop", amount: 20 }, { id: "e-phone", amount: 10 }];
    expect(JSON.parse(localStorage.getItem(EXP)!)).toEqual(merged);
    expect(cloud.rows.get(EXP)!.value).toEqual(merged);
    expect(JSON.parse(localStorage.getItem(STOPS)!)).toEqual([{ id: "s1" }]);
    expect(cloud.rows.get("design-preview-custom-trips-v1")!.value).toEqual([{ id: "trip-a", name: "יפן" }]);
    expect(cloud.rows.has(GEO)).toBe(false); // מכשיר-בלבד
    expect(localStorage.getItem(GEO)).toBe(JSON.stringify("JP"));

    // סנכרון שני: הכול כבר מתואם — אין דחיפות נוספות.
    const pushesBefore = cloud.pushes.length;
    expect(await syncNow(cloud, { now: () => 9500, onApplied: () => {} })).toEqual({ state: "ok", at: 9500, pulled: 0, pushed: 0 });
    expect(cloud.pushes.length).toBe(pushesBefore);
  });

  it("propagates deletions between two devices", async () => {
    const cloud = new FakeCloud();
    const deviceA = localStorage;
    // מכשיר A יוצר ומסנכרן
    vi.spyOn(Date, "now").mockReturnValue(1000);
    saveJSON(EXP, [{ id: "e1" }]);
    await syncNow(cloud, { onApplied: () => {} });

    // מכשיר B (אחסון נפרד) מקבל
    const deviceB = new (deviceA.constructor as { new (): Storage })();
    (globalThis as unknown as { localStorage: Storage }).localStorage = deviceB;
    await syncNow(cloud, { onApplied: () => {} });
    expect(JSON.parse(deviceB.getItem(EXP)!)).toEqual([{ id: "e1" }]);

    // B מוחק → A מקבל את המחיקה
    vi.spyOn(Date, "now").mockReturnValue(2000);
    removeStoredKey(EXP);
    await syncNow(cloud, { onApplied: () => {} });
    expect(cloud.rows.get(EXP)).toMatchObject({ deleted: true, updatedAt: 2000 });

    (globalThis as unknown as { localStorage: Storage }).localStorage = deviceA;
    await syncNow(cloud, { onApplied: () => {} });
    expect(deviceA.getItem(EXP)).toBeNull();
    expect(readSyncMeta()[EXP]).toEqual({ t: 2000, d: true });
    vi.restoreAllMocks();
  });

  it("a screen writing an empty default before the pull arrives never wipes real cloud data", async () => {
    const cloud = new FakeCloud();
    markSynced();
    cloud.rows.set(EXP, { key: EXP, value: [{ id: "from-other-device" }], updatedAt: 1000, deleted: false });
    vi.spyOn(Date, "now").mockReturnValue(9_000_000);
    saveJSON(EXP, []); // ברירת-מחדל של מסך שנפתח לפני המשיכה
    const status = await syncNow(cloud, { onApplied: () => {} });
    vi.restoreAllMocks();
    expect(status).toMatchObject({ state: "ok", pushed: 0, pulled: 1 });
    expect(JSON.parse(localStorage.getItem(EXP)!)).toEqual([{ id: "from-other-device" }]);
    expect(cloud.rows.get(EXP)!.value).toEqual([{ id: "from-other-device" }]);
  });

  it("never overwrites a local edit made while the sync was in flight", async () => {
    const cloud = new FakeCloud();
    markSynced();
    seedLocal(STOPS, ["old"], 100);
    cloud.rows.set(STOPS, { key: STOPS, value: ["remote"], updatedAt: 200, deleted: false });
    cloud.beforePullReturns = () => {
      vi.spyOn(Date, "now").mockReturnValue(300);
      saveJSON(STOPS, ["typed-during-sync"]);
      vi.restoreAllMocks();
    };
    const status = await syncNow(cloud, { onApplied: () => {} });
    expect(status.state).toBe("ok");
    expect(JSON.parse(localStorage.getItem(STOPS)!)).toEqual(["typed-during-sync"]);
    expect(readSyncMeta()[STOPS]).toEqual({ t: 300 });
  });

  it("coalesces concurrent calls into one follow-up run", async () => {
    const cloud = new FakeCloud();
    markSynced();
    const results = await Promise.all([syncNow(cloud), syncNow(cloud), syncNow(cloud)]);
    expect(results.every((r) => r.state === "ok")).toBe(true);
    expect(cloud.pulls).toBe(2);
  });
});

describe("auto sync (debounced push, pull on sign-in and online)", () => {
  it("debouncer fires once after the quiet period", () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const d = createDebouncer(fn, 1000);
    d.trigger();
    vi.advanceTimersByTime(500);
    d.trigger();
    vi.advanceTimersByTime(999);
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(1);
    d.trigger();
    d.cancel();
    vi.advanceTimersByTime(5000);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("syncs on sign-in, debounces local writes, syncs on online, stops when signed out", async () => {
    vi.useFakeTimers();
    const cloud = new FakeCloud();
    markSynced();
    let setAuth: (signedIn: boolean) => void = () => {};
    const target = new EventTarget();
    const stop = startAutoSync(cloud, {
      subscribeAuth: (cb) => {
        setAuth = cb;
        return () => {};
      },
      debounceMs: 4000,
      eventTarget: target,
      env: { onApplied: () => {} },
    });

    saveJSON(EXP, [1]); // לפני התחברות — לא מסנכרן
    await vi.advanceTimersByTimeAsync(5000);
    expect(cloud.pulls).toBe(0);

    setAuth(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(cloud.pulls).toBe(1);
    setAuth(true); // רענון טוקן — לא סנכרון נוסף
    await vi.advanceTimersByTimeAsync(0);
    expect(cloud.pulls).toBe(1);

    saveJSON(EXP, [1, 2]);
    saveJSON(EXP, [1, 2, 3]);
    saveJSON(STOPS, ["x"]);
    await vi.advanceTimersByTimeAsync(3999);
    expect(cloud.pulls).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(cloud.pulls).toBe(2);
    expect(cloud.rows.get(EXP)!.value).toEqual([1, 2, 3]);

    target.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(0);
    expect(cloud.pulls).toBe(3);

    setAuth(false);
    saveJSON(EXP, [9]);
    target.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(cloud.pulls).toBe(3);
    expect(getSyncStatus()).toEqual({ state: "signed-out" });

    stop();
    setAuth(true);
    await vi.advanceTimersByTimeAsync(0);
    // אחרי stop — מנוי-האימות המזויף לא מבוטל, אבל מאזיני הכתיבה וה-online כן.
    saveJSON(EXP, [10]);
    target.dispatchEvent(new Event("online"));
    const pullsAfterStop = cloud.pulls;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(cloud.pulls).toBe(pullsAfterStop);
  });
});
