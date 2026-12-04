// The retirement lab's browser math must agree with the research code that produced its data.
// Fixture: printer/deflator_study.py export-site --fixture (retirement research). Run: node tools/test_retirement_lab.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { personalIndex, cpiIndex, annualRate, metrics, pareto, addMonths, monthIndex, portfolioHistory, windowReturns,
  spendingWindows, spendingRate } from "../demos/retirement/lab-math.js";
import { quantile } from "../demos/retirement/rvb-math.js";

const root = new URL("../", import.meta.url);
const data = JSON.parse(readFileSync(new URL("demos/retirement/frontier/data.json", root)));
const expected = JSON.parse(readFileSync(new URL("tools/fixtures/retirement-lab-expected.json", root)));
const changes = Object.fromEntries(Object.entries(data.categories).map(([k, v]) => [k, v.change]));
const first = data.categories_first_change;
const close = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${what}: ${a} vs ${b}`);
const lines = expected.budget.lines.map((l) => ({ ...l, yearsLeft: l.years_left }));
const alloc = (name) => data.portfolios.find((p) => p.name === name).alloc;
const deflator = (label, start, n) => (label === "cpi" ? cpiIndex : (c, f, b, k) => personalIndex(lines, c, f, b, k))(changes, first, addMonths(start, -1), n);

const idx = personalIndex(lines, changes, first, expected.base, expected.n);
for (const [k, v] of Object.entries(expected.index)) close(idx[Number(k)], v, 2e-5, `index[${k}]`);
close(annualRate(idx), expected.rate, 2e-6, "annual rate");

for (const [key, want] of Object.entries(expected.metrics)) {
  const [name, label] = key.split("|");
  const n = monthIndex(want.start, want.end) + 1;
  const r = windowReturns(portfolioHistory(data.funds, alloc(name), want.start, n), 0, n, want.every);
  const got = metrics(Array.from(r), deflator(label, want.start, n));
  close(got.realCagr, want.real_cagr, 2e-5, `${key} real CAGR`);
  close(got.worstDrop, want.worst_real_drop, 2e-4, `${key} worst drop`);
  close(got.longestYears, want.longest_real_drawdown_years, 1e-9, `${key} longest drawdown`);
  close(got.volatility, want.real_volatility, 2e-4, `${key} volatility`);
}

for (const want of expected.windows) {
  const hist = portfolioHistory(data.funds, alloc(want.name), want.start, monthIndex(want.start, want.end) + 1);
  const got = windowReturns(hist, want.s, want.h, want.every);
  want.r.forEach((v, t) => close(got[t], v, 1e-12, `${want.name} window s=${want.s} every=${want.every} t=${t}`));
}

for (const [key, want] of Object.entries(expected.spending)) {
  const [name, label] = key.split("|");
  const n = monthIndex(want.start, want.end) + 1;
  const { G, A } = spendingWindows(portfolioHistory(data.funds, alloc(name), want.start, n), deflator(label, want.start, n), want.h, want.every, want.drag);
  for (const [s, v] of Object.entries(want.G)) close(G[Number(s)], v, 1e-4, `${key} G[${s}]`);
  for (const [s, v] of Object.entries(want.A)) close(A[Number(s)], v, 1e-4, `${key} A[${s}]`);
  for (const [keep, qs] of Object.entries(want.rates)) {
    const rates = Array.from(G, (g, s) => spendingRate(g, A[s], Number(keep))).sort((a, b) => a - b);
    [0, 0.1, 0.5, 0.9].forEach((q, j) => close(quantile(rates, q), qs[j], 1e-4, `${key} keep ${keep} q${q}`));
  }
}

assert.deepEqual(pareto([[1, 1], [2, 3], [3, 2], [0.5, 0.5], [2, 3]]), [0, 1, 3, 4]);
const stamp = cpiIndex(changes, first, "2000-01", 12);
assert.equal(stamp.length, 13);
console.log("Retirement lab math matches the research code.");
