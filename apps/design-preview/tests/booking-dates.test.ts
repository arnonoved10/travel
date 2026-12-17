import { describe, expect, it } from "vitest";
import { bookingCheckOutToSave, bookingDatesError, bookingEditEndDateMode, bookingEndDateLabel, bookingEndDateMode } from "../app/bookings-data";

describe("booking end-date rules (shared by new + edit forms)", () => {
  it("maps each category to its end-date mode", () => {
    expect(bookingEndDateMode("hotel", false)).toBe("required");
    expect(bookingEndDateMode("transport", true)).toBe("required");
    expect(bookingEndDateMode("transport", false)).toBe("none");
    expect(bookingEndDateMode("car", false)).toBe("optional");
    expect(bookingEndDateMode("flight", false)).toBe("none");
    expect(bookingEndDateMode("attraction", false)).toBe("none");
  });

  it("hides the end-date field when the category has none", () => {
    expect(bookingEndDateLabel("flight", false)).toBeNull();
    expect(bookingEndDateLabel("attraction", false)).toBeNull();
    expect(bookingEndDateLabel("transport", false)).toBeNull();
    expect(bookingEndDateLabel("transport", true)).toBe("תאריך החזרה");
    expect(bookingEndDateLabel("car", false)).toContain("לא חובה");
  });

  it("never saves a check-out the category does not use", () => {
    expect(bookingCheckOutToSave("flight", false, "2026-05-02")).toBeUndefined();
    expect(bookingCheckOutToSave("attraction", false, "2026-05-01")).toBeUndefined();
    expect(bookingCheckOutToSave("transport", false, "2026-05-02")).toBeUndefined();
    expect(bookingCheckOutToSave("transport", true, "2026-05-02")).toBe("2026-05-02");
    expect(bookingCheckOutToSave("car", false, "")).toBeUndefined();
    expect(bookingCheckOutToSave("hotel", false, "2026-05-03")).toBe("2026-05-03");
  });

  it("validates required / ordering", () => {
    expect(bookingDatesError("hotel", false, "", "")).toBe("יש לבחור תאריך");
    expect(bookingDatesError("hotel", false, "2026-05-01", "")).not.toBeNull();
    expect(bookingDatesError("transport", true, "2026-05-01", "")).not.toBeNull();
    expect(bookingDatesError("car", false, "2026-05-01", "")).toBeNull();
    expect(bookingDatesError("car", false, "2026-05-03", "2026-05-01")).not.toBeNull();
    // stale end date is ignored for categories without one (it is not saved)
    expect(bookingDatesError("flight", false, "2026-05-03", "2026-05-01")).toBeNull();
    expect(bookingDatesError("hotel", false, "2026-05-01", "2026-05-03")).toBeNull();
  });
});

describe("hotel needs at least one night", () => {
  it("rejects checkOut == checkIn and accepts the next day", () => {
    expect(bookingDatesError("hotel", false, "2026-05-01", "2026-05-01")).toContain("לילה אחד");
    expect(bookingDatesError("hotel", false, "2026-05-01", "2026-05-02")).toBeNull();
    // same-day end date is fine for a car rental
    expect(bookingDatesError("car", false, "2026-05-01", "2026-05-01")).toBeNull();
  });
});

describe("edit form keeps existing end dates", () => {
  const save = (original: { category: "attraction" | "flight" | "transport" | "car" | "hotel"; isRoundTrip?: boolean; checkOut?: string }, isRoundTrip: boolean, checkOut: string) => {
    const mode = bookingEditEndDateMode(original, isRoundTrip);
    return bookingCheckOutToSave(original.category, isRoundTrip, checkOut, mode);
  };

  it("keeps checkOut of an older multi-day attraction / flight on any edit", () => {
    expect(bookingEditEndDateMode({ category: "attraction", checkOut: "2026-05-03" }, false)).toBe("optional");
    expect(save({ category: "attraction", checkOut: "2026-05-03" }, false, "2026-05-03")).toBe("2026-05-03");
    expect(save({ category: "flight", checkOut: "2026-05-03" }, false, "2026-05-03")).toBe("2026-05-03");
    expect(bookingEndDateLabel("attraction", false, "optional")).toBe("תאריך סיום (לא חובה)");
  });

  it("lets the user clear it explicitly", () => {
    expect(save({ category: "attraction", checkOut: "2026-05-03" }, false, "")).toBeUndefined();
  });

  it("drops the return date only when round-trip is turned off", () => {
    expect(bookingEditEndDateMode({ category: "transport", isRoundTrip: true, checkOut: "2026-05-03" }, false)).toBe("none");
    expect(save({ category: "transport", isRoundTrip: true, checkOut: "2026-05-03" }, false, "2026-05-03")).toBeUndefined();
    expect(save({ category: "transport", isRoundTrip: true, checkOut: "2026-05-03" }, true, "2026-05-03")).toBe("2026-05-03");
  });

  it("bookings without an end date keep the category rules", () => {
    expect(bookingEditEndDateMode({ category: "flight" }, false)).toBe("none");
    expect(bookingEditEndDateMode({ category: "hotel", checkOut: "2026-05-03" }, false)).toBe("required");
  });
});
