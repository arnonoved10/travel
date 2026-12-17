// רגרסיה: שינוי מחיר-מלון בהזמנה חייב להתאים חלוקה מותאמת קיימת, אחרת
// ההוצאה נופלת בשקט מ"מי חייב למי" (expenseShares מחזיר null).
import { describe, expect, it } from "vitest";
import { syncHotelExpense, type Booking } from "../app/bookings-data";
import { expenseShares, ME_ID } from "../app/split-logic";
import type { Expense } from "../app/wallet-data";

describe("syncHotelExpense with a custom split", () => {
  it("rescales splitAmounts when the hotel price changes", () => {
    const booking = { id: "b1", category: "hotel", title: "מלון בדיוני", checkIn: "2026-03-01", hotelPriceAmount: 300, hotelPriceCurrency: "EUR", hotelPriceMethod: "credit" } as unknown as Booking;
    const linked: Expense = { id: "x1", title: "מלון בדיוני", category: "מלון", currency: "EUR", amount: 200, date: "2026-03-01", paymentMethod: "credit", bookingId: "b1", paidBy: ME_ID, splitWith: [ME_ID, "a"], splitMode: "custom", splitAmounts: { me: 120, a: 80 } };
    let saved: Omit<Expense, "id"> | null = null;
    syncHotelExpense(booking, [linked], (patch) => (saved = patch), () => {});
    expect(saved).not.toBeNull();
    const merged = { ...linked, ...saved! };
    expect(merged.splitAmounts).toEqual({ me: 180, a: 120 });
    expect(expenseShares(merged)).toEqual({ me: 180, a: 120 });
  });

  it("leaves equal splits and unchanged prices alone", () => {
    const booking = { id: "b1", category: "hotel", title: "מלון", checkIn: "2026-03-01", hotelPriceAmount: 200, hotelPriceCurrency: "EUR" } as unknown as Booking;
    const linked: Expense = { id: "x1", title: "מלון", category: "מלון", currency: "EUR", amount: 200, date: "2026-03-01", paymentMethod: "cash", bookingId: "b1", splitWith: [ME_ID, "a"], splitMode: "custom", splitAmounts: { me: 120, a: 80 } };
    let saved: Omit<Expense, "id"> | null = null;
    syncHotelExpense(booking, [linked], (patch) => (saved = patch), () => {});
    expect(saved!.splitAmounts).toBeUndefined();
  });
});
