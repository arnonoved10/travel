"use client";

import { Fragment, type ReactNode } from "react";
import { ScreenShell, ScreenHeader, COLOR, SPACE } from "./design-system";

/**
 * מציג מסמך משפטי (מדיניות פרטיות / תנאי שימוש) מקובץ markdown שב-
 * content/legal/. רנדרר מינימלי ומכוון — רק מה שהמסמכים האלה משתמשים בו:
 * כותרות #/##, ציטוט >, רשימות -/*, טבלאות |, ו-**הדגשה**. בלי תלות חיצונית
 * ובלי HTML גולמי (אין dangerouslySetInnerHTML — הטקסט תמיד מוצג כטקסט).
 */
export function LegalDocument({ markdown }: { markdown: string }) {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const title = lines.find((l) => l.startsWith("# "))?.slice(2).trim() ?? "";
  const blocks: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim() || line.startsWith("# ")) {
      i++;
      continue;
    }
    if (line.startsWith("## ")) {
      blocks.push(
        <h2 key={i} style={{ fontSize: "16px", fontWeight: 700, color: COLOR.textPrimary, margin: `${SPACE.md}px 0 0` }}>
          {inline(line.slice(3))}
        </h2>,
      );
      i++;
      continue;
    }
    if (line.startsWith(">")) {
      const quote: string[] = [];
      while (i < lines.length && lines[i]!.startsWith(">")) quote.push(lines[i++]!.replace(/^>\s?/, ""));
      blocks.push(
        <div key={i} role="note" style={{ background: `${COLOR.warning}1A`, border: `1px solid ${COLOR.warning}55`, borderRadius: "12px", padding: SPACE.md, fontSize: "12.5px", lineHeight: 1.6 }}>
          {quote.map((q, k) => (
            <p key={k} style={{ margin: 0 }}>{inline(q)}</p>
          ))}
        </div>,
      );
      continue;
    }
    if (line.startsWith("|")) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i]!.startsWith("|")) {
        const cells = lines[i++]!.split("|").slice(1, -1).map((c) => c.trim());
        if (!cells.every((c) => /^:?-+:?$/.test(c))) rows.push(cells);
      }
      const [head, ...body] = rows;
      blocks.push(
        <div key={i} style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}>
            {head ? (
              <thead>
                <tr>{head.map((c, k) => <th key={k} style={cellStyle(true)}>{inline(c)}</th>)}</tr>
              </thead>
            ) : null}
            <tbody>
              {body.map((r, rk) => (
                <tr key={rk}>{r.map((c, k) => <td key={k} style={cellStyle(false)}>{inline(c)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    if (/^\s*[-*]\s/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s/.test(lines[i]!)) items.push(lines[i++]!.replace(/^\s*[-*]\s/, ""));
      blocks.push(
        <ul key={i} style={{ margin: 0, paddingInlineStart: "20px", display: "flex", flexDirection: "column", gap: "4px", fontSize: "13px", lineHeight: 1.6, color: COLOR.textSecondary }}>
          {items.map((it, k) => <li key={k}>{inline(it)}</li>)}
        </ul>,
      );
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i]!.trim() && !/^(#|>|\||\s*[-*]\s)/.test(lines[i]!)) para.push(lines[i++]!);
    // שורה שאף ענף לא טיפל בה (למשל "### כותרת" או "#" לבד) — מציגים אותה
    // כטקסט ומתקדמים, אחרת הלולאה לא מתקדמת לעולם וה-build נתקע.
    if (para.length === 0) para.push(lines[i++]!.replace(/^#+\s*/, ""));
    blocks.push(
      <p key={i} style={{ margin: 0, fontSize: "13px", lineHeight: 1.7, color: COLOR.textSecondary }}>
        {inline(para.join(" "))}
      </p>,
    );
  }

  return (
    <ScreenShell noBottomPad>
      <ScreenHeader title={title} />
      {blocks}
    </ScreenShell>
  );
}

function cellStyle(isHead: boolean) {
  return {
    textAlign: "start" as const,
    padding: "6px 8px",
    borderBottom: `1px solid ${COLOR.border}`,
    color: isHead ? COLOR.textPrimary : COLOR.textSecondary,
    fontWeight: isHead ? 700 : 400,
    verticalAlign: "top" as const,
  };
}

/** **הדגשה** בלבד; כל השאר טקסט רגיל. */
function inline(text: string): ReactNode {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, k) =>
    part.startsWith("**") && part.endsWith("**") ? (
      <strong key={k} style={{ color: COLOR.textPrimary }}>{part.slice(2, -2)}</strong>
    ) : (
      <Fragment key={k}>{part}</Fragment>
    ),
  );
}
