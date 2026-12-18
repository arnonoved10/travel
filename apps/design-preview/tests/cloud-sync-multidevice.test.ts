import { afterEach, describe, expect, it, vi } from "vitest";
import { syncNow, type CloudSyncClient } from "../app/cloud-sync/engine";
import { hashValue as mergeHash, mergeEntries, mergeRecordArrays, type RemoteRow } from "../app/cloud-sync/merge";
import { readSyncBase, readSyncMeta } from "../app/cloud-sync/meta";
import { SYNC_STATE_KEY } from "../app/cloud-sync/keys";
import { SK, saveJSON, tripScopedKey } from "../app/wallet-data";

// נתונים בדיוניים בלבד.
const EXP = tripScopedKey(SK.expenses, "trip-a");
const BAL = tripScopedKey(SK.balances, "trip-a");
const STOPS = tripScopedKey("design-preview-trip-stops-v1", "trip-a");
const CCY = tripScopedKey(SK.baseCcy, "trip-a");

/**
 * ענן מזויף עם אותה סמנטיקה כמו dp_kv_upsert ב-supabase-setup.sql:
 * ברירת-מחדל לעולם לא דורסת ערך אמיתי; אחרת שורה ישנה לא דורסת חדשה;
 * מחזיר את המפתחות שנכתבו בפועל.
 */
class FakeCloud implements CloudSyncClient {
  rows = new Map<string, RemoteRow>();
  beforePushApplies?: () => void;
  async getUserId() {
    return "user-1";
  }
  async pullAll() {
    return [...this.rows.values()].map((r) => structuredClone(r));
  }
  async push(rows: RemoteRow[]) {
    const hook = this.beforePushApplies;
    this.beforePushApplies = undefined;
    hook?.();
    const written: string[] = [];
    for (const r of rows) {
      const cur = this.rows.get(r.key);
      const incomingDefault = Boolean(r.isDefault) && !r.deleted;
      const curDefault = Boolean(cur?.isDefault);
      const ok = !cur || (curDefault && !incomingDefault) || (r.updatedAt >= cur.updatedAt && (curDefault || !incomingDefault));
      if (ok) {
        this.rows.set(r.key, structuredClone(r));
        written.push(r.key);
      }
    }
    return written;
  }
}

type Device = Storage;
const MemoryStorage = () => globalThis.localStorage.constructor as { new (): Storage };
function newDevice(): Device {
  const d = new (MemoryStorage())();
  d.setItem(SYNC_STATE_KEY, JSON.stringify({ userId: "user-1", lastSyncedAt: 1 })); // כבר מחובר (לא סנכרון ראשון)
  return d;
}
function on<T>(device: Device, fn: () => T): T {
  (globalThis as unknown as { localStorage: Storage }).localStorage = device;
  return fn();
}
async function sync(device: Device, cloud: FakeCloud, now: number) {
  (globalThis as unknown as { localStorage: Storage }).localStorage = device;
  return syncNow(cloud, { now: () => now, onApplied: () => {} });
}
function read(device: Device, key: string): unknown {
  const raw = device.getItem(key);
  return raw == null ? null : JSON.parse(raw);
}
const ids = (v: unknown) => (v as { id: string }[]).map((x) => x.id).sort();
function at<T>(ms: number, fn: () => T): T {
  const spy = vi.spyOn(Date, "now").mockReturnValue(ms);
  try {
    return fn();
  } finally {
    spy.mockRestore();
  }
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("scenario: two devices add different records to the same key", () => {
  it("keeps both records (three-way merge, not whole-key last-write-wins)", async () => {
    const cloud = new FakeCloud();
    const A = newDevice();
    const B = newDevice();
    on(A, () => at(1000, () => saveJSON(EXP, [{ id: "e0", amount: 5 }])));
    await sync(A, cloud, 1100);
    await sync(B, cloud, 1200);
    expect(ids(read(B, EXP))).toEqual(["e0"]);

    // B מוסיף ומסנכרן; A מוסיף הוצאה משלו בלי למשוך קודם (ובזמן מאוחר יותר).
    on(B, () => at(2000, () => saveJSON(EXP, [...(read(B, EXP) as object[]), { id: "e-b", amount: 7 }])));
    await sync(B, cloud, 2100);
    on(A, () => at(3000, () => saveJSON(EXP, [...(read(A, EXP) as object[]), { id: "e-a", amount: 9 }])));
    await sync(A, cloud, 3100);
    await sync(B, cloud, 3200);

    for (const d of [A, B]) expect(ids(read(d, EXP))).toEqual(["e-a", "e-b", "e0"]);
    expect(ids(cloud.rows.get(EXP)!.value)).toEqual(["e-a", "e-b", "e0"]);
  });
});

describe("scenario: deletion on one side, addition on the other", () => {
  it("applies both: the deleted record stays deleted and the new one is kept", async () => {
    const cloud = new FakeCloud();
    const A = newDevice();
    const B = newDevice();
    on(A, () => at(1000, () => saveJSON(EXP, [{ id: "e0" }, { id: "e1" }])));
    await sync(A, cloud, 1100);
    await sync(B, cloud, 1200);

    on(A, () => at(2000, () => saveJSON(EXP, [{ id: "e1" }]))); // A מוחק את e0
    await sync(A, cloud, 2100);
    on(B, () => at(3000, () => saveJSON(EXP, [...(read(B, EXP) as object[]), { id: "e2" }]))); // B מוסיף (עדיין רואה את e0)
    await sync(B, cloud, 3100);
    await sync(A, cloud, 3200);

    for (const d of [A, B]) expect(ids(read(d, EXP))).toEqual(["e1", "e2"]);
  });

  it("an edit on one side and a delete on the other → the later action wins", () => {
    const base = { h: { x: "irrelevant" } };
    // נמחק בענן, נערך כאן מאוחר יותר → העריכה נשמרת
    expect(mergeRecordArrays([{ id: "x", v: 2 }], [], { base, preferLocal: true })).toEqual([{ id: "x", v: 2 }]);
    // נמחק בענן מאוחר יותר → המחיקה מנצחת
    expect(mergeRecordArrays([{ id: "x", v: 2 }], [], { base, preferLocal: false })).toEqual([]);
  });

  it("the same record edited on both sides → the later edit wins; untouched fields of other records survive", () => {
    const L = [{ id: "a", v: "local" }, { id: "b", v: 1 }];
    const R = [{ id: "a", v: "remote" }, { id: "b", v: 2 }];
    const base = { h: { a: "old-a", b: mergeHash({ id: "b", v: 1 }) } };
    // a: התנגשות → לפי preferLocal; b: רק הענן שינה → הענן
    expect(mergeRecordArrays(L, R, { base, preferLocal: true })).toEqual([{ id: "a", v: "local" }, { id: "b", v: 2 }]);
    expect(mergeRecordArrays(L, R, { base, preferLocal: false })).toEqual([{ id: "a", v: "remote" }, { id: "b", v: 2 }]);
  });
});

describe("scenario: defaults on a new device never overwrite cloud values", () => {
  it("auto-added zero balances (USD/EUR/ILS) never zero out real balances, even after a real local edit", async () => {
    const cloud = new FakeCloud();
    const A = newDevice();
    on(A, () => at(1000, () => saveJSON(BAL, [{ code: "USD", balance: 500, spent: 0 }, { code: "JPY", balance: 20000, spent: 0 }])));
    await sync(A, cloud, 1100);

    // מכשיר חדש פותח את הארנק לפני שהמשיכה הגיעה (זמנים מאוחרים יותר!).
    const B = newDevice();
    on(B, () => {
      at(5000, () => saveJSON(BAL, [])); // הידרציה: ברירת-מחדל ריקה
      at(5001, () => saveJSON(BAL, [{ code: "ILS", balance: 0, spent: 0 }, { code: "USD", balance: 0, spent: 0 }, { code: "EUR", balance: 0, spent: 0 }], { asDefault: true }));
      // ואז פעולה אמיתית: הוצאה ב-THB
      at(6000, () => saveJSON(BAL, [...(read(B, BAL) as object[]), { code: "THB", balance: -100, spent: 100 }]));
    });
    expect(readSyncMeta(B)[BAL]).toEqual({ t: 6000 }); // הדגל ירד — אבל הרשומות עצמן עדיין מסומנות כברירת-מחדל
    await sync(B, cloud, 6100);

    const byCode = (v: unknown) => Object.fromEntries((v as { code: string; balance: number }[]).map((b) => [b.code, b.balance]));
    for (const value of [read(B, BAL), cloud.rows.get(BAL)!.value]) {
      expect(byCode(value)).toEqual({ USD: 500, JPY: 20000, ILS: 0, EUR: 0, THB: -100 });
    }
    await sync(A, cloud, 6200);
    expect(byCode(read(A, BAL)).USD).toBe(500);
  });

  it("a default scalar (base currency) loses to the cloud value even when it is newer", async () => {
    const cloud = new FakeCloud();
    const A = newDevice();
    on(A, () => at(1000, () => saveJSON(CCY, "EUR")));
    on(A, () => at(1001, () => saveJSON(CCY, "USD"))); // עריכה אמיתית
    await sync(A, cloud, 1100);
    const B = newDevice();
    on(B, () => at(9000, () => saveJSON(CCY, "ILS"))); // ברירת-מחדל במסך
    await sync(B, cloud, 9100);
    expect(read(B, CCY)).toBe("USD");
    expect(cloud.rows.get(CCY)!.value).toBe("USD");
  });

  it("a default pushed first never overwrites a real value pushed later with an older clock", async () => {
    const cloud = new FakeCloud();
    const A = newDevice();
    const B = newDevice();
    on(B, () => at(9000, () => saveJSON(CCY, "ILS"))); // B: ברירת-מחדל, שעון מקדים
    await sync(B, cloud, 9100);
    expect(cloud.rows.get(CCY)).toMatchObject({ value: "ILS", isDefault: true });
    on(A, () => {
      at(1000, () => saveJSON(CCY, "ILS"));
      at(1001, () => saveJSON(CCY, "JPY")); // A: בחירה אמיתית, שעון מאחר
    });
    await sync(A, cloud, 1100);
    expect(cloud.rows.get(CCY)!.value).toBe("JPY");
    await sync(B, cloud, 9200);
    expect(read(B, CCY)).toBe("JPY");
  });

  it("a recreated default never fights a cloud deletion (no delete → recreate → reload loop)", () => {
    const local = new Map([[EXP, { value: [], updatedAt: 9000, deleted: false, isDefault: true }]]);
    const r = mergeEntries(local, [{ key: EXP, value: null, updatedAt: 5000, deleted: true }], { firstSync: false, now: 9500 });
    expect(r).toEqual({ toPushRemote: [], toApplyLocal: [] });
    // ברירת-מחדל ישנה מהמחיקה (נוצרה לפני שהמפתח נמחק במכשיר אחר) → המחיקה מוחלת
    const older = new Map([[EXP, { value: [{ id: "e1" }], updatedAt: 1000, deleted: false, isDefault: true }]]);
    expect(mergeEntries(older, [{ key: EXP, value: null, updatedAt: 5000, deleted: true }], { firstSync: false, now: 9500 }).toApplyLocal).toEqual([{ key: EXP, value: null, deleted: true, updatedAt: 5000 }]);
  });
});

describe("scenario: two devices create the same key for the first time", () => {
  it("keeps the values of both (first real write is not stamped as time 1 / loser)", async () => {
    const cloud = new FakeCloud();
    const A = newDevice();
    const B = newDevice();
    on(A, () => at(1000, () => saveJSON(STOPS, [{ id: "s-a", city: "קיוטו" }])));
    on(B, () => at(1000, () => saveJSON(STOPS, [{ id: "s-b", city: "אוסקה" }]))); // אותו זמן בדיוק
    expect(readSyncMeta(A)[STOPS]).toEqual({ t: 1000, def: true });
    await sync(A, cloud, 1100);
    await sync(B, cloud, 1200);
    await sync(A, cloud, 1300);
    for (const d of [A, B]) expect(ids(read(d, STOPS))).toEqual(["s-a", "s-b"]);
    expect(ids(cloud.rows.get(STOPS)!.value)).toEqual(["s-a", "s-b"]);
  });
});

describe("scenario: a local change rejected by the server is merged, not lost", () => {
  it("re-pulls and merges when another device wrote between our pull and push", async () => {
    const cloud = new FakeCloud();
    const A = newDevice();
    on(A, () => at(1000, () => saveJSON(EXP, [{ id: "e0" }])));
    await sync(A, cloud, 1100);
    on(A, () => at(2000, () => saveJSON(EXP, [{ id: "e0" }, { id: "e-a" }])));
    // מכשיר אחר כותב בדיוק בין המשיכה לדחיפה, בזמן מאוחר יותר → השרת ידחה את A.
    cloud.beforePushApplies = () => {
      cloud.rows.set(EXP, { key: EXP, value: [{ id: "e0" }, { id: "e-other" }], updatedAt: 999_999, deleted: false });
    };
    const status = await sync(A, cloud, 2100);
    expect(status.state).toBe("ok");
    expect(ids(read(A, EXP))).toEqual(["e-a", "e-other", "e0"]);
    expect(ids(cloud.rows.get(EXP)!.value)).toEqual(["e-a", "e-other", "e0"]);
    expect(Object.keys(readSyncBase(A)[EXP]!.h!).sort()).toEqual(["e-a", "e-other", "e0"]);
  });
});

describe("applying cloud changes while the user is mid-form", () => {
  it("defers (nothing pushed or applied), then applies once the form is closed", async () => {
    const cloud = new FakeCloud();
    const A = newDevice();
    cloud.rows.set(EXP, { key: EXP, value: [{ id: "remote" }], updatedAt: 500, deleted: false });
    on(A, () => at(1000, () => saveJSON(STOPS, [{ id: "s1" }])));
    let editing = true;
    const applied: string[][] = [];
    const env = { now: () => 2000, canApply: () => !editing, onApplied: (k: string[]) => applied.push(k) };
    on(A, () => undefined);
    expect(await syncNow(cloud, env)).toEqual({ state: "deferred" });
    expect(A.getItem(EXP)).toBeNull();
    expect(cloud.rows.has(STOPS)).toBe(false);
    editing = false;
    expect(await syncNow(cloud, env)).toMatchObject({ state: "ok", pulled: 1, pushed: 1 });
    expect(read(A, EXP)).toEqual([{ id: "remote" }]);
    expect(applied).toEqual([[EXP]]);
  });
});

describe("balances are matched by currency code", () => {
  it("first sync unions code-identified records instead of falling back to last-write-wins", () => {
    const local = new Map([[BAL, { value: [{ code: "THB", balance: 1 }], updatedAt: 0, deleted: false }]]);
    const r = mergeEntries(local, [{ key: BAL, value: [{ code: "USD", balance: 500 }], updatedAt: 100, deleted: false }], { firstSync: true, now: 1000 });
    expect(r.toApplyLocal[0]!.value).toEqual([{ code: "USD", balance: 500 }, { code: "THB", balance: 1 }]);
  });
});

describe("scenario: daily plan (object of per-day activity arrays)", () => {
  const ACTS = tripScopedKey("design-preview-trip-activities-v1", "trip-a");
  type Plan = Record<string, { id: string }[]>;
  const dayIds = (v: unknown) => Object.fromEntries(Object.entries(v as Plan).map(([d, a]) => [d, a.map((x) => x.id).sort()]));

  async function twoSyncedDevices(initial: Plan) {
    const cloud = new FakeCloud();
    const A = newDevice();
    const B = newDevice();
    on(A, () => at(1000, () => saveJSON(ACTS, initial)));
    await sync(A, cloud, 1100);
    await sync(B, cloud, 1200);
    return { cloud, A, B };
  }

  it("two devices add activities to the same day → both kept", async () => {
    const { cloud, A, B } = await twoSyncedDevices({ d1: [{ id: "a0" }] });
    on(B, () => at(2000, () => saveJSON(ACTS, { d1: [{ id: "a0" }, { id: "a-b" }] })));
    await sync(B, cloud, 2100);
    on(A, () => at(3000, () => saveJSON(ACTS, { d1: [{ id: "a0" }, { id: "a-a" }] }))); // A לא משך
    await sync(A, cloud, 3100);
    await sync(B, cloud, 3200);
    for (const d of [A, B]) expect(dayIds(read(d, ACTS))).toEqual({ d1: ["a-a", "a-b", "a0"] });
  });

  it("activities added on different days (including a new day) → all kept", async () => {
    const { cloud, A, B } = await twoSyncedDevices({ d1: [{ id: "a0" }] });
    on(B, () => at(2000, () => saveJSON(ACTS, { d1: [{ id: "a0" }], d2: [{ id: "b2" }] })));
    await sync(B, cloud, 2100);
    on(A, () => at(3000, () => saveJSON(ACTS, { d1: [{ id: "a0" }, { id: "a1" }] })));
    await sync(A, cloud, 3100);
    await sync(B, cloud, 3200);
    for (const d of [A, B]) expect(dayIds(read(d, ACTS))).toEqual({ d1: ["a0", "a1"], d2: ["b2"] });
  });

  it("deleting an activity on one side while the other adds → delete applied, addition kept", async () => {
    const { cloud, A, B } = await twoSyncedDevices({ d1: [{ id: "a0" }, { id: "a1" }] });
    on(A, () => at(2000, () => saveJSON(ACTS, { d1: [{ id: "a1" }] })));
    await sync(A, cloud, 2100);
    on(B, () => at(3000, () => saveJSON(ACTS, { d1: [{ id: "a0" }, { id: "a1" }, { id: "a2" }] })));
    await sync(B, cloud, 3100);
    await sync(A, cloud, 3200);
    for (const d of [A, B]) expect(dayIds(read(d, ACTS))).toEqual({ d1: ["a1", "a2"] });
  });

  it("moving an activity to another day on one side survives an unrelated addition on the other", async () => {
    const { cloud, A, B } = await twoSyncedDevices({ d1: [{ id: "a0" }, { id: "a1" }] });
    on(A, () => at(2000, () => saveJSON(ACTS, { d1: [{ id: "a1" }], d2: [{ id: "a0" }] })));
    await sync(A, cloud, 2100);
    on(B, () => at(3000, () => saveJSON(ACTS, { d1: [{ id: "a0" }, { id: "a1" }, { id: "b9" }] })));
    await sync(B, cloud, 3100);
    await sync(A, cloud, 3200);
    for (const d of [A, B]) expect(dayIds(read(d, ACTS))).toEqual({ d1: ["a1", "b9"], d2: ["a0"] });
  });
});
