// Ranked range chart: one row per item, a line from its low to its high value, a filled dot at the low end and a ring at the
// middle value, plus the low value as text on the right. Used by the inflation lab's spending plan.
import { niceTicks } from "./scatter.js";

const NS = "http://www.w3.org/2000/svg";
const mk = (name, attrs, parent) => {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  parent.append(e);
  return e;
};

/**
 * rows: [{id, name, short?, slot (1-3), lo, mid, hi, value (text)}] in display order.
 * o: {ariaLabel, tickFormat(v), tipRows(row) -> [[value, label]], selected, onSelect(id)}
 */
export function rangeChart(box, rows, o) {
  const W = Math.max(300, box.clientWidth), rowH = 26;
  const narrow = W < 520, labelW = narrow ? 112 : 190, m = { l: labelW, r: 64, t: 4, b: 24 };
  const H = m.t + rows.length * rowH + m.b;
  box.replaceChildren();
  const svg = mk("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": o.ariaLabel }, box);
  const top = Math.max(1e-9, ...rows.map((r) => r.hi)) * 1.02, ticks = niceTicks(0, top, narrow ? 3 : 5);
  const X = (v) => m.l + (Math.max(0, v) / top) * (W - m.l - m.r - 8);
  for (const v of ticks) {
    mk("line", { x1: X(v), x2: X(v), y1: m.t, y2: H - m.b, class: "gridline" }, svg);
    mk("text", { x: X(v), y: H - 6, "text-anchor": "middle", class: "tick" }, svg).textContent = o.tickFormat(v);
  }
  const tip = document.createElement("div");
  tip.className = "tip"; tip.hidden = true; box.append(tip);
  const show = (r, y) => {
    tip.replaceChildren();
    const t = document.createElement("strong"); t.textContent = r.name; tip.append(t);
    for (const [value, label] of o.tipRows(r)) {
      const row = document.createElement("div"), b = document.createElement("b");
      b.textContent = value; row.append(b, " " + label); tip.append(row);
    }
    tip.hidden = false;
    const scale = box.clientWidth / W;
    tip.style.left = Math.min(Math.max(4, X(r.hi) * scale + 12), box.clientWidth - tip.offsetWidth - 4) + "px";
    tip.style.top = Math.min((y + rowH / 2) * scale + 4, box.clientHeight - tip.offsetHeight) + "px";
  };
  rows.forEach((r, k) => {
    const y = m.t + k * rowH + rowH / 2;
    const g = mk("g", { class: "row" + (r.id === o.selected ? " selected" : ""), tabindex: 0, role: "button",
                        "aria-label": `${r.name}: ${o.tipRows(r).map(([v, l]) => `${v} ${l}`).join("; ")}` }, svg);
    mk("rect", { x: 0, y: y - rowH / 2, width: W, height: rowH, rx: 6, class: "hit" }, g);
    mk("text", { x: m.l - 10, y: y + 4, "text-anchor": "end", class: "name" }, g).textContent = narrow && r.short ? r.short : r.name;
    mk("line", { x1: X(r.lo), x2: X(r.hi), y1: y, y2: y, class: "span s" + r.slot }, g);
    mk("circle", { cx: X(r.mid), cy: y, r: 4.5, class: "mid s" + r.slot }, g);
    mk("circle", { cx: X(r.lo), cy: y, r: 5.5, class: "low s" + r.slot }, g);
    mk("text", { x: W - 4, y: y + 4, "text-anchor": "end", class: "value" }, g).textContent = r.value;
    g.addEventListener("pointerenter", () => show(r, y));
    g.addEventListener("focus", () => show(r, y));
    g.addEventListener("click", () => o.onSelect(r.id));
    g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); o.onSelect(r.id); } });
  });
  svg.addEventListener("pointerleave", () => { tip.hidden = true; });
  svg.addEventListener("focusout", () => { tip.hidden = true; });
}
