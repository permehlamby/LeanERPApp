import { useEffect, useState } from "react";
import { LANGS, LANG_NATIVE, loadLang, setLang, type Lang } from "./i18n";
import { PREFS_EVENT, saveUserPref } from "./userPrefs";

/** The "Sprog" choice of the header: Dansk, English or Deutsch. Kept on the user. The label is translated with the page; the names of the languages are not. */
export function LangSwitch() {
  const [lang, setL] = useState<Lang>(() => loadLang());
  useEffect(() => {
    const sync = () => setL(loadLang());
    window.addEventListener(PREFS_EVENT, sync);
    return () => window.removeEventListener(PREFS_EVENT, sync);
  }, []);
  return (
    <label className="small">
      Sprog{" "}
      <select value={lang} aria-label="Sprog" data-no-i18n onChange={(e) => { const l = e.target.value as Lang; setL(l); setLang(l); saveUserPref("ui_lang", l); }}>
        {LANGS.map((l) => <option key={l} value={l}>{LANG_NATIVE[l]}</option>)}
      </select>
    </label>
  );
}
