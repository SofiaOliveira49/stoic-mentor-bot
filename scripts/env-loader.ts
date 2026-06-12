// Side-effect-only module: loads .env.local (plus .env, etc) the same way
// Next.js does at runtime. Imported FIRST in any script that depends on env
// vars, so that subsequent imports (e.g. ../src/lib/supabase) see a fully
// populated process.env.
import { loadEnvConfig } from "@next/env";
loadEnvConfig(process.cwd());
