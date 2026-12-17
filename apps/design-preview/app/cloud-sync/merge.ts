import { isSyncableKey } from "./keys";

/**
 * מיזוג last-write-wins לכל מפתח בנפרד, כולל מחיקות (tombstones). פונקציה
 * טהורה — בלי localStorage/רשת — כדי שאפשר לבדוק את כל המקרים לעומק.
 *
 * כללים (סנכרון רגיל):
 * - מפתח רק מקומי → נדחף (ערך או מחיקה).
 * - מפתח רק בענן → ערך מוחל מקומית; מחיקה בענן של מפתח שאין מקומית → כלום.
 * - בשני הצדדים → הזמן החדש יותר מנצח (ערך או מחיקה). תוכן זהה → כלום.
 * - תיקו בזמן עם תוכן שונה → הענן מנצח. הענן הוא הבורר המשותף לכל המכשירים,
 *   ולכן כולם מתכנסים לאותה תוצאה (אם כל מכשיר היה מעדיף את עצמו, שני
 *   מכשירים היו דורסים זה את זה לנצח).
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
}

export interface RemoteRow {
  key: string;
  value: unknown;
  /** epoch ms */
  updatedAt: number;
  deleted: boolean;
}

export interface LocalApply {
  key: string;
  value: unknown;
  deleted: boolean;
  updatedAt: number;
}

export interface MergeResult {
  toPushRemote: RemoteRow[];
  toApplyLocal: LocalApply[];
}

export interface MergeOptions {
  firstSync: boolean;
  now: number;
  isSyncable?: (key: string) => boolean;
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
  const toPushRemote: RemoteRow[] = [];
  const toApplyLocal: LocalApply[] = [];

  const remoteByKey = new Map<string, RemoteRow>();
  for (const row of remote) remoteByKey.set(row.key, row);
  const keys = new Set<string>([...local.keys(), ...remoteByKey.keys()]);

  const pushLocal = (key: string, l: LocalEntry, minTime = 0) => {
    const updatedAt = Math.max(l.updatedAt || now, minTime);
    toPushRemote.push({ key, value: l.deleted ? null : l.value, updatedAt, deleted: l.deleted });
  };
  const applyRemote = (r: RemoteRow) => {
    toApplyLocal.push({ key: r.key, value: r.deleted ? null : r.value, deleted: r.deleted, updatedAt: r.updatedAt });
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

    if (firstSync && !l.deleted && !r.deleted) {
      const merged = unionValues(l.value, r.value);
      if (merged !== undefined) {
        const t = Math.max(now, r.updatedAt + 1, l.updatedAt);
        const differsFromRemote = !sameValue(merged, r.value);
        const differsFromLocal = !sameValue(merged, l.value);
        if (differsFromRemote) toPushRemote.push({ key, value: merged, updatedAt: t, deleted: false });
        if (differsFromLocal) toApplyLocal.push({ key, value: merged, deleted: false, updatedAt: differsFromRemote ? t : r.updatedAt });
        continue;
      }
    }

    if (l.updatedAt > r.updatedAt) pushLocal(key, l);
    else applyRemote(r); // הענן חדש יותר, או תיקו → הענן מנצח
  }

  return { toPushRemote, toApplyLocal };
}
