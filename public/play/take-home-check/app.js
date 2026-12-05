// Take-home check page. Repo content is untrusted: it only ever reaches the page through textContent.
import { LIMITS, RULES, SOURCES, isTextPath, isVendor, parseGithubUrl, pickFiles, report, scanFiles, scriptTargets, verdict } from "./rules.mjs";

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) { if (k === "text") n.textContent = v; else if (k === "class") n.className = v; else n.setAttribute(k, v); }
  for (const kid of kids) n.append(kid);
  return n;
};
const say = (t) => { $("status").textContent = t; };
const safeUrl = (u) => (/^https:\/\//.test(u) ? u : "#");
const link = (d) => el("a", { href: safeUrl(d.url), rel: "noopener noreferrer", text: d.title });

class Stop extends Error {}

function show(findings, skipped, scanned) {
  const v = verdict(findings, { partial: skipped.length > 0 });
  $("results").hidden = false;
  const box = $("verdict"); box.replaceChildren(el("strong", { text: v.headline }), el("span", { text: v.body + ` (${scanned} files looked at.)` }));
  box.dataset.level = v.level;
  const out = $("findings"); out.replaceChildren();
  for (const { rule, list, severity } of report(findings)) {
    const d = el("details", { class: "rule" }); if (severity === "high") d.open = true;
    d.append(el("summary", {}, el("span", { class: "sev " + severity, text: severity }), el("span", { text: `${rule.title} (${list.length})` })));
    d.append(el("p", { class: "why", text: rule.why }));
    const ul = el("ul", { class: "hits" });
    for (const f of list) {
      const li = el("li", {}, el("span", { class: "where", text: `${f.path}${f.line ? ":" + f.line : ""}` }));
      if (f.detail) li.append(el("span", { class: "detail", text: "  " + f.detail }));
      li.append(el("pre", { class: "snip", text: f.snippet }));
      ul.append(li);
    }
    d.append(ul);
    const docs = el("p", { class: "docs" }); for (const doc of rule.docs) docs.append(link(doc));
    d.append(docs); out.append(d);
  }
  const sk = $("skipped"); sk.replaceChildren();
  if (skipped.length) {
    sk.append(el("h3", { text: "Not read" }));
    const ul = el("ul"); for (const s of skipped.slice(0, 60)) ul.append(el("li", { text: `${s.path}: ${s.reason}` }));
    if (skipped.length > 60) ul.append(el("li", { text: `and ${skipped.length - 60} more` }));
    sk.append(ul);
  }
  $("results").scrollIntoView({ block: "start" });
}

// ---- GitHub path
function limitMessage(res) {
  const reset = Number(res.headers.get("x-ratelimit-reset"));
  const when = reset ? ` It resets around ${new Date(reset * 1000).toLocaleTimeString()}.` : "";
  return `GitHub stopped the scan: the anonymous limit of 60 requests an hour for your network is used up.${when} Clone the repo and use the folder option instead, which has no limit.`;
}
async function api(url) {
  const res = await fetch(url, { headers: { Accept: "application/vnd.github+json" }, referrerPolicy: "no-referrer" });
  if (res.status === 403 || res.status === 429) throw new Stop(limitMessage(res));
  if (res.status === 404) throw new Stop("GitHub says that repository does not exist or is private. Only public repos can be read here; for a private one, clone it and use the folder option.");
  if (!res.ok) throw new Stop(`GitHub answered ${res.status}. Try again later or use the folder option.`);
  return { json: await res.json(), left: res.headers.get("x-ratelimit-remaining") };
}
const rawUrl = (o, r, b, p) => `https://raw.githubusercontent.com/${o}/${r}/${encodeURI(b)}/${p.split("/").map(encodeURIComponent).join("/")}`;

async function scanGithub(input) {
  const gh = parseGithubUrl(input);
  if (!gh) throw new Stop("That does not look like a github.com/owner/repo address.");
  const { owner, repo } = gh;
  say("Reading the repository details…");
  const { json: info } = await api(`https://api.github.com/repos/${owner}/${repo}`);
  const branch = info.default_branch;
  say("Reading the file list…");
  const { json: tree, left } = await api(`https://api.github.com/repos/${owner}/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`);
  const skipped = [];
  if (tree.truncated) skipped.push({ path: "(whole repository)", reason: "GitHub returned a partial file list because the repo is very large" });
  const entries = tree.tree.filter((t) => t.type === "blob").map((t) => ({ path: t.path, size: t.size || 0, type: "blob" }));
  const known = new Set(entries.map((e) => e.path));
  const plan = pickFiles(entries);
  skipped.push(...plan.skipped);
  const texts = new Map(); let rawStopped = false;
  const fetchOne = async (path) => {
    if (rawStopped || texts.has(path)) return;
    const res = await fetch(rawUrl(owner, repo, branch, path), { referrerPolicy: "no-referrer" });
    if (res.status === 429) { rawStopped = true; return; }
    if (!res.ok) { skipped.push({ path, reason: `could not be fetched (${res.status})` }); return; }
    texts.set(path, (await res.text()).slice(0, LIMITS.maxTextBytes));
  };
  const batch = async (paths) => {
    let done = 0;
    const queue = [...paths];
    await Promise.all(Array.from({ length: 6 }, async () => { for (let p; (p = queue.shift()); ) { await fetchOne(p); say(`Reading files… ${++done} of ${paths.length}`); } }));
  };
  await batch(plan.fetch);
  const extra = [];
  for (const [path, text] of texts) {
    if (/(^|\/)package\.json$/.test(path)) for (const t of scriptTargets(text, path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "")) if (known.has(t) && !texts.has(t) && !extra.includes(t)) extra.push(t);
  }
  const budgeted = extra.slice(0, 15);
  for (const t of extra.slice(15)) skipped.push({ path: t, reason: "file budget reached" });
  if (budgeted.length) await batch(budgeted);
  if (rawStopped) skipped.push({ path: "(remaining files)", reason: "raw.githubusercontent.com rate limit reached; scan is incomplete" });
  const files = [...texts].map(([path, text]) => ({ path, text, size: text.length }));
  for (const b of plan.binaries) files.push({ path: b.path, size: b.size });
  const findings = scanFiles(files);
  say(`Done. ${left !== null ? left + " GitHub requests left this hour. " : ""}Nothing was uploaded; only the repository address went to GitHub.`);
  show(findings, skipped, files.length);
}

// ---- Local folder path
async function scanFolder(list) {
  const all = Array.from(list);
  if (!all.length) return;
  const files = []; const skipped = [];
  let vendor = 0, n = 0;
  for (const f of all.slice(0, 20000)) {
    const parts = (f.webkitRelativePath || f.name).split("/"); parts.shift();
    const path = parts.join("/") || f.name;
    if (isVendor(path)) { vendor++; continue; }
    say(`Reading files… ${++n} of ${all.length}`);
    const head = [...new Uint8Array(await f.slice(0, 8).arrayBuffer())];
    if (!isTextPath(path)) { files.push({ path, size: f.size, head }); continue; }
    if (f.size > LIMITS.maxTextBytes) { skipped.push({ path, reason: "too large to read" }); files.push({ path, size: f.size, head }); continue; }
    files.push({ path, size: f.size, head, text: await f.text() });
  }
  if (all.length > 20000) skipped.push({ path: "(rest of the folder)", reason: "more than 20,000 files; only the first 20,000 were read" });
  const findings = scanFiles(files);
  say(`Done. ${files.length} files read on this device${vendor ? `; ${vendor} in node_modules or .git skipped` : ""}. Nothing was uploaded.`);
  show(findings, skipped, files.length);
}

async function guarded(job, button) {
  if (button) button.disabled = true;
  try { await job(); }
  catch (e) { say(e instanceof Stop ? e.message : "The scan failed: " + (e && e.message ? e.message : "unknown error") + ". If this was the GitHub path, check your connection or use the folder option."); }
  finally { if (button) button.disabled = false; }
}

$("gh-form").addEventListener("submit", (e) => { e.preventDefault(); guarded(() => scanGithub($("gh-url").value), $("gh-go")); });
$("folder").addEventListener("change", (e) => guarded(() => scanFolder(e.target.files)));

const rules = $("rules");
for (const r of RULES) rules.append(el("li", {}, el("strong", { text: r.title + ". " }), el("span", { text: r.why })));
const src = $("source-list");
for (const s of SOURCES) src.append(el("li", {}, link(s)));
