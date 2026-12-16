// Shared chart helpers for the dashboard pages.
//
// Usage in an {ojs} cell:
//   import {fitPlot, barOptions} from "./charts.js"
//   fitPlot(Plot, (width, height) => ({...Plot options...}))
//   fitPlot(Plot, (width, height) => barOptions(Plot, rows, {x, y, ..., width, height}))
//
// fitPlot draws the chart at exactly the size of the card it sits in and
// redraws whenever that size changes. Plot is called here, not in the page,
// so Quarto's own dashboard autosizing (which rewrites literal Plot.plot({...})
// calls and then scales the SVG to fit) stays out of the way.
//
// On phones the dashboard stacks its cards and lets them grow to their
// content, so there is no card height to fill. There fitPlot uses a fixed
// PHONE_HEIGHT, and a chart may ask for more (e.g. one row per bar); the page
// scrolls instead of the card.

export const FONT_SIZE = 13;
export const PHONE = "(max-width: 575.98px)";  // bslib's stacked-layout breakpoint
export const PHONE_HEIGHT = 320;

const CHAR_W = FONT_SIZE * 0.55;  // average glyph width; Roboto/Lato run narrow

export const isPhone = () => matchMedia(PHONE).matches;

// Shorten `s` with an ellipsis so it fits in about `px` pixels.
export function truncate(s, px) {
  s = String(s);
  const max = Math.max(4, Math.floor(px / CHAR_W));
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}

export function fitPlot(Plot, options) {
  const box = document.createElement("div");
  box.className = "fit-plot";

  let last = "";
  let frame = 0;

  const draw = () => {
    frame = 0;
    if (!box.isConnected) return observer.disconnect();
    const phone = isPhone();
    const width = Math.floor(box.clientWidth);
    const height = phone ? PHONE_HEIGHT : Math.floor(box.clientHeight);
    if (width < 50 || height < 50) return;
    // On phones the box grows with the chart, so only its width is an input.
    const key = phone ? `${width}xphone` : `${width}x${height}`;
    if (key === last) return;
    last = key;

    const render = h => {
      const node = Plot.plot({
        style: {fontSize: `${FONT_SIZE}px`, background: "transparent"},
        ...options(width, h),
      });
      box.replaceChildren(node);
      return node;
    };

    // Legends are drawn above the SVG, outside Plot's `height`. Measure the
    // whole figure and give the plot only what is left.
    const node = render(height);
    if (phone) return;
    const extra = Math.ceil(node.getBoundingClientRect().height) - height;
    if (extra > 0) render(Math.max(120, height - extra));
  };

  const observer = new ResizeObserver(() => {
    if (!frame) frame = requestAnimationFrame(draw);
  });
  observer.observe(box);
  return box;
}

// Plot options for a bar chart with one bar per category, sized to
// `width` x `height`.
//   - Wide enough: vertical bars. Labels wrap onto several lines when every
//     word fits its bar, and are tilted 45 degrees otherwise.
//   - Narrow (phones, small cards): horizontal bars, so names read normally
//     down the left side. The chart then takes one row per bar.
//   rule: true for a 50% reference line, or a number for a custom baseline.
export function barOptions(Plot, rows, opts) {
  return opts.width < 500
    ? horizontalBars(Plot, rows, opts)
    : verticalBars(Plot, rows, opts);
}

const ruleValue = rule =>
  rule === true ? 0.5 : typeof rule === "number" ? rule : null;

const colorScale = colors =>
  ({domain: Object.keys(colors), range: Object.values(colors)});

const label = s => String(s).replace(/_/g, " ");

function verticalBars(Plot, rows, {x, y, yLabel, colors, rule = null, yMin,
                                   width, height}) {
  const lineH = FONT_SIZE * 1.2;
  const marginLeft = 60;
  const band = (width - marginLeft - 10) / Math.max(rows.length, 1);

  const names = rows.map(d => label(d[x]));
  // Break at spaces and after hyphens ("Combo-Control" -> "Combo-", "Control").
  const words = s => s.split(/\s+|(?<=-)/).filter(Boolean);
  const longestWord = Math.max(0, ...names.flatMap(words).map(w => w.length));
  const wrap = longestWord * CHAR_W <= band;

  let tickFormat, tickRotate = 0, marginBottom;
  if (wrap) {
    const lines = Math.max(1, ...names.map(s => words(s).length));
    tickFormat = s => words(label(s)).join("\n");
    marginBottom = lines * lineH + 14;
  } else {
    // A 45 degree label needs ~0.71 of its length vertically. Give labels at
    // most 45% of the height and shorten only those that still do not fit.
    const perChar = CHAR_W * 0.71;
    const maxChars = Math.max(4, Math.floor((height * 0.45 - 16) / perChar));
    const longest = Math.max(...names.map(s => s.length));
    marginBottom = Math.min(longest, maxChars) * perChar + 16;
    tickFormat = s => {
      s = label(s);
      return s.length > maxChars ? s.slice(0, maxChars - 1) + "…" : s;
    };
    tickRotate = -45;
  }

  const ruleY = ruleValue(rule);
  const yMax = Math.max(...rows.map(d => d[y]));

  return {
    width,
    height,
    marginLeft,
    marginBottom,
    x: {
      label: null,
      domain: rows.map(d => d[x]),
      tickFormat,
      tickRotate,
      tickPadding: 6,
    },
    y: {
      label: yLabel,
      labelArrow: "none",
      labelAnchor: "center",
      labelOffset: 46,
      ticks: Math.max(2, Math.floor(height / 60)),
      grid: true,
      domain: yMin === undefined ? undefined : [yMin, yMax],
    },
    color: colorScale(colors),
    marks: [
      Plot.barY(rows, {x, y, fill: x, tip: true}),
      ruleY == null ? null : Plot.ruleY([ruleY], {
        stroke: "gray", strokeDasharray: "4,4", strokeOpacity: 0.5,
      }),
    ],
  };
}

function horizontalBars(Plot, rows, {x, y, yLabel, colors, rule = null, yMin,
                                     width}) {
  const longest = Math.max(0, ...rows.map(d => label(d[x]).length));
  const marginLeft = Math.min(longest * CHAR_W + 14, width * 0.42);
  const marginBottom = 40;
  const ruleX = ruleValue(rule);
  const xMax = Math.max(...rows.map(d => d[y]));

  return {
    width,
    // One readable row per bar; the page scrolls if there are many.
    height: Math.max(140, rows.length * 26 + marginBottom + 10),
    marginLeft,
    marginRight: 16,
    marginBottom,
    y: {
      label: null,
      domain: rows.map(d => d[x]),
      tickFormat: s => truncate(label(s), marginLeft - 12),
      tickSize: 0,
      tickPadding: 6,
    },
    x: {
      label: yLabel,
      labelArrow: "none",
      labelAnchor: "center",
      ticks: Math.max(2, Math.floor((width - marginLeft) / 70)),
      grid: true,
      domain: yMin === undefined ? undefined : [yMin, xMax],
    },
    color: colorScale(colors),
    marks: [
      Plot.barX(rows, {y: x, x: y, fill: x, tip: true}),
      ruleX == null ? null : Plot.ruleX([ruleX], {
        stroke: "gray", strokeDasharray: "4,4", strokeOpacity: 0.5,
      }),
    ],
  };
}
