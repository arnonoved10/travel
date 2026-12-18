import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastController, TOAST_DURATION_MS, TOAST_WITH_ACTION_DURATION_MS, type ToastState } from "../app/toast-controller";

function setup() {
  let shown: ToastState | null = null;
  const controller = new ToastController((t) => {
    shown = t;
  });
  return { controller, current: () => shown };
}

describe("ToastController (A11Y-4: זמן הצגה, השהיה, onClose)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("הודעה רגילה נעלמת אחרי 4.2 שניות", () => {
    const { controller, current } = setup();
    controller.show("נשמר");
    vi.advanceTimersByTime(TOAST_DURATION_MS - 1);
    expect(current()?.message).toBe("נשמר");
    vi.advanceTimersByTime(1);
    expect(current()).toBeNull();
  });

  it("הודעה עם כפתור פעולה נשארת 8 שניות", () => {
    const { controller, current } = setup();
    controller.show("נמחק", "בטל", () => {});
    vi.advanceTimersByTime(TOAST_DURATION_MS + 100);
    expect(current()?.actionLabel).toBe("בטל");
    vi.advanceTimersByTime(TOAST_WITH_ACTION_DURATION_MS - TOAST_DURATION_MS - 100);
    expect(current()).toBeNull();
  });

  it("ריחוף/פוקוס משהים את הספירה, והיא ממשיכה מהנקודה שנעצרה", () => {
    const { controller, current } = setup();
    controller.show("נמחק", "בטל", () => {});
    vi.advanceTimersByTime(3000);
    current()!.onPauseChange!(true);
    vi.advanceTimersByTime(60_000);
    expect(current()).not.toBeNull();
    current()!.onPauseChange!(false);
    vi.advanceTimersByTime(TOAST_WITH_ACTION_DURATION_MS - 3000 - 1);
    expect(current()).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(current()).toBeNull();
  });

  it("לחיצה על הפעולה מפעילה אותה וסוגרת את הטוסט", () => {
    const { controller, current } = setup();
    const undo = vi.fn();
    controller.show("נמחק", "בטל", undo);
    current()!.onAction!();
    expect(undo).toHaveBeenCalledTimes(1);
    expect(current()).toBeNull();
  });

  it("onClose נקרא פעם אחת בדיוק — בפקיעה, בהחלפה, בסגירה או בירידת המסך", () => {
    const { controller } = setup();
    const onExpire = vi.fn();
    controller.show("א", "בטל", () => {}, onExpire);
    vi.advanceTimersByTime(TOAST_WITH_ACTION_DURATION_MS);
    expect(onExpire).toHaveBeenCalledTimes(1);

    const onReplace = vi.fn();
    controller.show("ב", "בטל", () => {}, onReplace);
    controller.show("ג");
    expect(onReplace).toHaveBeenCalledTimes(1);

    const onDispose = vi.fn();
    controller.show("ד", "בטל", () => {}, onDispose);
    controller.dispose();
    controller.dispose();
    vi.advanceTimersByTime(TOAST_WITH_ACTION_DURATION_MS);
    expect(onDispose).toHaveBeenCalledTimes(1);
  });

  it("onClose לא נקרא לפני הזמן בזמן השהיה (למשל מחיקת תמונה מושהית)", () => {
    const { controller, current } = setup();
    const onClose = vi.fn();
    controller.show("נמחק", "בטל", () => {}, onClose);
    current()!.onPauseChange!(true);
    vi.advanceTimersByTime(60_000);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("פעולה שמציגה טוסט חדש — הטוסט החדש לא נסגר מיד", () => {
    const { controller, current } = setup();
    controller.show("נמחק", "בטל", () => controller.show("שוחזר"));
    current()!.onAction!();
    expect(current()?.message).toBe("שוחזר");
  });
});
