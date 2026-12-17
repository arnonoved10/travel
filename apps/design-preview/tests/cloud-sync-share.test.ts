import { describe, expect, it } from "vitest";
import {
  buildSharedTripSnapshot,
  createOrRefreshShareLink,
  generateShareToken,
  isValidShareToken,
  loadShareLink,
  parseSharedTripSnapshot,
  revokeShareLink,
  revokeTripShareLinks,
  sharedTripUrl,
  SHARE_TOKEN_BYTES,
  type ShareClient,
  type ShareLink,
  type SharedTripSnapshot,
} from "../app/cloud-sync/share";
import type { DemoTrip, TripSnapshot } from "../app/trips-data";

// נתונים בדיוניים בלבד. מחרוזות "SECRET-*" הן סמנים שאסור שיופיעו בקישור.
const TRIP: DemoTrip = { id: "trip-x", name: "טיול לדוגמה", countryCode: "JP", status: "upcoming", startDate: "2027-03-01", endDate: "2027-03-08", nights: 7, travelers: 2, adults: 2, children: 0 };

const SNAPSHOT: TripSnapshot = {
  stops: [
    { id: "s2", city: "אוסקה", countryCode: "JP", startDate: "2027-03-05", endDate: "2027-03-08", transportToNext: "", hotel: "מלון בדיוני", note: "SECRET-NOTE-stop", lat: 34.69, lon: 135.5 },
    { id: "s1", city: "טוקיו", countryCode: "JP", startDate: "2027-03-01", endDate: "2027-03-05", transportToNext: "רכבת", attractions: ["מקדש"], restaurants: [] },
  ],
  activities: {
    "2027-03-02": [
      { id: "a2", time: "09:00", durationLabel: "שעה", title: "שני בסדר", category: "אתר", location: "פארק", notes: "SECRET-NOTE-activity", order: 1, lat: 1, lon: 2 },
      { id: "a1", time: "18:00", durationLabel: "", title: "ראשון בסדר", category: "אוכל", location: "", notes: "", order: 0 },
    ],
    "not-a-date": [{ id: "z", time: "", durationLabel: "", title: "x", category: "עוד", location: "", notes: "" }],
  },
  bookings: [
    { id: "b1", category: "flight", title: "טיסה לטוקיו", confirmationNumber: "SECRET-PNR", status: "confirmed", checkIn: "2027-03-01", flightNumber: "XX123", departTime: "10:30", phone: "SECRET-PHONE", address: "SECRET-ADDRESS", totalPrice: "SECRET-PRICE", guests: 2 },
    { id: "b2", category: "hotel", title: "מלון בדיוני", confirmationNumber: "SECRET-HOTEL-CONF", status: "pending", checkIn: "2027-03-05", checkOut: "2027-03-08", hotelPriceAmount: 999, hotelPriceCurrency: "JPY", hotelPriceMethod: "credit" },
    { id: "b3", category: "car", title: "SECRET-CANCELLED", confirmationNumber: "c", status: "cancelled", checkIn: "2027-03-03" },
  ],
  expenses: [{ id: "e1", title: "SECRET-EXPENSE", category: "אוכל", currency: "JPY", amount: 5000, date: "2027-03-02", paymentMethod: "credit", cardId: "SECRET-CARD-ID", notes: "SECRET-EXPENSE-NOTE" }],
  baseCurrency: "ILS",
  budget: { amount: 12345, currency: "ILS" } as TripSnapshot["budget"],
};

describe("share token", () => {
  it("is 32 random bytes as base64url (43 chars, URL-safe)", () => {
    const token = generateShareToken();
    expect(token).toHaveLength(43);
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(isValidShareToken(token)).toBe(true);
  });
  it("uses the injected CSPRNG with the full byte count", () => {
    let requested = 0;
    const token = generateShareToken((bytes) => {
      requested = bytes.length;
      return bytes.fill(255);
    });
    expect(requested).toBe(SHARE_TOKEN_BYTES);
    expect(token).toBe("_".repeat(42) + "8");
    expect(generateShareToken((b) => b.fill(0))).toBe("A".repeat(43));
  });
  it("does not repeat", () => {
    const tokens = new Set(Array.from({ length: 500 }, () => generateShareToken()));
    expect(tokens.size).toBe(500);
  });
  it("validation rejects short, long or unsafe tokens", () => {
    expect(isValidShareToken("a".repeat(31))).toBe(false);
    expect(isValidShareToken("a".repeat(129))).toBe(false);
    expect(isValidShareToken(`${"a".repeat(40)}/../x`)).toBe(false);
    expect(isValidShareToken(`${"a".repeat(40)}'--`)).toBe(false);
  });
  it("builds the public URL", () => {
    expect(sharedTripUrl("https://example.test/", "T".repeat(43))).toBe(`https://example.test/shared/${"T".repeat(43)}`);
  });
});

describe("snapshot redaction", () => {
  const shared = buildSharedTripSnapshot(TRIP, SNAPSHOT, new Date("2027-02-01T08:00:00Z"));
  const json = JSON.stringify(shared);

  it("contains no private data (money, confirmation numbers, contact details, notes, coordinates)", () => {
    expect(json).not.toMatch(/SECRET/);
    for (const field of ["confirmationNumber", "phone", "address", "totalPrice", "hotelPrice", "guests", "notes", "note", "lat", "lon", "expenses", "budget", "baseCurrency", "cardId", "last4", "id"]) {
      expect(json).not.toContain(`"${field}"`);
    }
    expect(json).not.toContain("12345");
  });
  it("keeps the plan: trip, sorted stops, ordered daily plan, bookings summary", () => {
    expect(shared.trip).toEqual({ name: "טיול לדוגמה", countryCode: "JP", startDate: "2027-03-01", endDate: "2027-03-08", nights: 7, travelers: 2 });
    expect(shared.stops.map((s) => s.city)).toEqual(["טוקיו", "אוסקה"]);
    expect(shared.stops[1]!.hotel).toBe("מלון בדיוני");
    expect(shared.stops[0]).toEqual({ city: "טוקיו", countryCode: "JP", startDate: "2027-03-01", endDate: "2027-03-05", transportToNext: "רכבת", attractions: ["מקדש"] });
    expect(Object.keys(shared.activities)).toEqual(["2027-03-02"]);
    expect(shared.activities["2027-03-02"]!.map((a) => a.title)).toEqual(["ראשון בסדר", "שני בסדר"]);
    expect(shared.bookings).toEqual([
      { category: "flight", title: "טיסה לטוקיו", status: "confirmed", checkIn: "2027-03-01", flightNumber: "XX123", departTime: "10:30" },
      { category: "hotel", title: "מלון בדיוני", status: "pending", checkIn: "2027-03-05", checkOut: "2027-03-08" },
    ]);
    expect(shared.sharedAt).toBe("2027-02-01T08:00:00.000Z");
    expect(shared.v).toBe(1);
  });
  it("parse round-trips a valid snapshot", () => {
    expect(parseSharedTripSnapshot(JSON.parse(json))).toEqual({ ...shared, stops: shared.stops, bookings: shared.bookings });
  });
  it("parse re-filters a tampered snapshot from the server and rejects garbage", () => {
    const tampered = JSON.parse(json) as SharedTripSnapshot & Record<string, unknown>;
    (tampered.bookings[0] as unknown as Record<string, unknown>).confirmationNumber = "SECRET-INJECTED";
    (tampered as Record<string, unknown>).expenses = [{ title: "SECRET" }];
    (tampered.stops[0] as unknown as Record<string, unknown>).note = "SECRET";
    expect(JSON.stringify(parseSharedTripSnapshot(tampered))).not.toMatch(/SECRET/);
    expect(parseSharedTripSnapshot(null)).toBeNull();
    expect(parseSharedTripSnapshot("x")).toBeNull();
    expect(parseSharedTripSnapshot({ trip: {} })).toBeNull();
    expect(parseSharedTripSnapshot({ trip: { name: "x" }, stops: "nope", bookings: [{ category: "spaceship", title: "x", status: "confirmed" }] })).toMatchObject({ stops: [], bookings: [] });
  });
});

class FakeShareClient implements ShareClient {
  userId: string | null = "user-1";
  links = new Map<string, { tripId: string; snapshot: SharedTripSnapshot; revoked: boolean; createdAt: string }>();
  fail = false;
  updates = 0;
  async getUserId() {
    return this.userId;
  }
  async findActiveLink(tripId: string): Promise<ShareLink | null> {
    if (this.fail) throw new Error("offline");
    for (const [token, l] of this.links) if (l.tripId === tripId && !l.revoked) return { token, createdAt: l.createdAt };
    return null;
  }
  async insertLink(row: { token: string; tripId: string; snapshot: SharedTripSnapshot }) {
    this.links.set(row.token, { tripId: row.tripId, snapshot: row.snapshot, revoked: false, createdAt: row.snapshot.sharedAt });
  }
  async updateSnapshot(token: string, snapshot: SharedTripSnapshot) {
    this.updates++;
    this.links.get(token)!.snapshot = snapshot;
  }
  async revokeLink(token: string) {
    if (this.fail) throw new Error("offline");
    this.links.delete(token); // כמו השרת: מחיקה מלאה של תמונת-המצב
  }
  async revokeLinksForTrip(tripId: string) {
    if (this.fail) throw new Error("offline");
    for (const [token, l] of this.links) if (l.tripId === tripId) this.links.delete(token);
  }
}

describe("share link operations", () => {
  const snap = buildSharedTripSnapshot(TRIP, SNAPSHOT);
  it("creates a link once, then refreshes the same link's content", async () => {
    const c = new FakeShareClient();
    const first = await createOrRefreshShareLink(c, TRIP.id, snap);
    expect(first.ok && first.link && isValidShareToken(first.link.token)).toBe(true);
    const second = await createOrRefreshShareLink(c, TRIP.id, { ...snap, sharedAt: "later" });
    expect(second.ok && second.link?.token).toBe(first.ok && first.link?.token);
    expect(c.links.size).toBe(1);
    expect(c.updates).toBe(1);
  });
  it("revoking makes the next create issue a new token", async () => {
    const c = new FakeShareClient();
    const first = await createOrRefreshShareLink(c, TRIP.id, snap);
    const token = first.ok ? first.link!.token : "";
    expect(await revokeShareLink(c, token)).toEqual({ ok: true, link: null });
    expect((await loadShareLink(c, TRIP.id))).toEqual({ ok: true, link: null });
    const again = await createOrRefreshShareLink(c, TRIP.id, snap);
    expect(again.ok && again.link?.token).not.toBe(token);
  });
  it("revoking deletes the snapshot, not just marks it", async () => {
    const c = new FakeShareClient();
    const first = await createOrRefreshShareLink(c, TRIP.id, snap);
    await revokeShareLink(c, first.ok ? first.link!.token : "");
    expect(c.links.size).toBe(0);
  });
  it("deleting a trip removes all of its share links (and only its own)", async () => {
    const c = new FakeShareClient();
    await createOrRefreshShareLink(c, TRIP.id, snap);
    await createOrRefreshShareLink(c, "other-trip", snap);
    expect(await revokeTripShareLinks(c, TRIP.id)).toEqual({ ok: true, link: null });
    expect([...c.links.values()].map((l) => l.tripId)).toEqual(["other-trip"]);
    c.userId = null;
    expect((await revokeTripShareLinks(c, "other-trip")).ok).toBe(false); // לא מחובר → נשאר בתור
    expect(c.links.size).toBe(1);
  });
  it("requires sign-in and reports failures in Hebrew without throwing", async () => {
    const c = new FakeShareClient();
    c.userId = null;
    const r = await createOrRefreshShareLink(c, TRIP.id, snap);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.message).toContain("להתחבר");
    const c2 = new FakeShareClient();
    c2.fail = true;
    const r2 = await loadShareLink(c2, TRIP.id);
    expect(!r2.ok && r2.message).toContain("נכשלה");
    expect((await revokeShareLink(c2, "t")).ok).toBe(false);
  });
});
