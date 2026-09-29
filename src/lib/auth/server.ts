import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/schema";

export function authEnabled(): boolean {
  return process.env.PAPERLY_AUTH_ENABLED === "true";
}

export function requireAuthConfiguration(): void {
  if (process.env.NODE_ENV === "production" && !authEnabled()) {
    throw new Error("Production requires PAPERLY_AUTH_ENABLED=true");
  }
}

export async function createUserClient(customFetch?: typeof fetch): Promise<SupabaseClient<Database>> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("Supabase URL or publishable key is missing");
  const cookieStore = await cookies();
  return createServerClient<Database>(url, key, {
    cookies: {
      getAll() { return cookieStore.getAll(); },
      setAll(values) {
        try {
          values.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Server Components cannot write cookies; middleware refreshes sessions.
        }
      },
    },
    global: customFetch ? { fetch: customFetch } : undefined,
  });
}

export async function currentMember(): Promise<{ id: string; email: string | null } | null> {
  const client = await createUserClient();
  const { data, error } = await client.auth.getClaims();
  const id = data?.claims?.sub;
  if (error || !id) return null;
  const membership = await client.from("app_members")
    .select("active,password_set_at")
    .eq("user_id", id)
    .maybeSingle();
  if (membership.error || !membership.data?.active || !membership.data.password_set_at) return null;
  return { id, email: typeof data.claims.email === "string" ? data.claims.email : null };
}
