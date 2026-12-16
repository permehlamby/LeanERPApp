import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { loadLang, setLang } from "./app/i18n";
import "./styles.css";
import { applyTheme, loadTheme } from "./app/theme";

// before the first render, so the page does not flash in another look
applyTheme(loadTheme());
setLang(loadLang());

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
