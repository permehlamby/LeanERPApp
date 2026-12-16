import { useEffect, useState } from "react";
import { THEMES, THEME_LABEL, applyTheme, loadTheme, type Theme } from "./theme";
import { PREFS_EVENT, saveUserPref } from "./userPrefs";

/** The "Udseende" choice of the header: Neutral, Fiori-inspired or F&O-inspired. Kept on the user. */
export function ThemeSwitch() {
  const [theme, setTheme] = useState<Theme>(() => loadTheme());
  useEffect(() => {
    const sync = () => setTheme(loadTheme());
    window.addEventListener(PREFS_EVENT, sync);
    return () => window.removeEventListener(PREFS_EVENT, sync);
  }, []);
  return (
    <label className="small">
      Udseende{" "}
      <select value={theme} aria-label="Udseende" onChange={(e) => { const t = e.target.value as Theme; setTheme(t); applyTheme(t); saveUserPref("ui_theme", t); }}>
        {THEMES.map((t) => <option key={t} value={t}>{THEME_LABEL[t]}</option>)}
      </select>
    </label>
  );
}
