import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { supabaseConfig } from "./config";
import type { Database } from "./database";
import { supabaseServerFetch } from "./fetch";

export async function createSupabaseServerClient() {
  const config = supabaseConfig();
  if (!config) return null;

  const jar = await cookies();
  return createServerClient<Database>(config.url, config.key, {
    global: { fetch: supabaseServerFetch },
    cookies: {
      getAll: () => jar.getAll(),
      setAll(values) {
        try {
          for (const { name, value, options } of values) jar.set(name, value, options);
        } catch {
          // Server Components mengandalkan middleware untuk memperbarui cookie sesi.
        }
      },
    },
  });
}
