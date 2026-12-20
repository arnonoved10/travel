import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { deleteMyAccount } from "../app/cloud-sync/supabase-client";
import { readFileSync } from "node:fs";

function fakeSb(rpcError: { message: string } | null) {
  const rpc = vi.fn(async () => ({ data: null, error: rpcError }));
  const signOut = vi.fn(async () => ({ error: null }));
  return { sb: { rpc, auth: { signOut } } as unknown as SupabaseClient, rpc, signOut };
}

describe("מחיקת חשבון", () => {
  it("קוראת לפונקציית השרת ואז מנתקת מקומית", async () => {
    const { sb, rpc, signOut } = fakeSb(null);
    await deleteMyAccount(sb);
    expect(rpc).toHaveBeenCalledWith("dp_delete_my_account");
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
  });
  it("כשהשרת נכשל — זורקת ולא מנתקת", async () => {
    const { sb, signOut } = fakeSb({ message: "network" });
    await expect(deleteMyAccount(sb)).rejects.toThrow("network");
    expect(signOut).not.toHaveBeenCalled();
  });
  it("קובץ ההגדרה: הפונקציה מוחקת רק את המשתמש המחובר ולא פתוחה לאורחים", () => {
    const sql = readFileSync("supabase-setup.sql", "utf8");
    const fn = sql.slice(sql.indexOf("create or replace function public.dp_delete_my_account()"));
    expect(fn).toMatch(/security definer\s+set search_path = ''/);
    expect(fn).toMatch(/delete from auth\.users where id = uid;/);
    expect(fn).toMatch(/as \$\$[\s\S]*\$\$;/);
    expect(sql).toMatch(/revoke all on function public\.dp_delete_my_account\(\) from public, anon;/);
    // כל טבלה שקשורה למשתמש נמחקת יחד איתו
    expect(sql.match(/references auth\.users\(id\)(?! on delete cascade)/g)).toBeNull();
  });
});
