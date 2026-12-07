import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_APP_SUPABASE_URL;
const key = import.meta.env.VITE_APP_SUPABASE_ANON_KEY;

/** The app's OWN Supabase project: login and journal batches. Never the core's database. */
export const supabase = createClient(url || "http://missing-config.invalid", key || "missing-config");
export const supabaseConfigured = Boolean(url && key);
