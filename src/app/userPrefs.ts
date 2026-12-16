import type { Session } from "@supabase/supabase-js";
import { supabase } from "../supabase";
import { applyTheme, parseTheme } from "./theme";
import { parseLang, setLang } from "./i18n";

/**
 * Language and look are kept on the user (user_metadata of the Supabase user: ui_lang, ui_theme), so they follow the user
 * to another browser and to the other apps on the same sign-in. The browser's own copy (local storage) still applies
 * before sign-in and when the profile cannot be written.
 */
export const PREFS_EVENT = "ui-prefs-changed";

/** Called once per signed-in user: what the profile holds replaces the browser's choice. */
export function applyUserPrefs(session: Session | null): void {
  const md = (session?.user.user_metadata ?? {}) as Record<string, unknown>;
  if (typeof md.ui_lang === "string") setLang(parseLang(md.ui_lang));
  if (typeof md.ui_theme === "string") applyTheme(parseTheme(md.ui_theme));
  window.dispatchEvent(new Event(PREFS_EVENT));
}

/** Writes one choice to the profile (merged into the existing metadata). A failure is silent: the choice still applies in this browser. */
export function saveUserPref(key: "ui_lang" | "ui_theme", value: string): void {
  void supabase.auth.getSession().then(({ data }) => {
    if (!data.session) return;
    return supabase.auth.updateUser({ data: { [key]: value } });
  }).catch(() => { /* the browser copy remains */ });
}
