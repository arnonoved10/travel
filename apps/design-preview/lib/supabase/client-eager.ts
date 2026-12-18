import { createBrowserClient } from "@supabase/ssr";
import { getSupabasePublishableKey, getSupabaseUrl } from "./env";

// לשימוש במסכי ההתחברות וההרשמה בלבד — שם צריך את הלקוח מיד.
// בשאר האפליקציה: loadSupabaseBrowserClient מ-./client (טעינה לפי דרישה).
export function createSupabaseBrowserClient() {
  return createBrowserClient(getSupabaseUrl(), getSupabasePublishableKey());
}
