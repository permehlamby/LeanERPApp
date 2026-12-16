import { DICT } from "./i18n-dict";

/**
 * Display language: Danish (the language the screens are written in), English or German.
 * The screens hold Danish texts; for English and German the rendered texts are replaced from DICT (Danish text -> translation)
 * in text nodes and in the placeholder, aria-label, title and alt attributes. A whole text is looked up first, otherwise the known
 * phrases inside it are replaced (long messages are built from fragments and values). Elements with data-no-i18n are left alone.
 * A switch back to Danish restores the original texts.
 */
export const LANGS = ["da", "en", "de"] as const;
export type Lang = (typeof LANGS)[number];
export const LANG_NATIVE: Record<Lang, string> = { da: "Dansk", en: "English", de: "Deutsch" };
export const LANG_KEY = "lang";
export const DEFAULT_LANG: Lang = "da";

export function parseLang(raw: string | null | undefined): Lang {
  return (LANGS as readonly string[]).includes(raw ?? "") ? (raw as Lang) : DEFAULT_LANG;
}
export function loadLang(storage: Pick<Storage, "getItem"> = localStorage): Lang {
  try { return parseLang(storage.getItem(LANG_KEY)); } catch { return DEFAULT_LANG; }
}

const ATTRS = ["placeholder", "aria-label", "title", "alt"] as const;
const collapse = (s: string) => s.replace(/\s+/g, " ").trim();

interface Table { exact: Map<string, string>; phrases: RegExp | null; byPhrase: Map<string, string> }
const tables = new Map<Lang, Table>();
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function tableFor(lang: Exclude<Lang, "da">): Table {
  let t = tables.get(lang);
  if (t) return t;
  const exact = new Map<string, string>();
  for (const [da, tr] of Object.entries(DICT)) { const v = tr[lang]; if (v) exact.set(collapse(da), v); }
  // A text that is built from a label in lower case ("Ny " + "salgsordre") still finds its translation.
  for (const [k, v] of [...exact]) {
    if (/^\p{Lu}\p{Ll}/u.test(k) && k.split(" ").length <= 3) {
      const lk = k[0].toLowerCase() + k.slice(1);
      if (!exact.has(lk)) exact.set(lk, lang === "en" && /^\p{Lu}\p{Ll}/u.test(v) ? v[0].toLowerCase() + v.slice(1) : v);
    }
  }
  const keys = [...exact.keys()].filter((k) => k.length >= 2 && exact.get(k) !== k).sort((a, b) => b.length - a.length);
  const part = (k: string) => `${/^\p{L}/u.test(k) ? "(?<!\\p{L})" : ""}${esc(k)}${/\p{L}$/u.test(k) ? "(?!\\p{L})" : ""}`;
  const phrases = keys.length ? new RegExp(keys.map(part).join("|"), "gu") : null;
  t = { exact, phrases, byPhrase: exact };
  tables.set(lang, t);
  return t;
}

/** The translation of one text, or the text itself when nothing in it is known. Leading and trailing white space is kept. */
export function translate(text: string, lang: Lang): string {
  if (lang === "da") return text;
  const core = collapse(text);
  if (!core) return text;
  const t = tableFor(lang);
  const lead = /^\s*/.exec(text)![0], trail = /\s*$/.exec(text)![0];
  const whole = t.exact.get(core);
  if (whole !== undefined) return lead + whole + trail;
  if (!t.phrases) return text;
  const replaced = text.replace(/\s+/g, " ").replace(t.phrases, (m) => t.exact.get(m) ?? m);
  return replaced;
}

let current: Lang = DEFAULT_LANG;
const textOrig = new WeakMap<Text, { orig: string; shown: string }>();
const attrOrig = new WeakMap<Element, Map<string, { orig: string; shown: string }>>();
let observer: MutationObserver | null = null;
const skip = (el: Element | null) => !!el?.closest("[data-no-i18n], script, style, textarea");

function doText(n: Text) {
  if (skip(n.parentElement)) return;
  const rec = textOrig.get(n);
  if (rec && n.data === rec.shown) { if (current === "da") { n.data = rec.orig; textOrig.delete(n); } return; }
  const orig = n.data;
  if (current === "da") { if (rec) textOrig.delete(n); return; }
  const shown = translate(orig, current);
  if (shown === orig) { textOrig.delete(n); return; }
  textOrig.set(n, { orig, shown });
  n.data = shown;
}
function doAttrs(el: Element) {
  if (skip(el)) return;
  for (const a of ATTRS) {
    const v = el.getAttribute(a);
    if (v === null) continue;
    let m = attrOrig.get(el);
    const rec = m?.get(a);
    if (rec && v === rec.shown) { if (current === "da") { el.setAttribute(a, rec.orig); m!.delete(a); } continue; }
    if (current === "da") { m?.delete(a); continue; }
    const shown = translate(v, current);
    if (shown === v) { m?.delete(a); continue; }
    if (!m) { m = new Map(); attrOrig.set(el, m); }
    m.set(a, { orig: v, shown });
    el.setAttribute(a, shown);
  }
}
function walk(root: Node) {
  if (root.nodeType === Node.TEXT_NODE) { doText(root as Text); return; }
  if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_NODE) return;
  if (root instanceof Element) doAttrs(root);
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let n = w.nextNode(); n; n = w.nextNode()) { if (n.nodeType === Node.TEXT_NODE) doText(n as Text); else doAttrs(n as Element); }
}

/** Apply the language to the whole page now and keep applying it to what React renders later. */
export function setLang(lang: Lang, storage: Pick<Storage, "setItem"> = localStorage): void {
  current = lang;
  document.documentElement.lang = lang;
  try { storage.setItem(LANG_KEY, lang); } catch { /* private mode: the language still applies for this visit */ }
  observer?.disconnect();
  walk(document.body);
  observer = new MutationObserver((muts) => {
    observer!.disconnect();
    for (const m of muts) {
      if (m.type === "characterData") doText(m.target as Text);
      else if (m.type === "attributes") doAttrs(m.target as Element);
      else m.addedNodes.forEach((n) => walk(n));
    }
    observe();
  });
  observe();
}
function observe() {
  observer?.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...ATTRS] });
}
export const currentLang = () => current;
