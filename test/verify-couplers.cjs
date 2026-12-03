// Couplers changes the cross-talk between the film's layers, not how light the
// print is. The before-couplers curve is baked at the engine's default amount,
// which develops a neutral to its own density; at any other amount the stage
// inverts that amount's neutral shift, so mid-grey prints the same and only
// colours gain or lose saturation. Past about 1.5 most stocks' shift folds back
// on itself and the engine's own curve breaks down, and a grey scene never
// exposes the three layers quite equally, so at 2 the tone holds to a third of
// a stop rather than a few hundredths. Near each stock's fold the inverse
// amplifies the small exposure differences between the layers into a colour
// cast on every neutral, so the stage eases the amount off below the fold and
// neutrals hold their colour up to 2. Run on the stage's own GLSL (shader-rig.cjs).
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
const saturation = (c) => (Math.max(...c) - Math.min(...c)) / Math.max(...c, 1e-6);
const GREY = 0.18;
const NEUTRALS = [[GREY, GREY, GREY], [GREY * 4, GREY * 4, GREY * 4], [GREY / 4, GREY / 4, GREY / 4]];
// A muted red, green and blue around mid-grey.
const COLOURS = [[0.3, 0.12, 0.1], [0.1, 0.25, 0.1], [0.08, 0.12, 0.3]];
const AMOUNTS = [0, 0.5, 1, 1.5, 2];
// A value typed past the slider's low end is stored as typed.
const BELOW = -0.5;

const stocks = ["kodak_portra_400", "kodak_vision3_250d", "fujifilm_velvia_100", "kodak_ektachrome_100"]
  .map((id) => FILM_STOCKS.findIndex((s) => s.id === id));

// Neutrals from three stops under mid-grey to a white patch, and how far apart
// a print's channels sit, in stops.
const GREYS = [-3, -2, -1, 0, 1, 2, 2.3].map((k) => [GREY * 2 ** k, GREY * 2 ** k, GREY * 2 ** k]);
const cast = (c) => Math.log2(Math.max(...c) / Math.max(Math.min(...c), 1e-6));
const HIGH = [1, 1.6, 1.8, 2];
const CAST_LIMIT = 1 / 3;
const castStocks = FILM_STOCKS.map((s, k) => (s.kind === "bw" ? -1 : k)).filter((k) => k >= 0);

(async () => {
  check("the test stocks are bundled", stocks.every((k) => k >= 0), JSON.stringify(stocks));
  const jobs = [];
  for (const stock of stocks)
    for (const sfCouplerAmt of AMOUNTS)
      jobs.push({ stock, settings: { sfCouplerAmt }, scenes: [...NEUTRALS, ...COLOURS] });
  for (const stock of stocks) jobs.push({ stock, settings: { sfCouplerAmt: BELOW }, scenes: [...NEUTRALS, ...COLOURS] });
  const castJobs = [];
  for (const stock of castStocks)
    for (const sfCouplerAmt of HIGH)
      castJobs.push({ stock, settings: { sfCouplerAmt }, scenes: GREYS });
  const all = await develop(I.buildStage(), I.buildAtlases(FILM_STOCKS), [...jobs, ...castJobs]);
  const results = all.slice(0, jobs.length);
  const casts = all.slice(jobs.length);
  const of = (stock, amount) => results[jobs.findIndex((j) => j.stock === stock && j.settings.sfCouplerAmt === amount)];

  for (const stock of castStocks) {
    const at = (amount) => casts[castJobs.findIndex((j) => j.stock === stock && j.settings.sfCouplerAmt === amount)].map(cast);
    const base = at(1);
    const growth = HIGH.slice(1).map((a) => Math.max(...at(a).map((c, n) => c - base[n])));
    check(
      `${FILM_STOCKS[stock].name}: neutrals keep their colour up to Couplers 2`,
      growth.every((g) => Number.isFinite(g) && g < CAST_LIMIT),
      `cast growth at ${HIGH.slice(1).join(" / ")}: ${growth.map((g) => g.toFixed(2)).join(" / ")} stop`,
    );
  }

  for (const stock of stocks) {
    const label = FILM_STOCKS[stock].name;
    const runs = AMOUNTS.map((a) => of(stock, a));
    NEUTRALS.forEach((_, n) => {
      const tone = runs.map((r) => luma(r[n]));
      const at1 = tone[AMOUNTS.indexOf(1)];
      const stops = tone.map((t) => Math.log2(t / at1));
      // The default amount reads the baked curve, the others its live inverse, so
      // they differ by the tables' own sampling: well under a tenth of a stop.
      const drift = Math.max(...stops.slice(0, -1).map(Math.abs));
      check(
        `${label}: neutral ${n} prints the same tone at Couplers 0 to 1.5`,
        tone.every(Number.isFinite) && at1 > 0 && drift < 0.075,
        tone.map((t) => t.toFixed(4)).join(" / "),
      );
      check(
        `${label}: and holds to a third of a stop at 2`,
        Math.abs(stops[stops.length - 1]) < 1 / 3,
        `${stops[stops.length - 1].toFixed(3)} stop`,
      );
    });
    const below = of(stock, BELOW);
    const off = of(stock, 0);
    const apart = Math.max(...below.flatMap((c, n) => c.map((v, i) => Math.abs(v - off[n][i]))));
    check(`${label}: a negative Couplers value prints as 0`, apart === 0, `largest difference ${apart.toExponential(2)}`);
    const colourful = runs.map((r) => COLOURS.reduce((s, _, i) => s + saturation(r[NEUTRALS.length + i]), 0) / COLOURS.length);
    check(
      `${label}: colours grow more saturated as Couplers rises`,
      colourful.every((s, i) => i === 0 || s > colourful[i - 1]),
      colourful.map((s) => s.toFixed(3)).join(" < "),
    );
  }

  I.deactivate();
  console.log(fails ? `\n${fails} FAILURE(S)` : "\nALL COUPLER CHECKS PASS");
  process.exit(fails ? 1 : 0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
