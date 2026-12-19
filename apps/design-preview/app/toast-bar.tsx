"use client";

import { COLOR, SPACE, RADIUS, NAV_HEIGHT } from "./design-system";
import { useToastPause } from "./use-toast";
import type { ToastState } from "./toast-controller";

export type { ToastState };

/** אזור ה-live (role="status") מרונדר תמיד — גם כשאין טוסט — כדי שקוראי-מסך
 * יכריזו בעקביות על הודעה חדשה (אזור שנוצר יחד עם התוכן לא תמיד מוכרז).
 * הוא fixed בגודל אפס, ולכן לא תופס מקום בפריסה ולא משנה את המראה. */
export function ToastBar({ toast }: { toast: ToastState | null }) {
  const { setElement, onPointerEnter, onPointerLeave, onFocus, onBlur } = useToastPause<HTMLDivElement>(toast);
  return (
    <div role="status" aria-live="polite" style={{ position: "fixed", bottom: 0, insetInlineStart: 0, width: 0, height: 0, zIndex: 40 }}>
      {toast ? (
        <div
          ref={setElement}
          onPointerEnter={onPointerEnter}
          onPointerLeave={onPointerLeave}
          onFocus={onFocus}
          onBlur={onBlur}
          style={{
            position: "fixed",
            insetInlineStart: SPACE.lg,
            insetInlineEnd: SPACE.lg,
            bottom: `${NAV_HEIGHT + 16}px`,
            maxWidth: "480px",
            marginInline: "auto",
            background: COLOR.cardElevated,
            border: `1px solid ${COLOR.border}`,
            borderRadius: `${RADIUS.card}px`,
            padding: "12px 16px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: SPACE.md,
            zIndex: 40,
            boxShadow: "0 8px 24px rgba(0,0,0,0.35)",
          }}
        >
          <span style={{ fontSize: "12.5px", color: COLOR.textPrimary, fontWeight: 600 }}>{toast.message}</span>
          {toast.actionLabel && toast.onAction ? (
            <button type="button" onClick={toast.onAction} style={{ background: "none", border: "none", color: COLOR.primaryLight, fontSize: "12.5px", fontWeight: 700, cursor: "pointer", flexShrink: 0 }}>
              {toast.actionLabel}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
