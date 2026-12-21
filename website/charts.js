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

  let last = "", before = "", lastAt = 0;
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
    // Back to the size before last within moments: the redraw itself is
    // resizing the box (e.g. a scrollbar coming and going). Stop the loop.
    const now = performance.now();
    if (key === before && now - lastAt < 500) return;
    before = last;
    last = key;
    lastAt = now;

    const render = h => {
      const node = Plot.plot({
        style: {fontSize: `${FONT_SIZE}px`, background: "transparent"},
        ...options(width, h),
      });
      // Swap only the chart, so extras added to the box (card preview) stay.
      if (box.plotNode?.isConnected) box.plotNode.replaceWith(node);
      else box.prepend(node);
      box.plotNode = node;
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

// withCardPreview(box, panel) feeds a fitPlot chart's hover into a card
// preview panel: panel.show(datum) while the pointer is on a dot, and
// panel.show(null) (back to the panel's default card) when it leaves. Plot fires
// a bubbling "input" event with the hovered datum as the figure's value.
export function withCardPreview(box, panel) {
  box.addEventListener("input", e => panel.show(e.target.value ?? null));
  box.addEventListener("pointerleave", () => panel.show(null));
  return box;
}

// cardPreview({fallback, info, hint}) is a card preview panel: the card's
// image (datum.image_src) with info(datum) below it. panel.show(datum) shows a
// card (e.g. on hover); panel.show(null) goes back to fallback() (e.g. the
// selected card), or the hint when that is null too. Hover updates the DOM
// directly, so charts are not redrawn while the mouse moves. Styles:
// .card-preview in custom.scss.
export function cardPreview({fallback = () => null, info = d => d.card_name, hint = ""} = {}) {
  const img = el("img", {alt: ""});
  // The holder takes the height the text leaves free; the image fits inside it
  // at its own shape, so the rounded corners sit on the card itself.
  const holder = el("div", {className: "card-preview-img"}, img);
  const text = el("div", {className: "card-preview-info"});
  const hintEl = el("p", {className: "text-muted card-preview-hint"}, hint);
  const panel = el("div", {className: "card-preview"}, holder, text, hintEl);

  let current;
  panel.show = d => {
    d = d ?? fallback();
    if (d === current) return;
    current = d;
    hintEl.style.display = d ? "none" : "";
    holder.style.display = d?.image_src ? "" : "none";
    if (d?.image_src && img.getAttribute("src") !== d.image_src) img.src = d.image_src;
    img.alt = d?.card_name ?? "";
    const body = d ? info(d) : null;
    text.replaceChildren(...(body == null ? [] : [].concat(body)));
  };
  panel.show(null);
  return panel;
}

// onPick(box, pick) calls pick(datum) when a fitPlot chart is clicked: the
// datum of the dot under the pointer (Plot's tip), or null on empty space.
export function onPick(box, pick) {
  box.style.cursor = "pointer";
  box.addEventListener("click", () => pick(box.plotNode?.value ?? null));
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
      Plot.barY(rows, {x, y, fill: x, tip: {format: {fill: false}}}),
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
      Plot.barX(rows, {y: x, x: y, fill: x, tip: {format: {fill: false}}}),
      ruleX == null ? null : Plot.ruleX([ruleX], {
        stroke: "gray", strokeDasharray: "4,4", strokeOpacity: 0.5,
      }),
    ],
  };
}

// ---- Tables ------------------------------------------------------------------
// dataTable(Inputs, rows, tableOptions, phone) draws Inputs.table(rows,
// tableOptions) on wider screens. On phones it draws one small card per row
// instead, so nothing scrolls sideways:
//
//   Card name                              <- phone.title
//   Win 56.2%   Games 85   Play rate 40%   <- phone.keys
//   ▸ More                                 <- every other column
//
// It reuses the table's header and format options, so labels and colours match.
// phone options (all optional):
//   title     column name or d => text; default the first column
//   subtitle  column name or d => text, shown small next to the title
//   keys      columns for the summary line; default the next three
//   tableStyle  styles applied to the table only (not the phone cards)
//   onClick   d => ..., called with a row's datum when the row is clicked
//   onHover   d => ..., called with a row's datum on hover, and null on leave
//   highlight d => boolean; the first matching row is highlighted and
//             scrolled into view (the table keeps all its rows)
// A sort dropdown replaces the clickable headers, and rows come PHONE_PAGE at a
// time behind a "Show more" button.

const PHONE_PAGE = 20;

export function dataTable(Inputs, rows, options = {}, phone = {}) {
  if (isPhone()) return rowCards(rows, options, phone);
  const {onClick, onHover, highlight} = phone;
  if (!onClick && !onHover && !highlight) {
    const table = Inputs.table(rows, options);
    Object.assign(table.style, phone.tableStyle ?? {});
    return table;
  }

  // Inputs.table has no row events, so the first column's cell carries the
  // row's index (data-row) and the table listens for clicks and hovers.
  const columns = options.columns ?? Object.keys(rows[0] ?? {});
  const first = columns[0], fmt = options.format?.[first];
  const format = {...options.format, [first]: (x, i, data) => {
    const v = fmt ? fmt(x, i, data) : x;
    return el("span", {dataset: {row: i}}, v instanceof Node ? v : String(v ?? "—"));
  }};
  const table = Inputs.table(rows, {...options, format});
  Object.assign(table.style, phone.tableStyle ?? {});
  table.classList.add("table-rows-clickable");

  if (highlight) highlightRow(table, rows.findIndex(highlight));

  const rowOf = e => {
    const tag = e.target.closest?.("tbody tr")?.querySelector("[data-row]");
    return tag ? rows[+tag.dataset.row] : null;
  };
  if (onClick) table.addEventListener("click", e => {
    if (e.target.closest("input")) return;   // the selection checkboxes
    const d = rowOf(e);
    if (d) onClick(d);
  });
  if (onHover) {
    let last = null;
    table.addEventListener("pointerover", e => {
      const d = rowOf(e);
      if (d !== last) onHover(last = d);
    });
    table.addEventListener("pointerleave", () => onHover(last = null));
  }
  return table;
}

// Highlights the table row for rows[index] and scrolls it into view.
// Inputs.table only builds rows as you scroll (it listens for "scroll" on the
// form), so fire scroll events until the row exists, then scroll to it once
// the table is on the page.
function highlightRow(table, index) {
  if (index < 0) return;
  const find = () => table.querySelector(`[data-row="${index}"]`)?.closest("tr");
  let tr = find();
  for (let k = 0; !tr && k < 200; k++) {
    table.dispatchEvent(new Event("scroll"));
    tr = find();
  }
  if (!tr) return;
  tr.classList.add("row-highlight");
  table.scrollTop = 0;

  const scroll = (tries = 0) => {
    if (!table.isConnected || !table.clientHeight) {
      if (tries < 50) requestAnimationFrame(() => scroll(tries + 1));
      return;
    }
    // The table form is the scroll box; centre the row in it.
    const box = table.getBoundingClientRect(), r = tr.getBoundingClientRect();
    table.scrollTop += r.top - box.top - (table.clientHeight - r.height) / 2;
  };
  requestAnimationFrame(() => scroll());
}

function el(tag, {dataset, ...props} = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  if (dataset) Object.assign(node.dataset, dataset);
  node.append(...children.filter(c => c != null));
  return node;
}

const accessor = f => f == null ? null : typeof f === "function" ? f : d => d[f];

// Nulls last whichever way the column is sorted.
const compareBy = (col, desc) => (a, b) => {
  const x = a[col], y = b[col];
  if (x == null || y == null) return (x == null) - (y == null);
  return (x < y ? -1 : x > y ? 1 : 0) * (desc ? -1 : 1);
};

function rowCards(rows, {columns, header = {}, format = {}, sort, reverse}, phone) {
  columns = columns ?? Object.keys(rows[0] ?? {});
  const title = phone.title ?? columns[0];
  const keys = phone.keys ?? columns.filter(c => c !== title).slice(0, 3);
  const titleOf = accessor(title), subtitleOf = accessor(phone.subtitle);
  const shown = new Set([title, phone.subtitle, ...keys]);
  const rest = columns.filter(c => !shown.has(c));

  const name = c => header[c] ?? String(c).replace(/_/g, " ");
  const value = (c, d, i) => {
    const v = format[c] ? format[c](d[c], i, rows) : d[c];
    if (v instanceof Node) return v;
    if (v == null || v === "" || Number.isNaN(v)) return "—";
    return typeof v === "number" ? v.toLocaleString(undefined, {maximumFractionDigits: 2}) : String(v);
  };
  const field = (c, d, i) => el("span", {className: "row-card-field"},
    el("span", {className: "row-card-label"}, name(c)), " ", value(c, d, i));

  const card = (d, i) => el("div", {
      className: "row-card" + (phone.onClick ? " row-card-clickable" : ""),
      // Not when opening "More".
      onclick: phone.onClick ? e => { if (!e.target.closest("details")) phone.onClick(d); } : null,
    },
    el("div", {className: "row-card-title"}, String(titleOf(d) ?? "—"),
      subtitleOf ? el("span", {className: "row-card-sub"}, String(subtitleOf(d) ?? "")) : null),
    keys.length ? el("div", {className: "row-card-keys"}, ...keys.map(c => field(c, d, i))) : null,
    rest.length ? el("details", {},
      el("summary", {}, "More"),
      el("div", {className: "row-card-rest"}, ...rest.map(c => field(c, d, i)))) : null
  );

  // Sort controls: a column picker and a direction button.
  let sortCol = sort ?? "", desc = !!reverse, limit = PHONE_PAGE;
  const picker = el("select", {className: "form-select form-select-sm"},
    el("option", {value: ""}, "Default order"),
    ...columns.map(c => el("option", {value: c, selected: c === sortCol}, name(c))));
  const direction = el("button", {type: "button", className: "btn btn-sm btn-outline-secondary"});
  const list = el("div", {className: "row-card-list"});
  const more = el("button", {type: "button", className: "btn btn-sm btn-outline-secondary row-card-more"});

  const render = () => {
    direction.textContent = desc ? "↓ High first" : "↑ Low first";
    direction.disabled = !sortCol;
    const sorted = sortCol ? [...rows].sort(compareBy(sortCol, desc)) : rows;
    list.replaceChildren(...sorted.slice(0, limit).map(card));
    more.hidden = sorted.length <= limit;
    more.textContent = `Show more (${sorted.length - limit} left)`;
  };

  picker.onchange = () => {
    sortCol = picker.value;
    // Numbers read best high to low, names A to Z.
    const sample = rows.find(d => d[sortCol] != null)?.[sortCol];
    desc = typeof sample === "number";
    limit = PHONE_PAGE;
    render();
  };
  direction.onclick = () => { desc = !desc; render(); };
  more.onclick = () => { limit += PHONE_PAGE; render(); };
  render();

  if (rows.length === 0) return el("p", {className: "text-muted"}, "No rows match the current filters.");
  return el("div", {className: "row-cards"},
    rows.length > 1 ? el("div", {className: "row-card-sort"}, el("span", {}, "Sort"), picker, direction) : null,
    list, more);
}
