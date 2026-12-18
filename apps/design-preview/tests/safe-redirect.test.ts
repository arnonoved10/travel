import { describe, expect, it } from "vitest";
import { safeInternalPath } from "../app/safe-redirect";

/** כמו בדף ההתחברות: הערך מגיע מ-searchParams.get (כבר מפוענח פעם אחת). */
function fromQuery(rawQuery: string): string {
  return safeInternalPath(new URLSearchParams(rawQuery).get("next"));
}

describe("safeInternalPath (L1)", () => {
  it("keeps ordinary internal paths, including query and hash", () => {
    expect(safeInternalPath("/wallet")).toBe("/wallet");
    expect(safeInternalPath("/trips/abc?tab=plan#day-2")).toBe("/trips/abc?tab=plan#day-2");
    expect(fromQuery("next=%2Fbookings%2Fnew")).toBe("/bookings/new");
  });

  it("falls back to / for missing or non-string values", () => {
    expect(safeInternalPath(null)).toBe("/");
    expect(safeInternalPath(undefined)).toBe("/");
    expect(safeInternalPath("")).toBe("/");
    expect(safeInternalPath(42)).toBe("/");
  });

  it("rejects absolute and protocol-relative URLs", () => {
    expect(safeInternalPath("https://evil.example")).toBe("/");
    expect(safeInternalPath("//evil.example")).toBe("/");
    expect(safeInternalPath("/\\evil.example")).toBe("/");
    expect(safeInternalPath("javascript:alert(1)")).toBe("/");
    expect(safeInternalPath("evil.example")).toBe("/");
  });

  it("rejects the tab / newline bypass from the review (/%09/evil.com)", () => {
    expect(fromQuery("next=/%09/evil.example/login")).toBe("/");
    expect(fromQuery("next=/%0a/evil.example")).toBe("/");
    expect(fromQuery("next=/%0d/evil.example")).toBe("/");
    expect(safeInternalPath("/\t/evil.example")).toBe("/");
  });

  it("rejects double-encoded control characters and slashes", () => {
    expect(fromQuery("next=/%2509/evil.example")).toBe("/");
    expect(fromQuery("next=/%252F/evil.example")).toBe("/");
    expect(fromQuery("next=%2F%2Fevil.example")).toBe("/");
  });

  it("rejects spaces and malformed percent-encoding", () => {
    expect(safeInternalPath("/ /evil.example")).toBe("/");
    expect(safeInternalPath("/%E0%A4%A")).toBe("/");
  });
});
