import { createClient } from "@supabase/supabase-js";

// Trim defensively — leading/trailing whitespace in .env values causes auth
// failures that are painful to debug.
const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

if (!url || !serviceRoleKey) {
  throw new Error(
    "Missing Supabase env vars. Check .env.local has NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY set.",
  );
}

// Server-only client. The service-role key bypasses Row-Level Security,
// so this MUST NEVER be imported from a Client Component or shipped to the browser.
export const supabaseAdmin = createClient(url, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});
