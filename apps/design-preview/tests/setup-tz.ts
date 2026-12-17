import { beforeEach } from "vitest";

// מוודא שאזור-הזמן של הפרויקט באמת פעיל בתהליך (אחרת בדיקות ה-TZ חסרות משמעות).
const expected = process.env.TZ;
if (!expected) throw new Error("TZ env var is not set for this vitest project");
const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone;
if (resolved !== expected) throw new Error(`TZ mismatch: expected ${expected}, got ${resolved}`);

/** אחסון-בזיכרון במקום localStorage של הדפדפן (environment=node). */
class MemoryStorage {
  private store = new Map<string, string>();
  get length() {
    return this.store.size;
  }
  clear() {
    this.store.clear();
  }
  getItem(key: string) {
    return this.store.has(key) ? this.store.get(key)! : null;
  }
  setItem(key: string, value: string) {
    this.store.set(key, String(value));
  }
  removeItem(key: string) {
    this.store.delete(key);
  }
  key(i: number) {
    return [...this.store.keys()][i] ?? null;
  }
}

beforeEach(() => {
  (globalThis as unknown as { localStorage: MemoryStorage }).localStorage = new MemoryStorage();
});
