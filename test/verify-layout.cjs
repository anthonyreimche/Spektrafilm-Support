// The panel lines up with core's panels in the same dock and in a mask card:
// labels fit core's 80px label column at both text sizes, the dock body uses
// core's 12px inset, and a mask's copy sits straight in the card the Masking
// panel draws, as the Basic card beside it does. Also: the README points at
// the controls by the names the app shows.
const fs = require("fs");
const path = require("path");
const { FILM, Slider, ui, rig, findAll } = require(path.join(__dirname, "rig.cjs"));
const { FILM_STOCKS } = require(path.join(__dirname, ".build", "stocks_data.generated.js"));

let fails = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) fails++;
};

const STOCK = `${FILM}.sfStock`;
const kindIndex = (kind) => FILM_STOCKS.findIndex((s) => s.kind === kind);

// Afacad's advance widths for printable ASCII, from public/fonts/afacad in the
// core checkout (1440 units per em). Core sets slider labels in it at 11px, 13px
// with Larger text, and its @font-face scales it by 120%.
const GLYPHS = " !\"#$%&'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~";
const ADVANCES = [300, 480, 540, 750, 750, 1080, 800, 270, 480, 480, 600, 750, 270, 360, 270, 480, 750, 750, 750, 750, 750, 750, 750, 750, 750, 750, 480, 480, 750, 750, 750, 480, 1260, 800, 750, 900, 960, 630, 600, 940, 800, 390, 540, 780, 600, 1080, 990, 1060, 720, 1060, 780, 660, 690, 800, 750, 1200, 870, 690, 660, 480, 480, 480, 750, 750, 720, 760, 760, 630, 760, 710, 450, 760, 720, 300, 300, 630, 300, 1120, 720, 740, 760, 760, 450, 510, 450, 720, 630, 1000, 600, 650, 530, 480, 480, 480, 750];
const UPM = 1440;
const LARGER_TEXT_PX = 13 * 1.2;
const LABEL_COLUMN = 80;
// Kerning and subpixel layout aren't modelled, so a label must clear the column
// with some room to spare.
const FIT = LABEL_COLUMN * 0.96;
const widthOf = (text, px) =>
  [...text].reduce((w, c) => {
    const i = GLYPHS.indexOf(c);
    return w + (i < 0 ? UPM : ADVANCES[i]);
  }, 0) / UPM * px;

// ── Slider labels fit core's label column ─────────────────────────────────────
{
  const views = {
    negative: rig({ [STOCK]: kindIndex("negative") }).render(),
    slide: rig({ [STOCK]: kindIndex("slide") }).render(),
    "black & white": rig({ [STOCK]: kindIndex("bw") }).render(),
    mask: rig({ [STOCK]: kindIndex("negative") }, {}).render(),
  };
  for (const [name, tree] of Object.entries(views)) {
    const labels = findAll(tree, (e) => e.type === Slider).map((e) => e.props.label);
    const wide = labels.filter((l) => widthOf(l, LARGER_TEXT_PX) > FIT);
    check(
      `the ${name} view's slider labels stay on one line with Larger text`,
      labels.length > 0 && wide.length === 0,
      wide.map((l) => `${l} ${widthOf(l, LARGER_TEXT_PX).toFixed(1)}px`).join(", "),
    );
  }
  const film = findAll(views.negative, (e) => e.type === Slider).filter((e) => e.props.key && !/^sf(Hal|Grain)/.test(e.props.key));
  check(
    "each film slider says what it does in its tooltip",
    film.length > 0 && film.every((e) => typeof e.props.title === "string" && e.props.title.length > 0),
    film.filter((e) => !e.props.title).map((e) => e.props.label).join(", "),
  );
}

// ── The dock body uses core's inset ──────────────────────────────────────────
{
  for (const [name, bag] of [["with a stock", { [STOCK]: kindIndex("negative") }], ["with no stock", {}]]) {
    const root = rig(bag).render();
    check(`the dock panel ${name} insets its body 12px, as core's panels do`, root?.type === ui.Stack && root.props.style?.padding === 12, JSON.stringify(root?.props.style));
  }
}

// ── A mask's copy sits straight in the mask card ─────────────────────────────
{
  const root = rig({ [STOCK]: kindIndex("negative") }, {}).render();
  check("a mask's copy adds no inset of its own: the card insets it", root?.type === ui.Stack && root.props.style === undefined, JSON.stringify(root?.props.style));
  check("its sliders sit in the card with no sub-section around them", findAll(root, (e) => e.type === ui.Section).length === 0);
  const group = findAll(root, (e) => e.type === ui.Stack && e.props.gap === 2)[0];
  const sliders = group?.children.filter((c) => c && c.type === Slider) ?? [];
  check("they are one Stack gap 2, as core's panels' are", sliders.length === 6, `${sliders.length} sliders`);
  check("under the stock picker, spaced as in the dock", root?.props.gap === 8 && root.children[0]?.type === ui.Field && root.children[1] === group);

  const none = rig({}, {}).render();
  check("with no stock on the photo the mask's copy has no inset of its own either", none?.props?.style === undefined, JSON.stringify(none?.props?.style));
}

// ── The README ───────────────────────────────────────────────────────────────
{
  const readme = fs.readFileSync(path.join(__dirname, "..", "README.md"), "utf8");
  check("the README names the panel as the app shows it", /\*\*Spektrafilm Support\*\* panel/.test(readme));
  check("the README points at the per-photo display-transform menu in Develop's bottom bar", /bottom bar/i.test(readme) && /display[- ]transform/i.test(readme));
  check(
    "and calls the Preferences setting the default for photos without their own pick",
    /Default display transform/.test(readme) && !/rendering transform\*\* \(Preferences ▸ Rendering\)/.test(readme),
  );
  check("the README calls the B&W grade slider Grade, as the panel labels it", !/Paper\s+Grade control/.test(readme));
}

console.log(fails ? `\n${fails} FAILURE(S)` : "\nALL LAYOUT CHECKS PASS");
process.exit(fails ? 1 : 0);
