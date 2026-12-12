// Spektrafilm Support in the interface's language (Safelight 3.2.11). Its text
// is keyed by the English: the panel reads it through api.i18n, and what it
// registers (the panel's title, the display transform) Safelight translates
// under the same keys. Every locale file translates every key the extension
// shows: the panel for every stock and with none, in the dock and in a mask,
// with its sections' Reset showing, and the getting-started view.
const fs = require("fs");
const path = require("path");
const { I, FILM, ui, rig, findAll, sliders } = require(path.join(__dirname, "rig.cjs"));
const { FILM_STOCKS } = require(path.join(__dirname, ".build", "stocks_data.generated.js"));

let fails = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) fails++;
};

const ROOT = path.join(__dirname, "..");
const LOCALES = path.join(ROOT, "locales");
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "safelight.json"), "utf8"));
const locale = (code) => JSON.parse(fs.readFileSync(path.join(LOCALES, `${code}.json`), "utf8"));
const placeholders = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");

const STOCK = `${FILM}.sfStock`;
// A value off its default in each section, so every section's Reset shows.
const MOVED = {
  [`${FILM}.sfExposure`]: 1,
  "spektrafilm-support.halation.sfHalAmount": 0.5,
  "spektrafilm-support.grain.sfGrainAmount": 0.5,
};

// ── The manifest ─────────────────────────────────────────────────────────────
{
  const files = fs.readdirSync(LOCALES).map((f) => f.replace(/\.json$/, "")).sort();
  const declared = [...(manifest.languages?.available ?? [])].sort();
  check("the manifest declares exactly the locale files it ships", JSON.stringify(declared) === JSON.stringify(files), `${declared} vs ${files}`);
  check("and needs the Safelight that reads them", manifest.minAppVersion === "3.2.11", manifest.minAppVersion);
}

// ── Every key it shows is in every locale file ───────────────────────────────
const keys = new Set([manifest.name]);
{
  const first = rig();
  keys.add(first.panel.title);
  for (const p of first.pipelines) {
    keys.add(p.name);
    if (p.description) keys.add(p.description);
  }
  const shown = [first];
  for (let i = 0; i < FILM_STOCKS.length; i++) {
    const dock = rig({ [STOCK]: i, ...MOVED });
    dock.render();
    const mask = rig({ [STOCK]: i }, MOVED);
    mask.render();
    shown.push(dock, mask);
  }
  const none = rig();
  none.render();
  const noneMask = rig({}, {});
  noneMask.render();
  shown.push(none, noneMask);
  for (const copied of [false, true]) {
    const r = rig();
    const React = { createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }), useState: () => [copied, () => undefined] };
    I.GettingStarted({ React, ui, t: r.t });
    shown.push(r);
  }
  for (const r of shown) for (const k of r.asked) keys.add(k);

  check("the getting-started view is among what was collected", keys.has("Copied ✓") && keys.has("Spektrafilm not set up"));
  check("every stock's description is among what was collected", FILM_STOCKS.every((s) => keys.has(s.description)));

  for (const code of manifest.languages.available) {
    const table = locale(code);
    const missing = [...keys].filter((k) => !(k in table));
    const unused = Object.keys(table).filter((k) => !keys.has(k));
    const wrong = [...keys].filter((k) => k in table && placeholders(table[k]) !== placeholders(k));
    check(`${code}.json translates every key the extension shows`, missing.length === 0, missing.join(" | "));
    check(`${code}.json has no unused keys`, unused.length === 0, unused.join(" | "));
    check(`${code}.json keeps each key's placeholders`, wrong.length === 0, wrong.join(" | "));
  }
}

// ── A real render in another language ────────────────────────────────────────
{
  const fr = locale("fr");
  const negative = FILM_STOCKS.findIndex((s) => s.kind === "negative");
  const tree = rig({ [STOCK]: negative, ...MOVED }, undefined, { messages: fr }).render();
  const labels = sliders(tree).map((s) => s.label);
  check("the sliders read in French", labels.includes(fr.Exposure) && labels.includes(fr.Couplers) && !labels.includes("Couplers"), labels.join(", "));
  const titles = findAll(tree, (e) => e.type === ui.Section).map((e) => e.props.title);
  check("so do the section titles", titles.includes(fr.Film) && titles.includes(fr.Halation), titles.join(", "));
  const select = findAll(tree, (e) => e.type === ui.Select)[0];
  check("and the picker's tooltip and groups", select?.props.title === fr[FILM_STOCKS[negative].description] && select.props.groups[0].items[0].label === fr["None (off)"]);

  const r = rig({ [STOCK]: negative, ...MOVED }, undefined, { messages: fr });
  r.render();
  const reset = findAll(r.render(), (e) => e.type === ui.Button)[0];
  reset.props.onClick();
  check("Undo's step names stay in English", r.commits.includes("Spektrafilm Support") && r.details.includes("Film reset"), `${r.commits} / ${r.details}`);
}

console.log(fails ? `\n${fails} FAILURE(S)` : "\nALL LANGUAGE CHECKS PASS");
process.exit(fails ? 1 : 0);
