// Entry point of the Edge Function. The logic is in handler.js; this file only reads the environment and serves it.
// Supabase sets both values itself: the service key never leaves Supabase.
import { handle } from "./handler.js";

Deno.serve((request) =>
  handle(request, {
    supabaseUrl: Deno.env.get("SUPABASE_URL") ?? "",
    serviceKey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
  }),
);
