// מחיקה מרובה ברצף: ה-onClose של המחיקה הראשונה (שהוחלפה) חייב לסיים אותה —
// בודק את סדר הקריאות בבקר ההודעות שעליו נשען הדגל לכל מחיקה ב-wallet-store.
import { describe, expect, it } from "vitest";
import { ToastController } from "../app/toast-controller";

describe("החלפת הודעת 'בטל' בהודעה חדשה", () => {
  it("onClose של ההודעה הקודמת נקרא פעם אחת כשהיא מוחלפת, ו'בטל' שלה כבר לא זמין", () => {
    const c = new ToastController(() => {});
    const closed: string[] = [];
    c.show("ראשונה", "בטל", () => closed.push("undo-1"), () => closed.push("close-1"));
    c.show("שנייה", "בטל", () => closed.push("undo-2"), () => closed.push("close-2"));
    expect(closed).toEqual(["close-1"]);
    c.dismiss();
    expect(closed).toEqual(["close-1", "close-2"]);
  });
});
