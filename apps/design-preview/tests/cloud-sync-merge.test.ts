import { describe, expect, it } from "vitest";
import { mergeEntries, stableStringify, unionValues, type LocalEntry, type RemoteRow } from "../app/cloud-sync/merge";
import { DEVICE_ONLY_KEYS, LEGACY_UNSCOPED_DEVICE_ONLY_KEYS, SYNC_META_KEY, SYNC_STATE_KEY, isSyncableKey } from "../app/cloud-sync/keys";
import { TRIP_SCOPED_BASE_KEYS } from "../app/trips-data";
import { SK, tripScopedKey } from "../app/wallet-data";

const NOW = 1_800_000_000_000;
const K = (name: string) => `design-preview-${name}`;

function local(entries: Record<string, Partial<LocalEntry>>): Map<string, LocalEntry> {
  return new Map(Object.entries(entries).map(([k, e]) => [k, { value: e.value ?? null, updatedAt: e.updatedAt ?? 0, deleted: e.deleted ?? false }]));
}
function row(key: string, value: unknown, updatedAt: number, deleted = false): RemoteRow {
  return { key, value: deleted ? null : value, updatedAt, deleted };
}
const run = (l: Map<string, LocalEntry>, r: RemoteRow[], firstSync = false) => mergeEntries(l, r, { firstSync, now: NOW });

describe("keys: synced vs device-only", () => {
  it("syncs app keys and their trip-scoped variants", () => {
    expect(isSyncableKey(K("custom-trips-v1"))).toBe(true);
    expect(isSyncableKey(tripScopedKey(SK.expenses, "trip-1"))).toBe(true);
    expect(isSyncableKey(SK.profile)).toBe(true);
    expect(isSyncableKey(SK.baseCcy)).toBe(true); // גלובלי במסך ההגדרות
  });
  it("never syncs foreign keys, sync bookkeeping or device-only keys", () => {
    expect(isSyncableKey("sb-abc-auth-token")).toBe(false);
    expect(isSyncableKey(SYNC_META_KEY)).toBe(false);
    expect(isSyncableKey(SYNC_STATE_KEY)).toBe(false);
    for (const { key } of DEVICE_ONLY_KEYS) {
      expect(isSyncableKey(key)).toBe(false);
      expect(isSyncableKey(`${key}::trip-x`)).toBe(false);
    }
    expect(isSyncableKey(tripScopedKey(SK.geoCountry, "t1"))).toBe(false);
    expect(isSyncableKey(tripScopedKey(SK.receipts, "t1"))).toBe(false);
  });
  it("legacy unscoped trip keys are device-only but their scoped copies sync", () => {
    for (const key of LEGACY_UNSCOPED_DEVICE_ONLY_KEYS) expect(isSyncableKey(key)).toBe(false);
    expect(isSyncableKey(tripScopedKey(SK.expenses, "t1"))).toBe(true);
    expect(isSyncableKey(SK.expenses)).toBe(false);
  });
  it("legacy list matches TRIP_SCOPED_BASE_KEYS minus the global base currency", () => {
    expect([...LEGACY_UNSCOPED_DEVICE_ONLY_KEYS].sort()).toEqual(TRIP_SCOPED_BASE_KEYS.filter((k) => k !== SK.baseCcy).sort());
  });
  it("every device-only key has a reason", () => {
    for (const k of DEVICE_ONLY_KEYS) expect(k.reason.length).toBeGreaterThan(5);
  });
});

describe("stableStringify / unionValues", () => {
  it("is insensitive to object key order (jsonb reorders keys)", () => {
    expect(stableStringify({ b: 1, a: [{ y: 2, x: 1 }] })).toBe(stableStringify({ a: [{ x: 1, y: 2 }], b: 1 }));
    expect(stableStringify({ a: 1, u: undefined })).toBe(stableStringify({ a: 1 }));
  });
  it("unions id-records (remote first, then local-only), primitives, and object fields", () => {
    expect(unionValues([{ id: "a", v: 1 }, { id: "l" }], [{ id: "a", v: 2 }, { id: "r" }])).toEqual([{ id: "a", v: 2 }, { id: "r" }, { id: "l" }]);
    expect(unionValues(["x", "y"], ["y", "z"])).toEqual(["y", "z", "x"]);
    expect(unionValues({ a: 1, only: "l", nested: [{ id: "1" }] }, { a: 2, nested: [{ id: "2" }] })).toEqual({ a: 2, only: "l", nested: [{ id: "2" }, { id: "1" }] });
  });
  it("returns undefined when values can't be merged", () => {
    expect(unionValues("ILS", "USD")).toBeUndefined();
    expect(unionValues([1], { a: 1 })).toBeUndefined();
    expect(unionValues([{ id: "a" }], [{ noId: true }])).toBeUndefined();
  });
});

describe("mergeEntries — regular sync (last-write-wins)", () => {
  it("new local key → pushed with its timestamp", () => {
    const r = run(local({ [K("a")]: { value: [1], updatedAt: 500 } }), []);
    expect(r.toPushRemote).toEqual([{ key: K("a"), value: [1], updatedAt: 500, deleted: false }]);
    expect(r.toApplyLocal).toEqual([]);
  });
  it("unstamped local key (pre-existing data) is pushed as 'now', never as 1970", () => {
    const r = run(local({ [K("a")]: { value: 1, updatedAt: 0 } }), []);
    expect(r.toPushRemote[0]!.updatedAt).toBe(NOW);
  });
  it("new remote key → applied locally", () => {
    const r = run(local({}), [row(K("b"), { x: 1 }, 700)]);
    expect(r.toApplyLocal).toEqual([{ key: K("b"), value: { x: 1 }, deleted: false, updatedAt: 700 }]);
    expect(r.toPushRemote).toEqual([]);
  });
  it("remote tombstone for a key we never had → nothing", () => {
    expect(run(local({}), [row(K("b"), null, 700, true)])).toEqual({ toPushRemote: [], toApplyLocal: [] });
  });
  it("both changed → local newer wins (push)", () => {
    const r = run(local({ [K("a")]: { value: "L", updatedAt: 900 } }), [row(K("a"), "R", 800)]);
    expect(r.toPushRemote).toEqual([{ key: K("a"), value: "L", updatedAt: 900, deleted: false }]);
    expect(r.toApplyLocal).toEqual([]);
  });
  it("both changed → remote newer wins (apply)", () => {
    const r = run(local({ [K("a")]: { value: "L", updatedAt: 800 } }), [row(K("a"), "R", 900)]);
    expect(r.toApplyLocal).toEqual([{ key: K("a"), value: "R", deleted: false, updatedAt: 900 }]);
    expect(r.toPushRemote).toEqual([]);
  });
  it("same content (even with different key order / timestamps) → nothing", () => {
    expect(run(local({ [K("a")]: { value: { a: 1, b: 2 }, updatedAt: 100 } }), [row(K("a"), { b: 2, a: 1 }, 900)])).toEqual({ toPushRemote: [], toApplyLocal: [] });
    expect(run(local({ [K("a")]: { deleted: true, updatedAt: 100 } }), [row(K("a"), null, 900, true)])).toEqual({ toPushRemote: [], toApplyLocal: [] });
  });
  it("local deletion newer than remote value → tombstone pushed", () => {
    const r = run(local({ [K("a")]: { deleted: true, updatedAt: 900 } }), [row(K("a"), "R", 800)]);
    expect(r.toPushRemote).toEqual([{ key: K("a"), value: null, updatedAt: 900, deleted: true }]);
  });
  it("local deletion older than remote value → remote value restored locally", () => {
    const r = run(local({ [K("a")]: { deleted: true, updatedAt: 700 } }), [row(K("a"), "R", 800)]);
    expect(r.toApplyLocal).toEqual([{ key: K("a"), value: "R", deleted: false, updatedAt: 800 }]);
  });
  it("remote deletion newer than local value → deleted locally", () => {
    const r = run(local({ [K("a")]: { value: "L", updatedAt: 700 } }), [row(K("a"), null, 800, true)]);
    expect(r.toApplyLocal).toEqual([{ key: K("a"), value: null, deleted: true, updatedAt: 800 }]);
  });
  it("remote deletion older than local value → local value pushed", () => {
    const r = run(local({ [K("a")]: { value: "L", updatedAt: 900 } }), [row(K("a"), null, 800, true)]);
    expect(r.toPushRemote).toEqual([{ key: K("a"), value: "L", updatedAt: 900, deleted: false }]);
  });
  it("local-only tombstone is pushed so other devices learn about it", () => {
    const r = run(local({ [K("a")]: { deleted: true, updatedAt: 900 } }), []);
    expect(r.toPushRemote).toEqual([{ key: K("a"), value: null, updatedAt: 900, deleted: true }]);
  });
  it("clock-equal tie with different content → remote wins (value and tombstone)", () => {
    expect(run(local({ [K("a")]: { value: "L", updatedAt: 800 } }), [row(K("a"), "R", 800)]).toApplyLocal).toEqual([{ key: K("a"), value: "R", deleted: false, updatedAt: 800 }]);
    expect(run(local({ [K("a")]: { value: "L", updatedAt: 800 } }), [row(K("a"), null, 800, true)]).toApplyLocal[0]!.deleted).toBe(true);
    expect(run(local({ [K("a")]: { deleted: true, updatedAt: 800 } }), [row(K("a"), "R", 800)]).toApplyLocal[0]!.value).toBe("R");
  });
  it("excluded keys never sync in either direction", () => {
    const geo = tripScopedKey(SK.geoCountry, "t1");
    const r = run(
      local({ [SYNC_META_KEY]: { value: {}, updatedAt: 999 }, [geo]: { value: "JP", updatedAt: 999 }, "sb-token": { value: "x", updatedAt: 999 }, [SK.expenses]: { value: [], updatedAt: 999 } }),
      [row(SYNC_STATE_KEY, { userId: "evil" }, 5000), row(geo, "US", 5000), row("other-app-key", 1, 5000)],
    );
    expect(r).toEqual({ toPushRemote: [], toApplyLocal: [] });
  });
  it("handles many keys independently", () => {
    const r = run(local({ [K("a")]: { value: 1, updatedAt: 10 }, [K("b")]: { value: 2, updatedAt: 30 } }), [row(K("a"), 9, 20), row(K("b"), 8, 20), row(K("c"), 7, 20)]);
    expect(r.toPushRemote.map((x) => x.key)).toEqual([K("b")]);
    expect(r.toApplyLocal.map((x) => x.key)).toEqual([K("a"), K("c")]);
  });
});

describe("mergeEntries — first sync on a device (merge, never wipe)", () => {
  const expensesKey = tripScopedKey(SK.expenses, "t1");
  it("unions record lists from both sides so no expense is lost", () => {
    const r = run(local({ [expensesKey]: { value: [{ id: "e-local", amount: 10 }], updatedAt: 0 } }), [row(expensesKey, [{ id: "e-remote", amount: 20 }], 500)], true);
    const merged = [{ id: "e-remote", amount: 20 }, { id: "e-local", amount: 10 }];
    expect(r.toApplyLocal).toEqual([{ key: expensesKey, value: merged, deleted: false, updatedAt: NOW }]);
    expect(r.toPushRemote).toEqual([{ key: expensesKey, value: merged, updatedAt: NOW, deleted: false }]);
  });
  it("pushes merged time strictly after the remote time even if the remote clock is ahead", () => {
    const r = run(local({ [K("x")]: { value: ["a"], updatedAt: 0 } }), [row(K("x"), ["b"], NOW + 5000)], true);
    expect(r.toPushRemote[0]!.updatedAt).toBe(NOW + 5001);
  });
  it("only applies locally when the union equals the remote value", () => {
    const r = run(local({ [K("x")]: { value: ["a"], updatedAt: 0 } }), [row(K("x"), ["a", "b"], 500)], true);
    expect(r.toPushRemote).toEqual([]);
    expect(r.toApplyLocal).toEqual([{ key: K("x"), value: ["a", "b"], deleted: false, updatedAt: 500 }]);
  });
  it("only pushes when the union equals the local value", () => {
    const r = run(local({ [K("x")]: { value: ["a", "b"], updatedAt: 0 } }), [row(K("x"), ["a"], 500)], true);
    expect(r.toApplyLocal).toEqual([]);
    expect(r.toPushRemote.map((x) => x.value)).toEqual([["a", "b"]]);
  });
  it("merges object fields (remote wins on conflicting scalar fields)", () => {
    const r = run(local({ [SK.profile]: { value: { name: "דנה", phone: "050-0000000" }, updatedAt: 0 } }), [row(SK.profile, { name: "דנה כהן" }, 500)], true);
    expect(r.toApplyLocal[0]!.value).toEqual({ name: "דנה כהן", phone: "050-0000000" });
  });
  it("scalars fall back to last-write-wins (unstamped local loses, stamped newer local wins)", () => {
    expect(run(local({ [K("ccy")]: { value: "ILS", updatedAt: 0 } }), [row(K("ccy"), "USD", 500)], true).toApplyLocal[0]!.value).toBe("USD");
    expect(run(local({ [K("ccy")]: { value: "ILS", updatedAt: 900 } }), [row(K("ccy"), "USD", 500)], true).toPushRemote[0]!.value).toBe("ILS");
  });
  it("ignores tombstones in both directions — data on either side survives", () => {
    const remoteDeleted = run(local({ [K("a")]: { value: [1], updatedAt: 0 } }), [row(K("a"), null, 900, true)], true);
    expect(remoteDeleted.toApplyLocal).toEqual([]);
    expect(remoteDeleted.toPushRemote).toEqual([{ key: K("a"), value: [1], updatedAt: NOW, deleted: false }]);
    // הענן מחק "בעתיד" (שעון מקדים) — הדחיפה עדיין חייבת לגבור על ה-tombstone בשרת.
    const future = run(local({ [K("a")]: { value: [1], updatedAt: 0 } }), [row(K("a"), null, NOW + 50, true)], true);
    expect(future.toPushRemote[0]!.updatedAt).toBe(NOW + 51);

    const localDeleted = run(local({ [K("b")]: { deleted: true, updatedAt: 999 } }), [row(K("b"), [2], 100)], true);
    expect(localDeleted.toPushRemote).toEqual([]);
    expect(localDeleted.toApplyLocal).toEqual([{ key: K("b"), value: [2], deleted: false, updatedAt: 100 }]);

    expect(run(local({ [K("c")]: { deleted: true, updatedAt: 5 } }), [], true)).toEqual({ toPushRemote: [], toApplyLocal: [] });
  });
  it("brings every local-only and remote-only key across", () => {
    const r = run(local({ [K("l")]: { value: 1, updatedAt: 0 } }), [row(K("r"), 2, 500)], true);
    expect(r.toPushRemote.map((x) => x.key)).toEqual([K("l")]);
    expect(r.toApplyLocal.map((x) => x.key)).toEqual([K("r")]);
  });
  it("identical values → nothing", () => {
    expect(run(local({ [K("a")]: { value: [{ id: "1" }], updatedAt: 0 } }), [row(K("a"), [{ id: "1" }], 500)], true)).toEqual({ toPushRemote: [], toApplyLocal: [] });
  });
});
