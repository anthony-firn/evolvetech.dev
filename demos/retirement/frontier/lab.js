import { personalIndex, cpiIndex, annualRate, lineRates, metrics, monthIndex, addMonths, REBALANCE, portfolioHistory, windowReturns,
  spendingWindows, spendingRate } from "../lab-math.js";
import { quantile } from "../rvb-math.js";
import { Scatter, niceTicks } from "../scatter.js";
import { lineChart } from "../linechart.js";
import { rangeChart } from "../rangechart.js";

// [key, label, group]; the mortgage is fixed in dollars, every other line follows its own CPI category.
const LINES = [
  ["rent", "Rent", "Home"], ["mortgage", "Mortgage payment (fixed rate)", "Home"], ["property_tax", "Property tax", "Home"],
  ["home_insurance", "Home insurance", "Home"], ["home_upkeep", "Upkeep, furnishings, household help", "Home"],
  ["groceries", "Groceries", "Food"], ["dining", "Eating out", "Food"],
  ["energy", "Electricity and gas", "Utilities"], ["water_trash", "Water, sewer and trash", "Utilities"], ["phone_internet", "Phone and internet", "Utilities"],
  ["gasoline", "Gasoline", "Getting around"], ["car_insurance", "Car insurance", "Getting around"], ["car_upkeep", "Car repairs and fees", "Getting around"],
  ["car_purchase", "Buying cars", "Getting around"], ["travel", "Airfare and transit", "Getting around"],
  ["health_insurance", "Health insurance", "Health"], ["medical", "Doctors, dental and drugs", "Health"],
  ["clothing", "Clothing", "Everything else"], ["recreation", "Recreation, hobbies, trips", "Everything else"],
  ["personal_other", "Personal care and other", "Everything else"], ["everything", "Anything else (follows CPI-U)", "Everything else"],
];
// BLS Consumer Expenditure Survey 2025, reference person 65 or older ($/year from FRED CXU…LB0407M), per month.
// Excludes cash contributions and personal insurance/pensions. Vehicle insurance vs repairs and property tax vs upkeep
// are estimated splits of "other vehicle expenses" ($3,760) and owned-dwelling costs other than mortgage interest ($7,285).
const RETIREE = {
  rent: 297, mortgage: 155, property_tax: 267, home_insurance: 108, home_upkeep: 629, groceries: 451, dining: 235,
  energy: 212, water_trash: 75, phone_internet: 104, gasoline: 146, car_insurance: 158, car_upkeep: 155, car_purchase: 306,
  travel: 78, health_insurance: 451, medical: 215, clothing: 115, recreation: 365, personal_other: 280, everything: 0,
};
const owner = { rent: 0, mortgage: 0, property_tax: RETIREE.property_tax, home_insurance: RETIREE.home_insurance, home_upkeep: RETIREE.home_upkeep };
const PRESETS = {
  cpi: { label: "Average household (CPI-U)", lines: { everything: 4800 }, note: "Everything follows CPI-U, so your rate equals CPI-U." },
  retiree: { label: "Retiree 65+", lines: RETIREE, years: 15, note: "Average spending of households 65 and older (BLS, 2025). Mortgage interest is an average across owners with and without a loan." },
  renter: { label: "Retiree who rents", lines: { ...RETIREE, rent: 1060, mortgage: 0, property_tax: 0, home_insurance: 0, home_upkeep: 396 },
            note: "Example: the 65+ average with owners' housing costs moved into rent." },
  outright: { label: "Owns home outright", lines: { ...RETIREE, ...owner }, note: "Example: the 65+ average with no rent or mortgage." },
  mortgage: { label: "Paying a mortgage", lines: { ...RETIREE, ...owner, mortgage: 1200 }, years: 20,
              note: "Example: the 65+ average with a $1,200 fixed-rate payment and 20 years left." },
};
const RISKS = {
  drop: { label: "Worst drop", axis: "Worst drop after inflation", get: (m) => -m.worstDrop, fmt: (v) => Math.round(v * 100) + "%" },
  under: { label: "Time underwater", axis: "Longest time below a past high (years)", get: (m) => m.longestYears, fmt: (v) => v.toFixed(1) + " yrs" },
  vol: { label: "Volatility", axis: "Yearly swings after inflation", get: (m) => m.volatility, fmt: (v) => (v * 100).toFixed(0) + "%" },
};
const SLOT = (group) => (group === "Building block" ? 1 : group === "Classic mix" ? 2 : 3);
const STORE = "evolvetech.budget.v1";
const $ = (id) => document.getElementById(id);
const pct = (x, d = 1) => (x * 100).toFixed(d) + "%";
const pts = (x) => (x >= 0 ? "+" : "−") + Math.abs(x * 100).toFixed(2);
const money = (n) => "$" + Math.round(n).toLocaleString("en-US");

const REBALANCED = { 1: "rebalanced monthly", 3: "rebalanced quarterly", 6: "rebalanced twice a year", 12: "rebalanced yearly",
                     24: "rebalanced every 2 years", 0: "never rebalanced" };
const SHORT = { "60/40 stocks and Treasuries": "60/40", "Intermediate Treasuries": "Mid Treasuries", "Short Treasuries": "Short Treas.",
                "Long Treasuries": "Long Treas.", "Permanent portfolio": "Permanent", "T-bills (cash)": "T-bills", "Crisis-Hedged 12": "Crisis-Hedged" };
const PLAN_DEFAULTS = { every: 12, age: 65, planTo: 95, savings: 250000, spend: 100 };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthName = (m) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
const moneyShort = (v) => (v >= 10000 ? "$" + Math.round(v / 1000) + "k" : money(v));

const state = { lines: { ...RETIREE }, years: 15, prop13: false, preset: "retiree", start: 1988, risk: "drop", deflator: "you", drag: 0, selected: "F3",
                ...PLAN_DEFAULTS };
let DATA, CHANGES, END, scatter;
let HIST = { key: null, map: null }, PLAN = { key: null, map: null }, queued = false;

/** Redraw once per animation frame however many inputs fire. */
function schedule() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => { queued = false; update(); });
}

function budgetLines() {
  return LINES.map(([key]) => ({
    key, monthly: Number(state.lines[key]) || 0,
    ...(key === "mortgage" ? { fixed: true, yearsLeft: state.years } : {}),
    ...(key === "property_tax" && state.prop13 ? { cap: 0.02 } : {}),
  }));
}

function buildInputs() {
  const groups = new Map();
  for (const [key, label, group] of LINES) {
    if (!groups.has(group)) {
      const fs = document.createElement("fieldset"); const lg = document.createElement("legend"); lg.textContent = group;
      fs.append(lg); groups.set(group, fs); $("lines").append(fs);
    }
    const row = document.createElement("div"); row.className = "line-row";
    const lab = document.createElement("label"); lab.htmlFor = "in-" + key; lab.textContent = label;
    const note = document.createElement("small"); note.id = "rate-" + key; lab.append(note);
    const range = document.createElement("input"); range.type = "range"; range.min = 0; range.max = 3000; range.step = 5;
    range.setAttribute("aria-label", label + " slider");
    const amt = document.createElement("span"); amt.className = "amt";
    const num = document.createElement("input"); num.type = "number"; num.id = "in-" + key; num.min = 0; num.max = 100000; num.step = 5; num.inputMode = "numeric";
    amt.append("$", num);
    const set = (v, fromRange) => {
      state.lines[key] = Math.max(0, Math.min(100000, Number(v) || 0)); state.preset = null;
      if (fromRange) num.value = state.lines[key]; else range.value = Math.min(3000, state.lines[key]);
      markPreset(); schedule();
    };
    range.addEventListener("input", () => set(range.value, true));
    num.addEventListener("change", () => set(num.value, false));
    row.append(lab, range, amt); groups.get(group).append(row);
    row.dataset.key = key;
  }
}

function syncInputs() {
  for (const [key] of LINES) {
    const v = state.lines[key] || 0;
    $("in-" + key).value = v;
    $("in-" + key).closest(".line-row").querySelector("input[type=range]").value = Math.min(3000, v);
  }
  $("mortgage-years").value = state.years; $("mortgage-years-out").value = state.years;
  $("prop13").checked = state.prop13;
}

function markPreset() {
  document.querySelectorAll("#presets button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.preset === state.preset)));
  $("preset-note").textContent = state.preset ? PRESETS[state.preset].note : "Your own mix.";
}

function applyPreset(name) {
  const p = PRESETS[name];
  state.lines = Object.fromEntries(LINES.map(([k]) => [k, p.lines[k] || 0]));
  if (p.years) state.years = p.years;
  state.preset = name; syncInputs(); markPreset(); update();
}

function window_() {
  const startMonth = `${state.start}-01`, base = addMonths(startMonth, -1);
  return { startMonth, base, n: monthIndex(base, END) };
}

function update() {
  const lines = budgetLines();
  const total = lines.reduce((a, l) => a + l.monthly, 0);
  $("total").textContent = money(total) + " a month";
  const { startMonth, base, n } = window_();
  const first = DATA.categories_first_change;
  const you = total > 0 ? personalIndex(lines, CHANGES, first, base, n) : cpiIndex(CHANGES, first, base, n);
  const cpi = cpiIndex(CHANGES, first, base, n);
  const ry = annualRate(you), rc = annualRate(cpi);
  $("rate-sub").textContent = `Average yearly price change for your budget, ${state.start} to ${END.slice(0, 4)}.`;
  $("t-you").textContent = pct(ry, 2); $("t-cpi").textContent = pct(rc, 2); $("t-gap").textContent = pts(ry - rc);
  $("dollar-line").textContent = `What cost you $1.00 in ${state.start} costs ${money100(you[n])} now; at CPI-U it would be ${money100(cpi[n])}.`;
  $("to-explorer").href = `../?inflation=${((ry - rc) * 100).toFixed(1)}`;
  drawInflation(you, cpi, base);
  drivers(lines, total, base, n);
  frontier(you, cpi, startMonth, n);
  plan(you, cpi, startMonth, n, JSON.stringify(lines));
  if ($("remember").checked) save();
}

/** Each portfolio's fund returns from the start month (null when it starts later), cached per window. */
function histories(startMonth, n) {
  const key = `${startMonth}|${n}`;
  if (HIST.key !== key) HIST = { key, map: new Map(DATA.portfolios.map((p) => [p.name, portfolioHistory(DATA.funds, p.alloc, startMonth, n)])) };
  return HIST.map;
}

const money100 = (v) => "$" + v.toFixed(2);

function drivers(lines, total, base, n) {
  const rates = Object.fromEntries(lineRates(lines, CHANGES, DATA.categories_first_change, base, n).map((r) => [r.key, r.rate]));
  for (const [key] of LINES) $("rate-" + key).textContent = (key === "mortgage" ? "fixed: 0.0%" : (rates[key] >= 0 ? "+" : "") + pct(rates[key])) + " a year";
  const list = $("drivers"); list.replaceChildren();
  if (!total) return;
  const head = document.createElement("li"); head.className = "head";
  head.append("Biggest lines", Object.assign(document.createElement("span"), { textContent: "Share" }), Object.assign(document.createElement("span"), { textContent: "Prices/yr" }));
  list.append(head);
  lines.filter((l) => l.monthly > 0).sort((a, b) => b.monthly - a.monthly).slice(0, 6).forEach((l) => {
    const li = document.createElement("li");
    const label = LINES.find(([k]) => k === l.key)[1];
    const share = document.createElement("span"); share.textContent = pct(l.monthly / total, 0);
    const rate = document.createElement("span"); rate.textContent = l.fixed ? "0.0%" : (l.cap ? "≤2.0%" : pct(rates[l.key]));
    li.append(label, share, rate); list.append(li);
  });
}

function drawInflation(you, cpi, base) {
  const hi = Math.max(...you, ...cpi), lo = Math.min(1, ...you, ...cpi);
  const step = [0.1, 0.25, 0.5, 1, 2, 5].find((s) => (hi - lo) / s <= 5) || 10;
  const yTicks = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) yTicks.push(v);
  const y0 = Number(base.slice(0, 4)) + 1, y1 = Number(END.slice(0, 4));
  const every = Math.ceil((y1 - y0) / 6 / 5) * 5 || 5, xTicks = [];
  for (let y = Math.ceil(y0 / every) * every; y <= y1; y += every) xTicks.push([monthIndex(base, `${y}-01`), String(y)]);
  lineChart($("inflation-chart"), [{ label: "CPI-U", values: cpi, cls: "cpi" }, { label: "You", values: you, cls: "you" }], {
    ariaLabel: `Price level for your budget and for CPI-U since ${state.start}`, lo, hi, yTicks, xTicks, height: 190,
    yFormat: (v) => "$" + v.toFixed(v < 10 ? 2 : 0), endLabel: (s, v) => `${s.label} ${money100(v)}`,
    tipTitle: (i) => addMonths(base, i), tipRows: (i) => [[money100(you[i]), "your budget"], [money100(cpi[i]), "CPI-U"]],
  });
}

function frontier(you, cpi, startMonth, n) {
  const risk = RISKS[state.risk], drag = state.drag / 100, hist = histories(startMonth, n);
  const rows = [];
  for (const p of DATA.portfolios) {
    if (!hist.get(p.name)) continue;
    const r = windowReturns(hist.get(p.name), 0, n, state.every);
    rows.push({ p, mc: metrics(r, cpi, drag), my: metrics(r, you, drag) });
  }
  const use = (row) => (state.deflator === "you" ? row.my : row.mc);
  const points = rows.map((row) => ({
    id: row.p.name, name: row.p.name, slot: SLOT(row.p.group),
    x: risk.get(use(row)), y: use(row).realCagr,
    ghost: state.deflator === "you" ? { x: risk.get(row.mc), y: row.mc.realCagr } : null,
    detail: [["measured with CPI-U", pct(row.mc.realCagr) + " a year"], ["group", row.p.group]],
  }));
  scatter.opts.xLabel = risk.axis; scatter.opts.xFormat = risk.fmt;
  scatter.update(points, { selected: state.selected });
  const missing = DATA.portfolios.length - rows.length;
  $("frontier-note").textContent = `${rows.length} portfolios with history from ${state.start} to ${END.slice(0, 4)}` +
    (missing ? `; ${missing} start later (move the start year to ${state.start < 1988 ? "1988" : "a later year"} to include them).` : ".") +
    ` On the frontier: ${[...scatter.frontier].join(", ")}.`;
  table(rows);
  detail(rows.find((r) => r.p.name === state.selected) || rows[0]);
}

function table(rows) {
  const body = $("table-rows"); body.replaceChildren();
  rows.slice().sort((a, b) => b.my.realCagr - a.my.realCagr).forEach(({ p, mc, my }) => {
    const tr = document.createElement("tr");
    const th = document.createElement("th"); th.scope = "row"; th.textContent = p.name;
    if (scatter.frontier.has(p.name)) { const b = document.createElement("span"); b.className = "badge"; b.textContent = "frontier"; th.append(b); }
    const sub = document.createElement("span"); sub.textContent = p.group; th.append(sub);
    tr.append(th);
    const m = state.deflator === "you" ? my : mc;
    for (const v of [pct(my.realCagr), pct(mc.realCagr), pct(m.worstDrop, 0), m.longestYears.toFixed(1) + " yrs", pct(m.volatility, 0)]) {
      const td = document.createElement("td"); td.className = "num"; td.textContent = v; tr.append(td);
    }
    tr.addEventListener("click", () => select(p.name));
    body.append(tr);
  });
}

function detail(row) {
  const box = $("detail"); box.replaceChildren();
  if (!row) return;
  const { p, mc, my } = row;
  const h = document.createElement("h2"); h.textContent = p.name; box.append(h);
  const lead = document.createElement("p"); lead.className = "detail-lead";
  lead.textContent = `${p.group}. From ${state.start}, ${REBALANCED[state.every]}, it returned ${pct(my.realCagr)} a year after your inflation and ${pct(mc.realCagr)} after CPI-U. ` +
    `Worst drop after your inflation ${pct(my.worstDrop, 0)}; the longest stretch below a past high lasted ${my.longestYears.toFixed(1)} years (${mc.longestYears.toFixed(1)} with CPI-U).` +
    (p.reconstructed_before && p.reconstructed_before > `${state.start}-01` ? ` DBMF is reconstructed before ${p.reconstructed_before.slice(0, 4)}.` : "");
  box.append(lead);
  const list = document.createElement("ul"); list.className = "fund-list";
  Object.entries(p.alloc).sort((a, b) => b[1] - a[1]).forEach(([t, w], i) => {
    const li = document.createElement("li"); const sw = document.createElement("span"); sw.className = "swatch c" + (i % 8);
    const s = document.createElement("strong"); s.textContent = `${t} ${w}%`; li.append(sw, s, " " + (FUNDS[t] || ""));
    if (LEVERAGED.has(t)) { const em = document.createElement("em"); em.textContent = "leveraged"; li.append(" ", em); }
    list.append(li);
  });
  box.append(list);
}

/** The spending plan: what each portfolio could pay every month from every starting month, in the chosen dollars. */
function plan(you, cpi, startMonth, n, budgetKey) {
  const years = state.planTo - state.age, h = years * 12, drag = state.drag / 100;
  const key = [startMonth, n, h, state.every, drag, state.deflator, state.deflator === "you" ? budgetKey : ""].join("|");
  if (PLAN.key !== key) {
    const defl = state.deflator === "you" ? you : cpi, hist = histories(startMonth, n), map = new Map();
    for (const p of DATA.portfolios) if (hist.get(p.name)) map.set(p.name, spendingWindows(hist.get(p.name), defl, h, state.every, drag));
    PLAN = { key, map };
  }
  const keep = 1 - state.spend / 100, B = state.savings, rows = [];
  for (const p of DATA.portfolios) {
    const w = PLAN.map.get(p.name);
    if (!w) continue;
    const pay = Array.from(w.G, (g, s) => B * spendingRate(g, w.A[s], keep)), sorted = pay.slice().sort((a, b) => a - b);
    rows.push({ p, pay, worst: sorted[0], worstAt: pay.indexOf(sorted[0]), bad: quantile(sorted, 0.1), typical: quantile(sorted, 0.5), good: quantile(sorted, 0.9) });
  }
  rows.sort((a, b) => b.worst - a.worst);
  const sel = rows.find((r) => r.p.name === state.selected) || rows[0];
  const dollars = state.deflator === "you" ? "your dollars" : "CPI-U dollars", fit = Math.max(0, n - h + 1);
  $("plan-lead").textContent = `${sel.p.name}, ${REBALANCED[state.every]}: ${years} years of spending from age ${state.age} to ${state.planTo}, in ${dollars}.`;
  $("t-worst").textContent = money(sel.worst); $("t-bad").textContent = money(sel.bad); $("t-typical").textContent = money(sel.typical);
  $("t-left-label").textContent = `Left at age ${state.planTo}`;
  $("t-left").textContent = money(B * keep);
  $("t-left-note").textContent = keep > 0 ? `in ${dollars}` : "spends it all";
  $("ranks-title").textContent = `What each portfolio could pay a month for ${years} years`;
  const tipRows = (r) => [[money(r.worst), `worst start (${monthName(addMonths(startMonth, r.worstAt))})`], [money(r.bad), "1 in 10 starts or less"],
                          [money(r.typical), "typical start"], [money(r.good), "best 1 in 10 or more"]];
  const byName = new Map(rows.map((r) => [r.p.name, r]));
  rangeChart($("ranks"), rows.map((r) => ({ id: r.p.name, name: r.p.name, short: SHORT[r.p.name], slot: SLOT(r.p.group),
                                             lo: r.worst, mid: r.typical, hi: r.good, value: money(r.worst) })), {
    ariaLabel: `Monthly spending each portfolio could pay for ${years} years, worst and typical start`, tickFormat: moneyShort,
    tipRows: (row) => tipRows(byName.get(row.id)), selected: sel.p.name, onSelect: (id) => select(id, false),
  });
  $("plan-note").textContent = `${rows.length} portfolios, each tried from ${n} starting months (${state.start} to ${END.slice(0, 4)}), ` +
    (fit === n ? "all inside the history." : fit ? `${fit} of them inside the history; later starts continue from ${state.start}.`
                                                 : `none inside the history, so every plan continues from ${state.start}.`) +
    " Sorted by the worst start.";
  drawStarts(sel, startMonth, n, fit);
  planTable(rows);
}

function drawStarts(row, startMonth, n, fit) {
  $("starts-title").textContent = `${row.p.name}: what it could pay a month, by the month you started`;
  const solid = row.pay.map((v, s) => (s < fit ? v : null)), dashed = row.pay.map((v, s) => (s >= fit - 1 ? v : null));
  const hi = Math.max(...row.pay) * 1.05 || 1, yTicks = niceTicks(0, hi, 4);
  const y0 = Number(startMonth.slice(0, 4)), y1 = Number(END.slice(0, 4)), every = Math.ceil((y1 - y0) / 6 / 5) * 5 || 5, xTicks = [];
  for (let y = Math.ceil(y0 / every) * every; y <= y1; y += every) xTicks.push([monthIndex(startMonth, `${y}-01`), String(y)]);
  lineChart($("starts-chart"), [{ label: "continues", values: dashed, cls: "dashed" }, { label: "inside", values: solid, cls: "solid" }], {
    ariaLabel: `Monthly spending ${row.p.name} could have paid, by the month the plan started`, lo: 0, hi, yTicks,
    yFormat: moneyShort, xTicks, height: 200, left: 58, ...($("starts-chart").clientWidth < 520
      ? { right: 48, ref: { y: row.worst, label: "worst" } } : { ref: { y: row.worst, label: "worst " + moneyShort(row.worst) } }),
    tipTitle: (i) => `Starting ${monthName(addMonths(startMonth, i))}`,
    tipRows: (i) => [[money(row.pay[i]), "a month"], i < fit ? ["Fits", "inside the history"] : ["Continues", `from ${state.start} after ${END.slice(0, 4)}`]],
  });
}

function planTable(rows) {
  const body = $("plan-rows"); body.replaceChildren();
  for (const r of rows) {
    const tr = document.createElement("tr"), th = document.createElement("th");
    th.scope = "row"; th.textContent = r.p.name;
    const sub = document.createElement("span"); sub.textContent = r.p.group; th.append(sub); tr.append(th);
    for (const v of [r.worst, r.bad, r.typical, r.good]) {
      const td = document.createElement("td"); td.className = "num"; td.textContent = money(v); tr.append(td);
    }
    tr.addEventListener("click", () => select(r.p.name, false));
    body.append(tr);
  }
}

function syncPlanInputs() {
  const i = REBALANCE.findIndex(([e]) => e === state.every);
  $("every").value = i; $("every-out").value = REBALANCE[i][1]; $("every").setAttribute("aria-valuetext", REBALANCE[i][1]);
  $("age").value = state.age; $("age-out").value = state.age;
  $("plan-to").value = state.planTo; $("plan-to-out").value = state.planTo;
  $("savings").value = state.savings; $("savings-out").value = money(state.savings);
  $("spend").value = state.spend;
  const kept = money(state.savings * (1 - state.spend / 100));
  $("spend-out").value = state.spend === 100 ? "all of it" : state.spend === 0 ? `none (keep ${kept})` : `${state.spend}% (keep ${kept})`;
}

const FUNDS = {
  TBILL: "3-month Treasury bills", SHY: "1–3 year Treasuries", IEI: "3–7 year Treasuries", IEF: "7–10 year Treasuries", TLT: "20+ year Treasuries",
  GLD: "Gold", VTI: "US total stock market", XLE: "US energy stocks", XLV: "US health care stocks", VBR: "US small-cap value stocks",
  KMLM: "Managed futures (trend)", DBMF: "Managed futures (trend)", TQQQ: "Nasdaq-100, 3x daily leverage", TMF: "Long Treasuries, 3x daily leverage",
  TYD: "7–10 year Treasuries, 3x daily leverage", GDE: "Stocks + gold, return-stacked", UUP: "US dollar index", GSG: "Commodities",
};
const LEVERAGED = new Set(["TQQQ", "TMF", "TYD"]);

function select(id, scroll = true) {
  state.selected = id; update();
  if (scroll) $("detail").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "nearest" });
}

function segmented(id, options, key) {
  for (const [value, label] of options) {
    const b = document.createElement("button"); b.type = "button"; b.className = "chip"; b.textContent = label; b.dataset.value = value;
    b.setAttribute("aria-pressed", String(state[key] === value));
    b.addEventListener("click", () => { state[key] = value; $(id).querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); schedule(); });
    $(id).append(b);
  }
}

function snapshot() {
  const { every, age, planTo, savings, spend } = state;
  return { version: 1, lines: state.lines, mortgageYears: state.years, prop13: state.prop13, plan: { every, age, planTo, savings, spend } };
}
function save() { try { localStorage.setItem(STORE, JSON.stringify(snapshot())); } catch { /* storage blocked */ } }
function load(obj) {
  if (!obj || typeof obj !== "object" || typeof obj.lines !== "object") throw new Error("Not a budget file");
  state.lines = Object.fromEntries(LINES.map(([k]) => [k, Math.max(0, Math.min(100000, Number(obj.lines[k]) || 0))]));
  state.years = Math.max(1, Math.min(30, Number(obj.mortgageYears) || 15)); state.prop13 = Boolean(obj.prop13); state.preset = null;
  const p = { ...PLAN_DEFAULTS, ...(obj.plan && typeof obj.plan === "object" ? obj.plan : {}) };
  const clamp = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Math.round(Number(v)))) : d);
  state.every = REBALANCE.some(([e]) => e === Number(p.every)) ? Number(p.every) : PLAN_DEFAULTS.every;
  state.age = clamp(p.age, 30, 90, PLAN_DEFAULTS.age);
  state.planTo = Math.max(state.age + 1, clamp(p.planTo, 50, 110, PLAN_DEFAULTS.planTo));
  state.savings = Math.round(clamp(p.savings, 25000, 3000000, PLAN_DEFAULTS.savings) / 25000) * 25000;
  state.spend = Math.round(clamp(p.spend, 0, 100, PLAN_DEFAULTS.spend) / 5) * 5;
  syncInputs(); syncPlanInputs(); markPreset(); update();
}

async function main() {
  DATA = await (await fetch("data.json")).json();
  CHANGES = Object.fromEntries(Object.entries(DATA.categories).map(([k, v]) => [k, v.change]));
  END = Object.values(DATA.funds).reduce((e, f) => { const last = addMonths(f.first, f.r.length - 1); return last < e ? last : e; }, DATA.last);
  scatter = new Scatter($("scatter"), {
    label: "Portfolios by risk and return after inflation, with the frontier", xLabel: RISKS.drop.axis, yLabel: "Yearly return after inflation",
    xFormat: RISKS.drop.fmt, yFormat: (v) => pct(v), yTicksFormat: (v) => (v * 100).toFixed(0) + "%", onSelect: select,
  });
  for (const [name, p] of Object.entries(PRESETS)) {
    const b = document.createElement("button"); b.type = "button"; b.textContent = p.label; b.dataset.preset = name;
    b.addEventListener("click", () => applyPreset(name)); $("presets").append(b);
  }
  buildInputs();
  segmented("risk", Object.entries(RISKS).map(([k, v]) => [k, v.label]), "risk");
  segmented("deflator", [["you", "Your inflation"], ["cpi", "CPI-U"]], "deflator");
  $("mortgage-years").addEventListener("input", (e) => { state.years = Number(e.target.value); $("mortgage-years-out").value = state.years; schedule(); });
  $("prop13").addEventListener("change", (e) => { state.prop13 = e.target.checked; schedule(); });
  $("start").addEventListener("input", (e) => { state.start = Number(e.target.value); $("start-out").value = state.start; schedule(); });
  $("drag").addEventListener("input", (e) => { state.drag = Number(e.target.value); $("drag-out").value = state.drag ? state.drag.toFixed(1) + "% a year" : "none"; schedule(); });
  const planInput = (id, apply) => $(id).addEventListener("input", (e) => { apply(Number(e.target.value)); syncPlanInputs(); schedule(); });
  planInput("every", (v) => { state.every = REBALANCE[v][0]; });
  planInput("age", (v) => { state.age = v; if (state.planTo <= v) state.planTo = v + 1; });
  planInput("plan-to", (v) => { state.planTo = v; if (state.age >= v) state.age = Math.max(30, v - 1); state.planTo = Math.max(state.planTo, state.age + 1); });
  planInput("savings", (v) => { state.savings = v; });
  planInput("spend", (v) => { state.spend = v; });
  syncPlanInputs();
  $("remember").addEventListener("change", (e) => { if (e.target.checked) save(); else try { localStorage.removeItem(STORE); } catch { /* blocked */ } });
  $("download").addEventListener("click", () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(snapshot(), null, 1)], { type: "application/json" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "my-budget.json" }); a.click(); URL.revokeObjectURL(url);
  });
  $("open-file").addEventListener("change", async (e) => {
    const file = e.target.files[0]; if (!file) return;
    try { load(JSON.parse(await file.text())); } catch (err) { $("preset-note").textContent = "Could not read that file: " + err.message; }
    e.target.value = "";
  });
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(STORE) || "null"); } catch { saved = null; }
  if (saved) { $("remember").checked = true; load(saved); } else applyPreset("retiree");
  addEventListener("resize", () => { clearTimeout(main.t); main.t = setTimeout(update, 120); });
  document.addEventListener("themechange", update);
}

main().catch((error) => { $("rate-sub").textContent = "Could not load the research data: " + error; });
