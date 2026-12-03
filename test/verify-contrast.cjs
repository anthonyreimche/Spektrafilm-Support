// Contrast keeps the scene's mid-grey where it is. Each stock's Contrast (Grade
// on black & white) warps log exposure about a pivot; the pivot is where
// mid-grey lands with the photo's other settings, so mid-grey prints the same
// at any contrast and only the tones either side spread or close up. Run on
// the stage's own GLSL (shader-rig.cjs).
const path = require("path");
const I = require(path.join(__dirname, ".build", "index.js"));
const { FILM_STOCKS } = require(path.join(__dirname, ".build", "stocks_data.generated.js"));
const { develop } = require(path.join(__dirname, "shader-rig.cjs"));

let fails = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) fails++;
};

const luma = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const GREY = 0.18;
// Mid-grey, then two stops either side of it.
const SCENES = [[GREY, GREY, GREY], [GREY * 4, GREY * 4, GREY * 4], [GREY / 4, GREY / 4, GREY / 4]];
const CONTRASTS = [0.5, 1, 2];

const stocks = ["kodak_portra_400", "kodak_vision3_250d", "kodak_tri_x_400", "kodak_ektachrome_100"]
  .map((id) => FILM_STOCKS.findIndex((s) => s.id === id));
const SETTINGS = {
  "at rest": {},
  "with the other settings moved": { sfExposure: 0.75, sfPrintExp: 1.3, sfCouplerAmt: 0.6, sfFiltM: 20, sfFiltY: -15 },
};

(async () => {
  check("the test stocks are bundled", stocks.every((k) => k >= 0), JSON.stringify(stocks));
  const jobs = [];
  for (const stock of stocks)
    for (const [name, settings] of Object.entries(SETTINGS))
      for (const sfContrast of CONTRASTS) jobs.push({ stock, name, settings: { ...settings, sfContrast }, scenes: SCENES });
  const results = await develop(I.buildStage(), I.buildAtlases(FILM_STOCKS), jobs);

  for (const stock of stocks) {
    const label = FILM_STOCKS[stock].name;
    for (const name of Object.keys(SETTINGS)) {
      const of = (c) => results[jobs.findIndex((j) => j.stock === stock && j.name === name && j.settings.sfContrast === c)];
      const [low, one, high] = CONTRASTS.map(of);
      const grey = [low, one, high].map((r) => luma(r[0]));
      const drift = Math.max(...grey.map((g) => Math.abs(g / grey[1] - 1)));
      check(
        `${label} ${name}: mid-grey prints the same at Contrast 0.5, 1 and 2`,
        grey.every(Number.isFinite) && grey[1] > 0 && drift < 0.01,
        grey.map((g) => g.toFixed(4)).join(" / "),
      );
      const spread = [low, one, high].map((r) => Math.log10(luma(r[1]) / luma(r[2])));
      check(
        `${label} ${name}: and two stops either side spread with contrast`,
        spread[0] < spread[1] && spread[1] < spread[2],
        spread.map((s) => s.toFixed(3)).join(" < "),
      );
    }
  }

  I.deactivate();
  console.log(fails ? `\n${fails} FAILURE(S)` : "\nALL CONTRAST CHECKS PASS");
  process.exit(fails ? 1 : 0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
