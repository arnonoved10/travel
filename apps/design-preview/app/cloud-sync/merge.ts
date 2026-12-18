import { isSyncableKey } from "./keys";

/**
 * מיזוג לכל מפתח בנפרד, כולל מחיקות (tombstones). פונקציה טהורה — בלי
 * localStorage/רשת — כדי שאפשר לבדוק את כל המקרים לעומק.
 *
 * כללים (סנכרון רגיל):
 * - מפתח רק מקומי → נדחף (ערך או מחיקה).
 * - מפתח רק בענן → ערך מוחל מקומית; מחיקה בענן של מפתח שאין מקומית → כלום.
 * - בשני הצדדים, ושניהם "מערך רשומות" (כל איבר אובייקט עם id, או code
 *   ביתרות-מטבע) → מיזוג תלת-כיווני לפי רשומה מול הבסיס (המצב בסנכרון
 *   האחרון, ר' mergeRecordArrays). כך הוצאה שמכשיר ב' הוסיף לא נמחקת כשמכשיר
 *   א' מוסיף הוצאה משלו בלי שמשך קודם.
 * - בשני הצדדים, כל ערך אחר → הזמן החדש יותר מנצח (ערך או מחיקה). תוכן
 *   זהה → כלום.
 * - תיקו בזמן עם תוכן שונה → הענן מנצח. הענן הוא הבורר המשותף לכל המכשירים,
 *   ולכן כולם מתכנסים לאותה תוצאה (אם כל מכשיר היה מעדיף את עצמו, שני
 *   מכשירים היו דורסים זה את זה לנצח).
 * - ערך "ברירת מחדל" (isDefault — נוצר במכשיר בלי שנערך מאז, למשל רשימה
 *   ריקה שמסך כתב כשהמפתח חסר) לעולם לא גובר על ערך אמיתי מהצד השני, בלי
 *   קשר לזמן.
 *
 * סנכרון ראשון של המכשיר עם המשתמש (firstSync) — "מיזוג, לעולם לא מחיקה":
 * - מחיקות לא מוחלות בשום כיוון (גם לא מחיקה מקומית שנעשתה לפני ההתחברות):
 *   כל ערך שקיים באחד הצדדים נשמר.
 * - ערכים שונים בשני הצדדים: מערכים/אובייקטים מאוחדים (איחוד לפי id לרשומות,
 *   איחוד ערכים לרשימות פשוטות, איחוד שדות לאובייקטים — בהתנגשות שדה הענן
 *   מנצח), כך שהוצאות/הזמנות/תחנות משני המכשירים נשמרות כולן. ערך פשוט
 *   (מחרוזת/מספר) → last-write-wins רגיל.
 *
 * ערך מקומי בלי חתימת-זמן (נכתב לפני שהקוד הזה קיים) מגיע עם updatedAt=0.
 * כשהוא נדחף, הוא מקבל את "עכשיו" כדי שלא יישמר בענן כ-1970.
 */

export interface LocalEntry {
  /** ערך JSON מפוענח (לא רלוונטי כש-deleted). */
  value: unknown;
  /** epoch ms; 0 = לא ידוע (ישן). */
  updatedAt: number;
  deleted: boolean;
  /** הערך נוצר כברירת-מחדל במכשיר הזה ומעולם לא נערך (ר' meta.ts). */
  isDefault?: boolean;
}

export interface RemoteRow {
  key: string;
  value: unknown;
  /** epoch ms */
  updatedAt: number;
  deleted: boolean;
  /** ברירת-מחדל שמכשיר כלשהו דחף — לא גוברת על ערך אמיתי (גם בשרת). */
  isDefault?: boolean;
}

export interface LocalApply {
  key: string;
  value: unknown;
  deleted: boolean;
  updatedAt: number;
  isDefault?: boolean;
}

/**
 * "הבסיס" של מפתח מסוג מערך-רשומות: טביעת-אצבע (hash) לכל רשומה כפי שהייתה
 * בסנכרון המוצלח האחרון (h), ורשומות שנוצרו במכשיר כברירת-מחדל ועוד לא
 * סונכרנו (dh). נשמר רק hash ולא הערך עצמו, כדי לא להכפיל את נפח האחסון.
 */
export interface BaseEntry {
  h?: Record<string, string>;
  dh?: Record<string, string>;
}
export type BaseMap = Record<string, BaseEntry>;

export interface MergeResult {
  toPushRemote: RemoteRow[];
  toApplyLocal: LocalApply[];
}

export interface MergeOptions {
  firstSync: boolean;
  now: number;
  isSyncable?: (key: string) => boolean;
  /** בסיס תלת-כיווני לכל מפתח (ר' BaseEntry). חסר = אין בסיס (איחוד). */
  bases?: Readonly<BaseMap>;
}

/** JSON יציב (מפתחות ממוינים) — jsonb בענן לא שומר על סדר-מפתחות. */
export function stableStringify(value: unknown): string {
  if (value === undefined) return "null";
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(",")}}`;
}

export function sameValue(a: unknown, b: unknown): boolean {
  return stableStringify(a) === stableStringify(b);
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function idOf(v: unknown): string | null {
  return isPlainObject(v) && typeof v.id === "string" ? v.id : null;
}

// ============================== מערכי רשומות ==============================

/** מזהה רשומה: id; ביתרות-מטבע (שאין להן id) — code. */
export function recordIdOf(v: unknown): string | null {
  if (!isPlainObject(v)) return null;
  if (typeof v.id === "string") return v.id;
  if (v.id === undefined && typeof v.code === "string") return `code:${v.code}`;
  return null;
}

/** מערך שכל איבריו רשומות עם מזהה ייחודי (מערך ריק נחשב). */
export function isRecordArray(v: unknown): v is Record<string, unknown>[] {
  if (!Array.isArray(v)) return false;
  const seen = new Set<string>();
  for (const x of v) {
    const id = recordIdOf(x);
    if (id === null || seen.has(id)) return false;
    seen.add(id);
  }
  return true;
}

/** hash יציב (cyrb53, 53 ביט) של תוכן — לזיהוי "הרשומה השתנתה מאז הבסיס". */
export function hashValue(value: unknown): string {
  const str = stableStringify(value);
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** מפריד בין שם-הקבוצה (למשל תאריך) למזהה הרשומה במזהה מורכב. */
const GROUP_SEP = "\u001f";

/**
 * אובייקט שכל ערכיו מערכי-רשומות — למשל תוכנית יומית: { "2026-12-17": [פעילויות] }.
 * ממוזג רשומה-רשומה בתוך כל קבוצה, כמו מערך-רשומות רגיל.
 */
export function isRecordArrayMap(v: unknown): v is Record<string, Record<string, unknown>[]> {
  if (!isPlainObject(v)) return false;
  const values = Object.values(v);
  return values.length > 0 && values.every(isRecordArray);
}

/**
 * id → hash לכל רשומה, או null כשהערך אינו מערך-רשומות / מפת מערכי-רשומות.
 * במפה המזהה הוא `${קבוצה}${GROUP_SEP}${id}`.
 */
export function recordHashes(value: unknown): Record<string, string> | null {
  if (isRecordArray(value)) {
    const out: Record<string, string> = {};
    for (const rec of value) out[recordIdOf(rec)!] = hashValue(rec);
    return out;
  }
  if (isRecordArrayMap(value)) {
    const out: Record<string, string> = {};
    for (const [group, recs] of Object.entries(value)) for (const rec of recs) out[`${group}${GROUP_SEP}${recordIdOf(rec)!}`] = hashValue(rec);
    return out;
  }
  return null;
}

/** תת-בסיס של קבוצה אחת במפה (מזהים מורכבים → מזהים רגילים). */
function groupBase(base: BaseEntry | undefined, group: string): BaseEntry | undefined {
  if (!base) return undefined;
  const prefix = group + GROUP_SEP;
  const pick = (m?: Record<string, string>) => {
    if (!m) return undefined;
    const out: Record<string, string> = {};
    for (const [k, h] of Object.entries(m)) if (k.startsWith(prefix)) out[k.slice(prefix.length)] = h;
    return out;
  };
  return { h: pick(base.h), dh: pick(base.dh) };
}

/**
 * מיזוג תלת-כיווני של מפת מערכי-רשומות: כל קבוצה (למשל יום בתוכנית) ממוזגת
 * בנפרד ב-mergeRecordArrays. קבוצה שחסרה בצד אחד = מערך ריק באותו צד, כך
 * שמחיקת יום שלם בצד אחד מוחקת רק את הרשומות שהיו בבסיס ולא נערכו בצד השני.
 */
export function mergeRecordArrayMaps(local: Readonly<Record<string, Record<string, unknown>[]>>, remote: Readonly<Record<string, Record<string, unknown>[]>>, ctx: RecordMergeContext): Record<string, Record<string, unknown>[]> {
  const primary = ctx.preferLocal ? local : remote;
  const secondary = ctx.preferLocal ? remote : local;
  const groups = [...Object.keys(primary), ...Object.keys(secondary).filter((g) => !hasOwn(primary, g))];
  const out: Record<string, Record<string, unknown>[]> = {};
  for (const g of groups) {
    const merged = mergeRecordArrays(local[g] ?? [], remote[g] ?? [], { base: groupBase(ctx.base, g), preferLocal: ctx.preferLocal });
    // קבוצה שהתרוקנה נשמרת רק אם היא קיימת (ריקה) בשני הצדדים.
    if (merged.length > 0 || (hasOwn(local, g) && hasOwn(remote, g))) out[g] = merged;
  }
  return out;
}

export interface RecordMergeContext {
  base?: BaseEntry;
  /** בהתנגשות אמיתית (שני הצדדים שינו את אותה רשומה) — האם המקומי מנצח. */
  preferLocal: boolean;
}

const hasOwn = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

/**
 * מיזוג תלת-כיווני של שני מערכי-רשומות מול הבסיס:
 * - רשומה שרק צד אחד הוסיף/ערך/מחק → השינוי של אותו צד מוחל.
 * - אותה רשומה נערכה בשני הצדדים, או נמחקה בצד אחד ונערכה בשני →
 *   preferLocal (הזמן המאוחר; ברירת-מחדל לעולם לא מנצחת ערך אמיתי).
 * - רשומה שאינה בבסיס (לא סונכרנה מעולם) לא נחשבת "נמחקה" בצד שאין לה —
 *   זו הוספה של הצד השני. כך שני מכשירים שיוצרים לראשונה את אותו מפתח
 *   שומרים את הרשומות של שניהם.
 * - רשומה מקומית שעדיין זהה לברירת-המחדל שנוצרה במכשיר (dh) מפסידה לגרסת
 *   הענן (למשל יתרת 0 דולר מול יתרה אמיתית ממכשיר אחר).
 * סדר: לפי הצד המנצח; רשומות שנוספו בצד השני נכנסות אחרי הרשומה שקדמה להן שם.
 */
export function mergeRecordArrays(local: readonly Record<string, unknown>[], remote: readonly Record<string, unknown>[], ctx: RecordMergeContext): Record<string, unknown>[] {
  const baseH = ctx.base?.h ?? {};
  const defaultH = ctx.base?.dh ?? {};
  const localById = new Map(local.map((r) => [recordIdOf(r)!, r]));
  const remoteById = new Map(remote.map((r) => [recordIdOf(r)!, r]));
  const chosen = new Map<string, Record<string, unknown>>();

  for (const id of new Set([...localById.keys(), ...remoteById.keys()])) {
    const L = localById.get(id);
    const R = remoteById.get(id);
    const B = hasOwn(baseH, id) ? baseH[id] : undefined;
    if (L && R) {
      const hL = hashValue(L);
      const hR = hashValue(R);
      if (hL === hR) chosen.set(id, R);
      else if (B !== undefined && hL === B) chosen.set(id, R); // רק הענן שינה
      else if (B !== undefined && hR === B) chosen.set(id, L); // רק המקומי שינה
      else if (hasOwn(defaultH, id) && defaultH[id] === hL) chosen.set(id, R); // המקומי עדיין ברירת-מחדל
      else chosen.set(id, ctx.preferLocal ? L : R);
    } else if (L) {
      if (B === undefined) chosen.set(id, L); // הוספה מקומית
      else if (hashValue(L) !== B && ctx.preferLocal) chosen.set(id, L); // נערך כאן אחרי שנמחק בענן
      // אחרת — נמחק בענן
    } else if (R) {
      if (B === undefined) chosen.set(id, R); // הוספה בענן
      else if (hashValue(R) !== B && !ctx.preferLocal) chosen.set(id, R); // נערך בענן אחרי שנמחק כאן
      // אחרת — נמחק כאן
    }
  }

  const primary = ctx.preferLocal ? local : remote;
  const secondary = ctx.preferLocal ? remote : local;
  const out: Record<string, unknown>[] = [];
  const placed = new Set<string>();
  for (const rec of primary) {
    const id = recordIdOf(rec)!;
    const c = chosen.get(id);
    if (c) {
      out.push(c);
      placed.add(id);
    }
  }
  let prevId: string | null = null;
  for (const rec of secondary) {
    const id = recordIdOf(rec)!;
    const c = chosen.get(id);
    if (c && !placed.has(id)) {
      const at = prevId === null ? 0 : out.findIndex((x) => recordIdOf(x) === prevId) + 1;
      out.splice(at, 0, c);
      placed.add(id);
    }
    if (placed.has(id)) prevId = id;
  }
  return out;
}

/**
 * איחוד שני ערכים (מקומי, ענן) לסנכרון ראשון. מחזיר undefined כשאין דרך
 * לאחד (ערכים פשוטים שונים / סוגים שונים) — הקורא נופל ל-LWW.
 */
export function unionValues(local: unknown, remote: unknown): unknown {
  if (sameValue(local, remote)) return remote;
  if (Array.isArray(local) && Array.isArray(remote)) {
    const all = [...remote, ...local];
    if (all.length > 0 && all.every((x) => idOf(x) !== null)) {
      const seen = new Set(remote.map((x) => idOf(x)!));
      return [...remote, ...local.filter((x) => !seen.has(idOf(x)!))];
    }
    if (all.every((x) => x === null || typeof x !== "object")) {
      const seen = new Set(remote.map((x) => stableStringify(x)));
      return [...remote, ...local.filter((x) => !seen.has(stableStringify(x)))];
    }
    // יתרות-מטבע (מזוהות לפי code) — באג קודם: לא אוחדו בכלל ונפלו ל-LWW.
    if (all.length > 0 && isRecordArray(local) && isRecordArray(remote)) {
      const seen = new Set(remote.map((x) => recordIdOf(x)!));
      return [...remote, ...local.filter((x) => !seen.has(recordIdOf(x)!))];
    }
    return undefined;
  }
  if (isPlainObject(local) && isPlainObject(remote)) {
    const out: Record<string, unknown> = { ...remote };
    for (const [k, lv] of Object.entries(local)) {
      if (!(k in remote) || remote[k] === undefined) {
        out[k] = lv;
        continue;
      }
      const merged = unionValues(lv, remote[k]);
      out[k] = merged === undefined ? remote[k] : merged;
    }
    return out;
  }
  return undefined;
}

export function mergeEntries(local: ReadonlyMap<string, LocalEntry>, remote: readonly RemoteRow[], options: MergeOptions): MergeResult {
  const isSyncable = options.isSyncable ?? isSyncableKey;
  const { firstSync, now } = options;
  const bases = options.bases ?? {};
  const toPushRemote: RemoteRow[] = [];
  const toApplyLocal: LocalApply[] = [];

  const remoteByKey = new Map<string, RemoteRow>();
  for (const row of remote) remoteByKey.set(row.key, row);
  const keys = new Set<string>([...local.keys(), ...remoteByKey.keys()]);

  const pushLocal = (key: string, l: LocalEntry, minTime = 0) => {
    const updatedAt = Math.max(l.updatedAt || now, minTime);
    const row: RemoteRow = { key, value: l.deleted ? null : l.value, updatedAt, deleted: l.deleted };
    if (l.isDefault && !l.deleted) row.isDefault = true;
    toPushRemote.push(row);
  };
  const applyRemote = (r: RemoteRow) => {
    const item: LocalApply = { key: r.key, value: r.deleted ? null : r.value, deleted: r.deleted, updatedAt: r.updatedAt };
    if (r.isDefault && !r.deleted) item.isDefault = true;
    toApplyLocal.push(item);
  };
  /** מיזוג שנבנה משני הצדדים: דוחפים אם שונה מהענן, מחילים אם שונה מהמקומי. */
  const pushAndApplyMerged = (key: string, merged: unknown, l: LocalEntry, r: RemoteRow) => {
    const t = Math.max(now, r.updatedAt + 1, l.updatedAt);
    const differsFromRemote = !sameValue(merged, r.value);
    const differsFromLocal = !sameValue(merged, l.value);
    const isDefault = Boolean(l.isDefault && r.isDefault);
    if (differsFromRemote) {
      const row: RemoteRow = { key, value: merged, updatedAt: t, deleted: false };
      if (isDefault) row.isDefault = true;
      toPushRemote.push(row);
    }
    if (differsFromLocal) {
      const item: LocalApply = { key, value: merged, deleted: false, updatedAt: differsFromRemote ? t : r.updatedAt };
      if (differsFromRemote ? isDefault : r.isDefault) item.isDefault = true;
      toApplyLocal.push(item);
    }
  };

  for (const key of [...keys].sort()) {
    if (!isSyncable(key)) continue;
    let l = local.get(key);
    let r = remoteByKey.get(key);

    if (firstSync) {
      // סנכרון ראשון: מחיקות לא קיימות — רק ערכים.
      if (l?.deleted) l = undefined;
      if (r?.deleted) {
        if (l) pushLocal(key, l, r.updatedAt + 1);
        continue;
      }
    }

    if (l && !r) {
      pushLocal(key, l);
      continue;
    }
    if (!l && r) {
      if (!r.deleted) applyRemote(r);
      continue;
    }
    if (!l || !r) continue;

    const sameContent = l.deleted === r.deleted && (l.deleted || sameValue(l.value, r.value));
    if (sameContent) continue;

    const localDefault = Boolean(l.isDefault && !l.deleted);
    // ברירת-מחדל מקומית שנוצרה *אחרי* מחיקה בענן: לא נוגעים באף צד. מסך שיצר
    // מחדש ערך ריק אחרי מחיקה (למשל אחרי "מחיקת כל הנתונים") לא מחזיר את
    // המפתח לענן, ומחיקה שלו כאן הייתה גורמת למסך ליצור אותו שוב → רענון →
    // שוב, בלולאה. ברירת-מחדל ישנה מהמחיקה — המחיקה מוחלת כרגיל.
    if (localDefault && r.deleted && l.updatedAt > r.updatedAt) continue;
    // ברירת-מחדל לעולם לא גוברת על ערך אמיתי.
    const remoteDefault = Boolean(r.isDefault && !r.deleted);
    const preferLocal = localDefault !== remoteDefault ? !localDefault : l.updatedAt > r.updatedAt;

    if (firstSync && !l.deleted && !r.deleted) {
      const merged = unionValues(l.value, r.value);
      if (merged !== undefined) {
        pushAndApplyMerged(key, merged, l, r);
        continue;
      }
    }

    if (!firstSync && !l.deleted && !r.deleted && isRecordArray(l.value) && isRecordArray(r.value)) {
      const merged = mergeRecordArrays(l.value, r.value, { base: bases[key], preferLocal });
      pushAndApplyMerged(key, merged, l, r);
      continue;
    }

    if (!firstSync && !l.deleted && !r.deleted && isRecordArrayMap(l.value) && isRecordArrayMap(r.value)) {
      const merged = mergeRecordArrayMaps(l.value, r.value, { base: bases[key], preferLocal });
      pushAndApplyMerged(key, merged, l, r);
      continue;
    }

    if (preferLocal) pushLocal(key, l);
    else applyRemote(r); // הענן חדש יותר, תיקו, או המקומי ברירת-מחדל → הענן מנצח
  }

  return { toPushRemote, toApplyLocal };
}
