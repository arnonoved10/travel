import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Metadata } from "next";
import { LegalDocument } from "../legal-document";

export const metadata: Metadata = { title: "תנאי שימוש — Trip Master" };

// נקרא בזמן build (דף סטטי) מ-content/legal — מקור יחיד לטקסט המשפטי.
export default async function Page() {
  const markdown = await readFile(path.join(process.cwd(), "content/legal/terms-of-use.he.md"), "utf8");
  return <LegalDocument markdown={markdown} />;
}
