import { describe, expect, it } from "vitest";
import {
  BOOKING_STATUS_BADGE,
  VEHICLE_LABEL,
  combineDateTime,
  dayCountdownLabel,
  fmtDate,
  isPastMoment,
  nextTransportLeg,
  realCountdown,
  transportLegs,
} from "../app/booking-schedule";
import type { Booking } from "../app/bookings-data";
import { COLOR } from "../app/design-system";
import { IS_JERUSALEM } from "./tz";

/** שעון-קיר מקומי (בפרש-זמן המקומי של התהליך), כמו new Date("YYYY-MM-DDTHH:MM:00"). */
const local = (s: string) => new Date(s);

const baseBooking: Booking = {
  id: "b-test-1",
  category: "transport",
  title: "הסעה בדיונית לשדה",
  confirmationNumber: "TEST-0001",
  status: "confirmed",
  checkIn: "2026-12-20",
};

describe("combineDateTime", () => {
  it("joins date + HH:MM into a local ISO string", () => {
    expect(combineDateTime("2026-12-20", "07:30")).toBe("2026-12-20T07:30:00");
  });
  it("returns null when no time was entered", () => {
    expect(combineDateTime("2026-12-20")).toBeNull();
    expect(combineDateTime("2026-12-20", "")).toBeNull();
  });
});

describe("dayCountdownLabel", () => {
  it("today / tomorrow / in N days", () => {
    expect(dayCountdownLabel("2026-12-17", "2026-12-17")).toBe("היום");
    expect(dayCountdownLabel("2026-12-18", "2026-12-17")).toBe("מחר");
    expect(dayCountdownLabel("2026-12-24", "2026-12-17")).toBe("בעוד 7 ימים");
  });
  it("past dates collapse to 'היום' (never negative)", () => {
    expect(dayCountdownLabel("2026-12-10", "2026-12-17")).toBe("היום");
  });
  it("counts whole days across DST boundaries in both TZs", () => {
    // ארה"ב: 2026-03-08, ישראל: 2026-03-27
    expect(dayCountdownLabel("2026-03-09", "2026-03-07")).toBe("בעוד יומיים");
    expect(dayCountdownLabel("2026-03-28", "2026-03-26")).toBe("בעוד יומיים");
    expect(dayCountdownLabel("2026-11-02", "2026-10-31")).toBe("בעוד יומיים");
  });
  it("crosses a year boundary", () => {
    expect(dayCountdownLabel("2027-01-01", "2026-12-31")).toBe("מחר");
  });
});

describe("realCountdown", () => {
  const now = local("2026-12-17T10:00:00");

  it("falls back to the day label when there is no exact time", () => {
    expect(realCountdown(null, "מחר", now)).toEqual({ text: "מחר", color: COLOR.success });
  });
  it("'החל' once the moment has arrived or passed", () => {
    expect(realCountdown("2026-12-17T10:00:00", "x", now)).toEqual({ text: "החל", color: COLOR.textSecondary });
    expect(realCountdown("2026-12-17T09:00:00", "x", now).text).toBe("החל");
  });
  it("color thresholds: <15 danger, <60 warning, else success", () => {
    expect(realCountdown("2026-12-17T10:14:00", "x", now)).toEqual({ text: "בעוד 14 דקות", color: COLOR.danger });
    expect(realCountdown("2026-12-17T10:15:00", "x", now)).toEqual({ text: "בעוד 15 דקות", color: COLOR.warning });
    expect(realCountdown("2026-12-17T10:59:00", "x", now).color).toBe(COLOR.warning);
    expect(realCountdown("2026-12-17T11:00:00", "x", now)).toEqual({ text: "בעוד שעה", color: COLOR.success });
  });
  it("hours + minutes, and whole days from 48h", () => {
    expect(realCountdown("2026-12-17T12:30:00", "x", now).text).toBe("בעוד שעתיים ו-30 דקות");
    expect(realCountdown("2026-12-19T09:59:00", "x", now).text).toBe("בעוד 47 שעות ו-59 דקות");
    expect(realCountdown("2026-12-19T10:00:00", "x", now).text).toBe("בעוד יומיים");
    expect(realCountdown("2026-12-22T09:00:00", "x", now).text).toBe("בעוד 4 ימים");
  });
  it("uses real elapsed time across the local DST jump", () => {
    if (IS_JERUSALEM) {
      // ישראל 2026-03-27: 02:00 -> 03:00
      const n = local("2026-03-27T01:00:00");
      expect(realCountdown("2026-03-27T04:00:00", "x", n).text).toBe("בעוד שעתיים");
    } else {
      // ניו-יורק 2026-03-08: 02:00 -> 03:00
      const n = local("2026-03-08T01:00:00");
      expect(realCountdown("2026-03-08T04:00:00", "x", n).text).toBe("בעוד שעתיים");
    }
  });
});

describe("isPastMoment", () => {
  it("exact time: compares to now", () => {
    const now = local("2026-12-17T10:00:00");
    expect(isPastMoment("2026-12-17", "09:59", now, "2026-12-17")).toBe(true);
    expect(isPastMoment("2026-12-17", "10:01", now, "2026-12-17")).toBe(false);
  });
  it("date only: today is not yet past, yesterday is", () => {
    const now = local("2026-12-17T23:59:00");
    expect(isPastMoment("2026-12-17", undefined, now, "2026-12-17")).toBe(false);
    expect(isPastMoment("2026-12-16", undefined, now, "2026-12-17")).toBe(true);
    expect(isPastMoment("2026-12-18", undefined, now, "2026-12-17")).toBe(false);
  });
  it("just after local midnight the previous evening's pickup is past", () => {
    const now = local("2026-12-18T00:05:00");
    expect(isPastMoment("2026-12-17", "23:30", now, "2026-12-18")).toBe(true);
    expect(isPastMoment("2026-12-18", "00:10", now, "2026-12-18")).toBe(false);
  });
});

describe("transportLegs / nextTransportLeg", () => {
  it("one-way booking has a single outbound leg", () => {
    expect(transportLegs({ ...baseBooking, pickupTime: "06:00" })).toEqual([{ leg: "outbound", date: "2026-12-20", time: "06:00" }]);
  });
  it("round-trip adds a return leg only when checkOut exists", () => {
    const rt = { ...baseBooking, isRoundTrip: true, checkOut: "2026-12-27", pickupTime: "06:00", returnPickupTime: "18:15" };
    expect(transportLegs(rt)).toEqual([
      { leg: "outbound", date: "2026-12-20", time: "06:00" },
      { leg: "return", date: "2026-12-27", time: "18:15" },
    ]);
    expect(transportLegs({ ...baseBooking, isRoundTrip: true })).toHaveLength(1);
    expect(transportLegs({ ...baseBooking, checkOut: "2026-12-27" })).toHaveLength(1);
  });
  it("next leg: outbound -> return -> null", () => {
    const rt = { ...baseBooking, isRoundTrip: true, checkOut: "2026-12-27", pickupTime: "06:00", returnPickupTime: "18:15" };
    expect(nextTransportLeg(rt, local("2026-12-19T12:00:00"), "2026-12-19")?.leg).toBe("outbound");
    expect(nextTransportLeg(rt, local("2026-12-20T06:01:00"), "2026-12-20")?.leg).toBe("return");
    expect(nextTransportLeg(rt, local("2026-12-27T18:16:00"), "2026-12-27")).toBeNull();
  });
  it("leg without time stays 'next' for the whole day", () => {
    const b = { ...baseBooking };
    expect(nextTransportLeg(b, local("2026-12-20T23:00:00"), "2026-12-20")?.leg).toBe("outbound");
    expect(nextTransportLeg(b, local("2026-12-21T00:01:00"), "2026-12-21")).toBeNull();
  });
});

describe("fmtDate", () => {
  it("formats YYYY-MM-DD as the same calendar day in every TZ", () => {
    const out = fmtDate("2026-03-08");
    expect(out).toMatch(/08.03.2026/);
    expect(fmtDate("2026-12-31")).toMatch(/31.12.2026/);
    expect(fmtDate("2026-01-01")).toMatch(/01.01.2026/);
  });
});

describe("label maps", () => {
  it("cover every enum value", () => {
    expect(Object.keys(VEHICLE_LABEL).sort()).toEqual(["premium", "suv", "taxi", "van"]);
    expect(BOOKING_STATUS_BADGE.cancelled.tone).toBe("danger");
    expect(BOOKING_STATUS_BADGE.confirmed.tone).toBe("success");
    expect(BOOKING_STATUS_BADGE.pending.tone).toBe("warning");
  });
});
