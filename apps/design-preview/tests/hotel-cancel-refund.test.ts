// ביטול מלון ששולם (החלטת בעל האפליקציה, 2026-12-19): ההחזר נשמר בהזמנה,
// והוצאת-המלון המקושרת = מחיר פחות ההחזר. החזר מלא מסיר את ההוצאה.
import { describe, expect, it } from "vitest";
import { hotelEffectiveCost, syncHotelExpense, type Booking } from "../app/bookings-data";
import type { Expense } from "../app/wallet-data";

const base = { id: "b1", category: "hotel", title: "מלון בדיוני", checkIn: "2026-03-01", hotelPriceAmount: 300, hotelPriceCurrency: "EUR", hotelPriceMethod: "credit", status: "confirmed" } as unknown as Booking;
const linked: Expense = { id: "x1", title: "מלון בדיוני", category: "מלון", currency: "EUR", amount: 300, date: "2026-03-01", paymentMethod: "credit", bookingId: "b1" };

function run(booking: Booking) {
  let saved: Omit<Expense, "id"> | null = null;
  let deleted: string | null = null;
  syncHotelExpense(booking, [linked], (patch) => (saved = patch), (id) => (deleted = id));
  return { saved: saved as Omit<Expense, "id"> | null, deleted };
}

describe("ביטול מלון והחזר", () => {
  it("עלות בפועל: מחיר מלא לפני ביטול, מחיר פחות החזר אחריו, לא פחות מאפס", () => {
    expect(hotelEffectiveCost(base)).toBe(300);
    expect(hotelEffectiveCost({ ...base, refundAmount: 100 })).toBe(300); // לא בוטל — ההחזר לא נחשב
    expect(hotelEffectiveCost({ ...base, status: "cancelled", refundAmount: 120.5 })).toBe(179.5);
    expect(hotelEffectiveCost({ ...base, status: "cancelled", refundAmount: 999 })).toBe(0);
    expect(hotelEffectiveCost({ ...base, status: "cancelled" })).toBe(300);
  });

  it("החזר חלקי: ההוצאה יורדת לסכום שנשאר ומסומנת כבוטלה", () => {
    const { saved, deleted } = run({ ...base, status: "cancelled", refundAmount: 200 });
    expect(deleted).toBeNull();
    expect(saved!.amount).toBe(100);
    expect(saved!.title).toContain("בוטל");
    expect(saved!.title).toContain("הוחזרו");
  });

  it("החזר מלא: ההוצאה נשארת בסכום 0 (לא נמחקת — נשמרים משלם, חלוקה, כרטיס וקבלה)", () => {
    const { saved, deleted } = run({ ...base, status: "cancelled", refundAmount: 300 });
    expect(deleted).toBeNull();
    expect(saved!.amount).toBe(0);
    expect(saved!.title).toContain("הוחזרו");
  });

  it("ביטול לא יוצר מחדש הוצאה שהמשתמש מחק בכוונה", () => {
    let saved: unknown = null;
    syncHotelExpense({ ...base, status: "cancelled" }, [], (p) => (saved = p), () => {});
    expect(saved).toBeNull();
  });

  it("הזמנה פעילה בלי הוצאה מקושרת — ההוצאה נוצרת כמו קודם", () => {
    let saved: Omit<Expense, "id"> | null = null;
    syncHotelExpense(base, [], (p) => (saved = p), () => {});
    expect((saved as Omit<Expense, "id"> | null)?.amount).toBe(300);
  });

  it("בלי החזר: ההוצאה נשארת במלואה ומסומנת 'ללא החזר'", () => {
    const { saved } = run({ ...base, status: "cancelled" });
    expect(saved!.amount).toBe(300);
    expect(saved!.title).toContain("ללא החזר");
  });
});
