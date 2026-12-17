import { existsSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { __testing, canGoBackInApp, notePathChange, notePopState, parentRoute } from "../app/nav-history";
import { buildPlaceShareText, buildTripShareText, shareOrCopy } from "../app/share-link";

const APP_DIR = join(__dirname, "..", "app");

/** כל נתיבי-הדפים באפליקציה, עם [param] → "x". */
function pageRoutes(dir = APP_DIR): string[] {
  const routes: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) routes.push(...pageRoutes(full));
    else if (name === "page.tsx") {
      const rel = relative(APP_DIR, dir).split(sep).filter(Boolean).map((s) => (s.startsWith("[") ? "x" : s));
      routes.push(`/${rel.join("/")}`);
    }
  }
  return routes;
}

function hasPage(route: string): boolean {
  if (route === "/") return existsSync(join(APP_DIR, "page.tsx"));
  const segs = route.split("/").filter(Boolean);
  // מקטע "x" מייצג [param] — מחפשים תיקייה דינמית כלשהי באותה רמה
  let dir = APP_DIR;
  for (const seg of segs) {
    const direct = join(dir, seg);
    if (seg !== "x" && existsSync(direct)) dir = direct;
    else {
      const dyn = readdirSync(dir).find((n) => n.startsWith("["));
      if (!dyn) return false;
      dir = join(dir, dyn);
    }
  }
  return existsSync(join(dir, "page.tsx"));
}

describe("parentRoute", () => {
  it("drops the last segment", () => {
    expect(parentRoute("/trips/abc/plan")).toBe("/trips/abc");
    expect(parentRoute("/bookings/new")).toBe("/bookings");
    expect(parentRoute("/packing")).toBe("/");
    expect(parentRoute("/")).toBe("/");
  });

  it("skips intermediate segments without a page", () => {
    expect(parentRoute("/map/place/stop-1")).toBe("/map");
    expect(parentRoute("/activities/a1")).toBe("/");
    expect(parentRoute("/wallet/expense/new")).toBe("/wallet");
  });

  it("never resolves to a route without a page, for every page in app/", () => {
    for (const route of pageRoutes()) {
      const parent = parentRoute(route);
      expect(hasPage(parent), `${route} → ${parent}`).toBe(true);
    }
  });

  it("ROUTES_WITHOUT_PAGE really have no page", () => {
    for (const r of __testing.ROUTES_WITHOUT_PAGE) expect(hasPage(r), r).toBe(false);
  });
});

/** דפדפן מדומה: רשימת רשומות + אינדקס, ומחבר את nav-history כמו NavigationEntryRecorder. */
class FakeBrowser {
  entries: string[] = [];
  at = 0;
  leftApp = false;
  constructor(entry: string, foreignBefore = 0) {
    // רשומות "זרות" לפני הכניסה (אתר אחר / about:blank) — back אליהן = יציאה מהאפליקציה
    this.entries = [...Array.from({ length: foreignBefore }, () => "about:blank"), entry];
    this.at = this.entries.length - 1;
    this.firstAppIndex = this.at;
    notePathChange(entry, this.entries.length);
  }
  firstAppIndex: number;
  get path() {
    return this.entries[this.at]!;
  }
  push(path: string) {
    this.entries = [...this.entries.slice(0, this.at + 1), path];
    this.at += 1;
    notePathChange(path, this.entries.length);
  }
  replace(path: string) {
    this.entries[this.at] = path;
    notePathChange(path, this.entries.length);
  }
  browserBack() {
    if (this.at === 0) return;
    this.at -= 1;
    if (this.at < this.firstAppIndex) {
      this.leftApp = true;
      return;
    }
    notePopState();
    notePathChange(this.path, this.entries.length);
  }
  browserForward() {
    if (this.at >= this.entries.length - 1) return;
    this.at += 1;
    notePopState();
    notePathChange(this.path, this.entries.length);
  }
  /** בדיוק הלוגיקה של useSafeBack */
  safeBack() {
    if (canGoBackInApp()) this.browserBack();
    else this.replace(parentRoute(this.path));
  }
}

describe("safe back navigation (simulated browser history)", () => {
  afterEach(() => __testing.reset());

  it("deep link → back → back reaches '/' without looping or leaving the app", () => {
    const b = new FakeBrowser("/bookings/5", 1);
    b.safeBack();
    expect(b.path).toBe("/bookings");
    b.safeBack();
    expect(b.path).toBe("/");
    expect(b.leftApp).toBe(false);
    expect(b.entries.length).toBe(2); // replace — ההיסטוריה לא גדלה
  });

  it("uses real back after in-app navigation", () => {
    const b = new FakeBrowser("/", 1);
    b.push("/trips");
    b.push("/trips/t1");
    b.safeBack();
    expect(b.path).toBe("/trips");
    b.safeBack();
    expect(b.path).toBe("/");
    expect(b.leftApp).toBe(false);
  });

  it("entry replaced, then push+back: does not back out of the app from the replaced entry", () => {
    const b = new FakeBrowser("/a/b", 1);
    b.safeBack(); // replace → /a
    b.push("/a/c");
    b.safeBack(); // back → /a
    expect(b.path).toBe("/a");
    b.safeBack(); // must not leave the app
    expect(b.leftApp).toBe(false);
    expect(b.path).toBe("/");
  });

  it("never leaves the app over random action sequences", () => {
    const paths = ["/", "/trips", "/trips/t1", "/trips/t1/plan", "/bookings", "/bookings/5", "/map", "/map/place/s1"];
    let seed = 42;
    const rand = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % n;
    };
    for (let run = 0; run < 3000; run++) {
      __testing.reset();
      const b = new FakeBrowser(paths[rand(paths.length)]!, rand(3));
      for (let step = 0; step < 40 && !b.leftApp; step++) {
        const action = rand(5);
        if (action === 0) b.push(paths[rand(paths.length)]!);
        else if (action === 1) b.replace(paths[rand(paths.length)]!);
        else if (action === 2 && b.at > b.firstAppIndex) b.browserBack();
        else if (action === 3) b.browserForward();
        else b.safeBack();
      }
      expect(b.leftApp, `run ${run}`).toBe(false);
    }
  });
});

describe("shareOrCopy", () => {
  const data = { title: "t", text: "hello" };

  it("uses navigator.share when available", async () => {
    let shared: ShareData | undefined;
    expect(await shareOrCopy(data, { share: async (d?: ShareData) => void (shared = d), clipboard: undefined as never })).toBe("shared");
    // לא משתפים קישור לאפליקציה — הנתונים מקומיים למכשיר
    expect(shared).toEqual({ title: "t", text: "hello" });
  });

  it("treats AbortError as a user cancel (no fallback)", async () => {
    let copied = false;
    const nav = {
      share: async () => {
        throw Object.assign(new Error("cancel"), { name: "AbortError" });
      },
      clipboard: { writeText: async () => void (copied = true) } as unknown as Clipboard,
    };
    expect(await shareOrCopy(data, nav)).toBe("cancelled");
    expect(copied).toBe(false);
  });

  it("falls back to clipboard when share is unavailable or not allowed", async () => {
    let text = "";
    const clipboard = { writeText: async (t: string) => void (text = t) } as unknown as Clipboard;
    expect(await shareOrCopy(data, { share: undefined as never, clipboard })).toBe("copied");
    expect(text).toBe("hello");
    const notAllowed = async () => {
      throw Object.assign(new Error("denied"), { name: "NotAllowedError" });
    };
    expect(await shareOrCopy(data, { share: notAllowed, clipboard })).toBe("copied");
  });

  it("never throws when clipboard permission is denied", async () => {
    const clipboard = {
      writeText: async () => {
        throw Object.assign(new Error("denied"), { name: "NotAllowedError" });
      },
    } as unknown as Clipboard;
    expect(await shareOrCopy(data, { share: undefined as never, clipboard })).toBe("failed");
    expect(await shareOrCopy(data, undefined)).toBe("failed");
  });
});

describe("share text builders (no app URLs)", () => {
  it("trip summary: name, dates, destinations, stops in date order", () => {
    const text = buildTripShareText({ name: "יפן", startDate: "2026-04-01", endDate: "2026-04-10" }, [
      { city: "קיוטו", startDate: "2026-04-05", endDate: "2026-04-10", hotel: "Hotel K" },
      { city: "טוקיו", startDate: "2026-04-01", endDate: "2026-04-05" },
    ]);
    expect(text).toBe(["הטיול שלי: יפן", "01.04.2026 – 10.04.2026", "יעדים: טוקיו, קיוטו", "", "המסלול:", "• 01.04.2026 – 05.04.2026 — טוקיו", "• 05.04.2026 – 10.04.2026 — קיוטו (מלון: Hotel K)"].join("\n"));
    expect(text).not.toContain("localhost");
    expect(text).not.toMatch(/\/trips\//);
  });

  it("place summary links to OpenStreetMap coordinates when known", () => {
    const text = buildPlaceShareText({ city: "קיוטו", startDate: "2026-04-05", endDate: "2026-04-10", hotel: "Hotel K", lat: 35.0116, lon: 135.7681 }, "יפן");
    expect(text).toContain("קיוטו, יפן");
    expect(text).toContain("מלון: Hotel K");
    expect(text).toContain("https://www.openstreetmap.org/?mlat=35.0116&mlon=135.7681");
    expect(text).not.toContain("/map/place/");
  });

  it("place summary falls back to an OSM search without coordinates", () => {
    expect(buildPlaceShareText({ city: "Rome", startDate: "", endDate: "" }, "Italy")).toBe("Rome, Italy\nבמפה: https://www.openstreetmap.org/search?query=Rome%2C%20Italy");
  });
});
