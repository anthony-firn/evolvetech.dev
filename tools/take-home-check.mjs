#!/usr/bin/env node
// Take-home check, command line. Scans a folder you cloned (git clone runs no repo code) without running anything in it.
// Usage: node tools/take-home-check.mjs <folder> [--json]     Exit code: 0 nothing found, 1 findings, 2 usage error.
import { readdirSync, readFileSync, statSync, openSync, readSync, closeSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { LIMITS, SOURCES, isTextPath, isVendor, report, scanFiles, verdict } from "../public/play/take-home-check/rules.mjs";

export function readFolder(root, maxFiles = 20000) {
  const files = []; const skipped = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (files.length + skipped.length >= maxFiles) return;
      const full = join(dir, e.name), rel = relative(root, full).split(sep).join("/");
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) { if (!isVendor(rel + "/x")) walk(full); continue; }
      if (!e.isFile()) continue;
      const size = statSync(full).size;
      const fd = openSync(full, "r"); const buf = Buffer.alloc(8);
      const n = readSync(fd, buf, 0, 8, 0); closeSync(fd);
      const head = [...buf.subarray(0, n)];
      if (!isTextPath(rel)) { files.push({ path: rel, size, head }); continue; }
      if (size > LIMITS.maxTextBytes) { skipped.push({ path: rel, reason: "too large to read" }); files.push({ path: rel, size, head }); continue; }
      files.push({ path: rel, size, head, text: readFileSync(full, "utf8") });
    }
  };
  walk(root);
  return { files, skipped };
}

function main(argv) {
  const json = argv.includes("--json");
  const dir = argv.find((a) => !a.startsWith("--"));
  if (!dir) { console.error("usage: node tools/take-home-check.mjs <folder> [--json]"); return 2; }
  let st; try { st = statSync(dir); } catch { st = null; }
  if (!st || !st.isDirectory()) { console.error(`not a folder: ${dir}`); return 2; }
  const { files, skipped } = readFolder(dir);
  const findings = scanFiles(files);
  const v = verdict(findings, { partial: skipped.length > 0 });
  if (json) { console.log(JSON.stringify({ verdict: v, findings, skipped, filesScanned: files.length }, null, 2)); return findings.length ? 1 : 0; }
  console.log(`Scanned ${files.length} files in ${dir} (nothing was run or uploaded).\n`);
  console.log(v.headline + "\n" + v.body + "\n");
  for (const { rule, list, severity } of report(findings)) {
    console.log(`[${severity.toUpperCase()}] ${rule.title}  (${rule.id})\n  Why: ${rule.why}`);
    for (const f of list) console.log(`  - ${f.severity} ${f.path}${f.line ? ":" + f.line : ""}  ${f.snippet}${f.detail ? "  [" + f.detail + "]" : ""}`);
    console.log("  More: " + rule.docs.map((d) => d.url).join(" "));
    console.log();
  }
  for (const s of skipped) console.log(`Not read: ${s.path} (${s.reason})`);
  console.log("Run unknown code only in a disposable VM or container with no credentials, no SSH keys and no wallet.");
  console.log("Report a fake recruiter: the platform where they contacted you, https://github.com/contact/report-abuse for the repo, and https://reportfraud.ftc.gov/ (US) or https://www.ic3.gov/ (FBI).");
  console.log("Sources:\n" + SOURCES.map((s) => `  ${s.title}\n  ${s.url}`).join("\n"));
  return findings.length ? 1 : 0;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2));
