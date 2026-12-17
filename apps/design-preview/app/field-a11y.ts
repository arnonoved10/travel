"use client";

import { cloneElement, isValidElement, useId, type ReactNode } from "react";

const LABELABLE_TAGS = new Set(["input", "select", "textarea"]);

/** קישור תווית-שדה לנגישות (Field ב-design-system וב-ui-kit). כשהילד הוא
 * input/select/textarea יחיד — מחזיר htmlFor + ילד עם id תואם (שומר id קיים),
 * כך שקורא-מסך מקריא את התווית ולחיצה עליה ממקדת את השדה. ילד מורכב (בוררים,
 * לשוניות, div) — מחזיר role="group" + aria-labelledby לתווית. */
export function useFieldAssociation(children: ReactNode) {
  const generatedId = useId();
  const labelId = `${generatedId}-label`;
  const control = isValidElement<{ id?: string }>(children) && typeof children.type === "string" && LABELABLE_TAGS.has(children.type) ? children : null;
  const controlId = control ? (control.props.id ?? `${generatedId}-control`) : undefined;
  return {
    labelProps: { id: labelId, htmlFor: controlId },
    groupProps: control ? {} : { role: "group" as const, "aria-labelledby": labelId },
    content: control ? cloneElement(control, { id: controlId }) : children,
  };
}
