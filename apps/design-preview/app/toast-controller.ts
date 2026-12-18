/**
 * ניהול זמן-ההצגה של טוסט (הודעה קופצת) — בלי React, כדי שיהיה אפשר לבדוק
 * אותו ישירות. הרכיבים (ToastBar / ToastView) והוק useToast עוטפים אותו.
 *
 * נגישות (WCAG 2.2.1): טוסט עם כפתור-פעולה ("בטל") נשאר 8 שניות ולא 4.2,
 * והספירה נעצרת כשהעכבר מעליו או כשהפוקוס בתוכו — כך שמשתמש מקלדת/קורא-מסך
 * מספיק להגיע לכפתור, והוא לא נעלם בזמן שעומדים עליו.
 */

export const TOAST_DURATION_MS = 4200;
export const TOAST_WITH_ACTION_DURATION_MS = 8000;

export interface ToastState {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  /** נקרא ע"י רכיב-התצוגה: true כשהעכבר מעל הטוסט או שהפוקוס בתוכו. */
  onPauseChange?: (paused: boolean) => void;
}

export function toastDurationMs(hasAction: boolean): number {
  return hasAction ? TOAST_WITH_ACTION_DURATION_MS : TOAST_DURATION_MS;
}

export class ToastController {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private remaining = 0;
  private startedAt = 0;
  private paused = false;
  private current: ToastState | null = null;
  private onClose: (() => void) | null = null;

  constructor(
    private readonly render: (toast: ToastState | null) => void,
    private readonly now: () => number = () => Date.now(),
  ) {}

  /**
   * מציג טוסט (ומחליף טוסט קודם, אם יש).
   * @param onClose נקרא פעם אחת כשהטוסט נסגר מכל סיבה — פג הזמן, הוחלף בטוסט
   * אחר, נסגר ידנית או שהמסך ירד. משמש לפעולות שחייבות לחכות לסוף חלון-
   * הביטול (למשל מחיקת תמונה מ-IndexedDB), במקום טיימר קבוע שלא יודע על
   * ההארכה וההשהיה.
   */
  show = (message: string, actionLabel?: string, onAction?: () => void, onClose?: () => void): void => {
    this.finish();
    const toast: ToastState = {
      message,
      actionLabel,
      onAction: onAction
        ? () => {
            onAction();
            // הטוסט נסגר אחרי הפעולה — אלא אם הפעולה עצמה כבר הציגה טוסט חדש.
            if (this.current === toast) this.dismiss();
          }
        : undefined,
      onPauseChange: this.setPaused,
    };
    this.current = toast;
    this.onClose = onClose ?? null;
    this.paused = false;
    this.remaining = toastDurationMs(!!(actionLabel && onAction));
    this.schedule();
    this.render(toast);
  };

  /** סוגר את הטוסט מיד. */
  dismiss = (): void => {
    const hadToast = this.current !== null;
    this.finish();
    if (hadToast) this.render(null);
  };

  setPaused = (paused: boolean): void => {
    if (!this.current || paused === this.paused) return;
    this.paused = paused;
    if (paused) {
      if (this.timer) {
        clearTimeout(this.timer);
        this.timer = null;
        this.remaining = Math.max(0, this.remaining - (this.now() - this.startedAt));
      }
    } else {
      this.schedule();
    }
  };

  /** ירידת המסך: מסיים את חלון-הביטול (onClose) בלי לרנדר. */
  dispose = (): void => {
    this.finish();
  };

  private schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.startedAt = this.now();
    this.timer = setTimeout(() => {
      this.timer = null;
      this.dismiss();
    }, this.remaining);
  }

  private finish(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.current = null;
    this.paused = false;
    const onClose = this.onClose;
    this.onClose = null;
    onClose?.();
  }
}
