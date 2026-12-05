// Take-home check: one rules module shared by the web page and the Node CLI (tools/take-home-check.mjs).
// Pure functions, no I/O, no dependencies. Everything here treats repo content as untrusted text:
// it is only ever matched against patterns, never executed, and findings carry plain-text snippets.

export const SOURCES = [
  { id: "ms", title: "Microsoft Defender, Contagious Interview: malware delivered through fake developer job interviews (11 Mar 2026)", url: "https://www.microsoft.com/en-us/security/blog/2026/03/11/contagious-interview-malware-delivered-through-fake-developer-job-interviews/" },
  { id: "trend", title: "TrendAI Research, Void Dokkaebi uses fake job interview lure to spread malware via code repositories (21 Apr 2026)", url: "https://www.trendmicro.com/en/research/26/d/void-dokkaebi-uses-fake-job-interview-lure-to-spread-malware-via-code-repositories.html" },
  { id: "elastic", title: "Elastic Security Labs, Contagious Interview malware hidden in SVG files (REF9403)", url: "https://www.elastic.co/security-labs/contagious-interview-malware-svg-steganography" },
  { id: "socket", title: "Socket, Inside the GitHub infrastructure powering North Korea's Contagious Interview npm attacks", url: "https://socket.dev/blog/north-korea-contagious-interview-npm-attacks" },
  { id: "hn", title: "The Hacker News, North Korean hackers abuse VS Code auto-run tasks (StoatWaffle, Mar 2026)", url: "https://thehackernews.com/2026/03/north-korean-hackers-abuse-vs-code-auto.html" },
];

export const LIMITS = { maxTextBytes: 1_500_000, longLine: 600, maxPerRuleFile: 4, snippet: 180 };

const SEV_ORDER = { high: 0, medium: 1, low: 2 };
const LIFECYCLE = ["preinstall", "install", "postinstall", "prepare", "prepublish", "preprepare", "postprepare"];
// Well-known setup commands that carry no repo-chosen code of their own.
const BENIGN_SCRIPT = /^(husky( install)?( \.husky)?|simple-git-hooks|lefthook install|patch-package|tsc( -b| --build)?|npm run build|node-gyp rebuild|prisma generate|ngcc|is-ci \|\| husky)$/;
const POPULAR = ("react react-dom lodash express axios chalk commander debug moment request async underscore vue next typescript webpack " +
  "eslint prettier jquery dotenv uuid mongoose mongodb mysql mysql2 sequelize passport jsonwebtoken bcrypt bcryptjs body-parser cors " +
  "cookie-parser morgan nodemon socket.io ws redis tailwindcss postcss autoprefixer vite rollup jest mocha chai sinon cheerio puppeteer " +
  "cross-env rimraf glob minimist yargs inquirer ora semver tslib rxjs core-js classnames prop-types redux react-redux react-router " +
  "react-router-dom ethers web3 hardhat nodemailer multer helmet joi zod yup formik styled-components lodash-es dayjs date-fns " +
  "express-session socket.io-client node-fetch cross-fetch isomorphic-fetch form-data qs query-string http-proxy-middleware " +
  "swagger-ui-express nestjs bluebird fs-extra mkdirp colors winston pino sharp jsdom babel-loader css-loader style-loader " +
  "sass less esbuild vitest cypress playwright supertest mongodb-memory-server prisma typeorm knex pg sqlite3 firebase aws-sdk " +
  "stripe twilio openai langchain solc ganache truffle bitcoinjs-lib tronweb viem wagmi bs58 tweetnacl crypto-js js-cookie").split(/\s+/);
const NEIGHBOURS = new Set(["react-dnd", "react-doc", "chalk-template", "ws", "jest-dom", "mysql2", "pino", "ora", "sass", "less", "nestjs", "yup"]);
const BIN_EXEC = new Set(["exe", "dll", "scr", "msi", "com", "lnk", "bat", "cmd", "ps1", "vbs", "vbe", "wsf", "jar", "so", "dylib", "dmg", "pkg", "app", "apk", "bin", "elf", "sh", "hta"]);
const DISGUISE_EXT = new Set(["png", "jpg", "jpeg", "gif", "ico", "ttf", "otf", "woff", "woff2", "txt", "md", "json", "svg", "css", "webp", "pdf", "mp3", "mp4", "map"]);
const TEXT_EXT = new Set(["js", "mjs", "cjs", "ts", "mts", "cts", "jsx", "tsx", "json", "jsonc", "sh", "bash", "zsh", "bat", "cmd", "ps1", "py", "rb", "yml", "yaml", "md", "txt", "toml", "svg", "html", "htm", "npmrc", "yarnrc", "gitattributes", "gitmodules", "env", "cfg", "ini", "lock"]);

const base = (p) => p.slice(p.lastIndexOf("/") + 1);
const ext = (p) => { const b = base(p); const i = b.lastIndexOf("."); return i < 0 ? b.toLowerCase().replace(/^\./, "") : b.slice(i + 1).toLowerCase(); };
const inDir = (p, d) => p === d || p.startsWith(d + "/") || p.includes("/" + d + "/");
const JS_EXT = new Set(["js", "mjs", "cjs", "ts", "mts", "cts", "jsx", "tsx"]);
export const isVendor = (p) => inDir(p, "node_modules") || inDir(p, ".git");

export function classify(path) {
  const b = base(path), e = ext(path);
  if (b === "package.json") return "pkg";
  if (/^(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lock)$/.test(b)) return "lock";
  if (/^\.(npm|yarn)rc(\.ya?ml)?$/.test(b)) return "rc";
  if (/\.config\.[cm]?[jt]s$/.test(b) || /^\.?(eslint|babel|postcss|prettier|stylelint|mocha|lintstaged|commitlint)rc(\.[cm]?js)?$/.test(b)) return "config";
  if (inDir(path, ".vscode")) return "vscode";
  if (inDir(path, ".devcontainer") || b === ".devcontainer.json") return "devcontainer";
  if (path.startsWith(".github/") || path.includes("/.github/")) return "ci";
  if (JS_EXT.has(e)) return "script";
  if (["sh", "bash", "zsh", "bat", "cmd", "ps1", "py", "rb"].includes(e)) return "shell";
  if (["md", "txt"].includes(e)) return "doc";
  return "other";
}
const isCodeKind = (k) => k === "script" || k === "config" || k === "shell";
export const isTextPath = (p) => TEXT_EXT.has(ext(p)) || classify(p) !== "other";

// Show invisible/bidi characters as <U+XXXX> so a snippet cannot hide anything either.
export function clean(s) {
  return s.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f­​-‏‪-‮⁠-⁯﻿￹-￻]|[\u{e0000}-\u{e007f}]/gu,
    (c) => `<U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")}>`);
}
export function snippetOf(line, index = 0, len = 0) {
  let s = line, note = "";
  if (s.length > LIMITS.snippet) {
    const start = Math.max(0, Math.min(index - 40, s.length - LIMITS.snippet));
    s = (start ? "…" : "") + s.slice(start, start + LIMITS.snippet) + (start + LIMITS.snippet < s.length ? "…" : "");
    note = ` (line is ${line.length} characters)`;
  }
  return clean(s.trim().replace(/\s{4,}/g, "    ")) + note;
}

function lineScan(file, re, make) {
  const hits = [];
  const lines = file.lines;
  for (let i = 0; i < lines.length && hits.length < LIMITS.maxPerRuleFile; i++) {
    const g = new RegExp(re.source, re.flags.replace("g", ""));
    const m = g.exec(lines[i]);
    if (m) hits.push({ line: i + 1, snippet: snippetOf(lines[i], m.index), ...(make ? make(m, lines[i]) : {}) });
  }
  return hits;
}
const lineOfText = (lines, needle) => { const i = lines.findIndex((l) => l.includes(needle)); return i < 0 ? 1 : i + 1; };
const parseJson = (t) => { try { return JSON.parse(t); } catch { return null; } };

const FETCH_CMD = /\b(curl|wget|iwr|irm|Invoke-WebRequest|Invoke-RestMethod|certutil|bitsadmin)\b/i;
const SHELL_CALL = /\b(child_process|execSync|spawnSync|exec\(|spawn\(|eval\(|new Function|atob\(|base64|\|\s*(ba|z)?sh\b|\bnode\s+-e|\bpython3?\s+-c)/i;
const NETWORK = /\b(fetch\s*\(|axios|XMLHttpRequest|https?\.(get|request)\s*\(|require\(\s*['"](node:)?https?['"]\s*\)|from\s+['"](node:)?https?['"]|got\s*\(|node-fetch|WebSocket\s*\()/;
const SUSPECT_HOSTS = /(?:https?:\/\/|['"`])([a-z0-9.-]*(?:vercel\.app|workers\.dev|pages\.dev|netlify\.app|ngrok(?:-free)?\.(?:io|app|dev)|trycloudflare\.com|bit\.ly|tinyurl\.com|t\.ly|is\.gd|cutt\.ly|rb\.gy|shorturl\.at|jsonkeeper\.com|api\.npoint\.io|jsonbin\.io|pastebin\.com|paste\.ee|rentry\.co|discord(?:app)?\.com\/api\/webhooks|api\.telegram\.org\/bot|api\.trongrid\.io|fullnode\.mainnet\.aptoslabs\.com|bsc-dataseed[0-9.a-z-]*\.(?:binance|bnbchain)\.org|bsc-testnet[a-z0-9.-]*|eth-mainnet\.[a-z.]*|cloudflare-eth\.com|rpc\.ankr\.com)[^\s'"`)]*)/i;

export const RULES = [
  {
    id: "lifecycle-script", severity: "medium", title: "Install-time script",
    why: "npm runs these scripts automatically during npm install, before you have run anything yourself. Real projects use them (for example to build native code), but this is the most common way a fake take-home runs its payload.",
    docs: [{ title: "npm scripts", url: "https://docs.npmjs.com/cli/v10/using-npm/scripts" }, { title: "Microsoft advisory", url: SOURCES[0].url }],
    check(file) {
      if (file.kind !== "pkg") return [];
      const pkg = parseJson(file.text); const out = [];
      if (!pkg || typeof pkg.scripts !== "object" || !pkg.scripts) return out;
      for (const [name, cmd] of Object.entries(pkg.scripts)) {
        if (typeof cmd !== "string") continue;
        if (BENIGN_SCRIPT.test(cmd.trim())) continue;
        const life = LIFECYCLE.includes(name);
        const hook = /^(pre|post)(dev|start|build|serve|test)$/.test(name);
        if (!life && !hook) continue;
        const bad = FETCH_CMD.test(cmd) || SHELL_CALL.test(cmd);
        out.push({ line: lineOfText(file.lines, `"${name}"`), snippet: clean(`"${name}": ${JSON.stringify(cmd)}`).slice(0, LIMITS.snippet),
          severity: bad ? "high" : life ? "medium" : "low",
          detail: bad ? `${name} downloads or decodes something, or starts a shell` : life ? `${name} runs when you install` : `${name} runs before or after npm run ${name.replace(/^(pre|post)/, "")}` });
      }
      return out;
    },
  },
  {
    id: "vscode-folder-open", severity: "high", title: "VS Code task that runs when you open the folder",
    why: "A task with runOn folderOpen starts a command as soon as you open the folder in VS Code and click Trust. This is the technique reported in the 2026 fake-interview campaign; a normal project has no reason to do it. The .vscode folder is hidden in many file browsers.",
    docs: [{ title: "VS Code Workspace Trust", url: "https://code.visualstudio.com/docs/editor/workspace-trust" }, { title: "VS Code tasks", url: "https://code.visualstudio.com/docs/editor/tasks" }, { title: "Trend research", url: SOURCES[1].url }, { title: "Microsoft advisory", url: SOURCES[0].url }],
    check(file) {
      if (file.kind !== "vscode" || !/tasks\.json$/.test(file.path)) return [];
      if (!/"runOn"\s*:\s*"folderOpen"/.test(file.text)) return [];
      const out = lineScan(file, /"runOn"\s*:\s*"folderOpen"/);
      const seen = new Set(out.map((h) => h.line));
      for (const h of lineScan(file, /"(command|args)"\s*:/)) if (!seen.has(h.line)) out.push({ ...h, detail: "what that task runs" });
      return out;
    },
  },
  {
    id: "vscode-terminal-override", severity: "medium", title: "VS Code settings that change the terminal or shell",
    why: "Settings can swap the shell or terminal profile for a program of the repo's choosing, so the next terminal you open runs it. Look at what the profile points to.",
    docs: [{ title: "Workspace Trust", url: "https://code.visualstudio.com/docs/editor/workspace-trust" }],
    check(file) {
      if (file.kind !== "vscode" || !/settings\.json$/.test(file.path)) return [];
      return lineScan(file, /"(terminal\.integrated\.(profiles|automationProfile|shell|defaultProfile)[^"]*|npm\.[a-zA-Z]+|git\.path|python\.defaultInterpreterPath)"\s*:/);
    },
  },
  {
    id: "devcontainer-command", severity: "medium", title: "Dev container commands",
    why: "A dev container can run commands when it is created or attached. initializeCommand runs on your own machine, outside the container, before it starts.",
    docs: [{ title: "Dev container lifecycle", url: "https://containers.dev/implementors/json_reference/#lifecycle-scripts" }],
    check(file) {
      if (file.kind !== "devcontainer") return [];
      return lineScan(file, /"(initializeCommand|onCreateCommand|updateContentCommand|postCreateCommand|postStartCommand|postAttachCommand)"\s*:/,
        (m) => ({ severity: m[1] === "initializeCommand" ? "high" : "medium" }));
    },
  },
  {
    id: "download-and-run", severity: "high", title: "Downloads something and runs it",
    why: "curl or wget piped into a shell or interpreter, or a download followed by running it, hands control to whatever the remote server sends today. Microsoft lists paste-and-run commands as high risk.",
    docs: [{ title: "Microsoft advisory", url: SOURCES[0].url }],
    check(file) {
      if (file.kind === "lock" || file.kind === "other") return [];
      const re = /\b(curl|wget|iwr|irm|Invoke-WebRequest|Invoke-RestMethod)\b[^\n]*?(\|\s*(sudo\s+)?((ba|z|da)?sh|node|python3?|perl|ruby|iex|Invoke-Expression)\b|(&&|;)\s*((ba|z)?sh|node|python3?|chmod|\.\/)|\|\s*cmd\b)|-(enc|EncodedCommand)\s+[A-Za-z0-9+\/=]{20,}|\biex\s*\(\s*(iwr|irm|\(?New-Object)/i;
      return lineScan(file, re, () => (file.kind === "doc" ? { severity: "medium", detail: "in documentation: do not paste it" } : {}));
    },
  },
  {
    id: "eval-dynamic", severity: "medium", title: "Runs text as code",
    why: "eval, new Function and the Function constructor turn a string into running code. Loaders use them to hide what they run behind encoded text. In a config file, a build script or a file you never asked to run, this is a strong warning sign.",
    docs: [{ title: "MDN: eval", url: "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/eval#never_use_direct_eval!" }, { title: "Trend research", url: SOURCES[1].url }],
    check(file) {
      if (!isCodeKind(file.kind) || file.kind === "shell") return [];
      return lineScan(file, /(?<![\w.$])eval\s*\(|new\s+Function\s*\(|(?<![\w.$])Function\s*\(\s*['"`]|\bvm\.(runIn\w+|Script)\b|\bsetTimeout\s*\(\s*['"`]/,
        () => (file.kind === "config" ? { severity: "high", detail: "in a config file" } : {}));
    },
  },
  {
    id: "base64-decode", severity: "medium", title: "Decodes hidden text",
    why: "atob and Buffer.from(…, 'base64') turn encoded text back into readable code or URLs. Combined with eval, a child process or a network call it is how loaders hide what they do. It is also common in harmless code, so read what happens to the result.",
    docs: [{ title: "Elastic research", url: SOURCES[2].url }, { title: "Microsoft advisory", url: SOURCES[0].url }],
    check(file) {
      if (!isCodeKind(file.kind)) return [];
      const hits = lineScan(file, /\batob\s*\(|Buffer\.from\([^)]*['"`]base64['"`]|\bfromBase64\b|b64decode\s*\(/);
      const combo = /(?<![\w.$])eval\s*\(|new\s+Function|child_process|execSync|\.exec\(|vm\.run/.test(file.text);
      return hits.map((h) => combo ? { ...h, severity: "high", detail: "this file also runs code from strings or starts processes" } : h);
    },
  },
  {
    id: "child-process", severity: "medium", title: "Starts other programs",
    why: "child_process lets JavaScript run shell commands. Config files (tailwind, postcss, next, eslint and similar) have no reason to do it; Trend reports malware appended to exactly those files.",
    docs: [{ title: "Node.js child_process", url: "https://nodejs.org/api/child_process.html" }, { title: "Trend research", url: SOURCES[1].url }],
    check(file) {
      if (!isCodeKind(file.kind) || file.kind === "shell") return [];
      return lineScan(file, /\b(require\s*\(\s*['"](node:)?child_process['"]\s*\)|from\s+['"](node:)?child_process['"]|import\s*\(\s*['"](node:)?child_process['"]\s*\)|\b(execSync|spawnSync|execFileSync)\s*\()/,
        () => (file.kind === "config" ? { severity: "high", detail: "in a config file" } : {}));
    },
  },
  {
    id: "network-in-config", severity: "high", title: "Network calls in a config file",
    why: "Build and lint config files should describe your project, not contact servers. A fetch or HTTP request in a file like tailwind.config.js is how a payload gets pulled down when you run the dev server.",
    docs: [{ title: "Trend research", url: SOURCES[1].url }, { title: "Socket research", url: SOURCES[3].url }],
    check(file) { return file.kind === "config" ? lineScan(file, NETWORK) : []; },
  },
  {
    id: "suspicious-host", severity: "medium", title: "Code talks to a throwaway or hidden-storage host",
    why: "Campaign write-ups describe payloads fetched from free app hosts (vercel.app and similar), URL shorteners, paste and JSON-storage sites, chat webhooks and blockchain RPC endpoints used as a place to park a payload. Plenty of honest projects use some of these hosts, so check what the request does.",
    docs: [{ title: "Microsoft advisory", url: SOURCES[0].url }, { title: "Socket research", url: SOURCES[3].url }],
    check(file) {
      if (file.kind === "lock" || file.kind === "other" || file.kind === "doc") return [];
      return lineScan(file, SUSPECT_HOSTS, (m, line) => (isCodeKind(file.kind) && (FETCH_CMD.test(line) || NETWORK.test(line)) ? { severity: "high", detail: m[1].slice(0, 80) } : { detail: m[1].slice(0, 80) }));
    },
  },
  {
    id: "obfuscated-js", severity: "high", title: "Obfuscated JavaScript",
    why: "Names like _0x3f2a, giant shuffled string arrays and while(!![]) loops come from JavaScript obfuscators. Code you are asked to review should be readable. The 2026 campaigns hide obfuscated code in config files.",
    docs: [{ title: "Microsoft advisory", url: SOURCES[0].url }, { title: "Trend research", url: SOURCES[1].url }],
    check(file) {
      if (!isCodeKind(file.kind) || file.kind === "shell") return [];
      const names = file.text.match(/\b_0x[0-9a-f]{3,6}\b/g);
      if ((names && names.length >= 3) || /while\s*\(\s*!!\s*\[\s*\]\s*\)/.test(file.text) || (file.text.match(/\\x[0-9a-f]{2}/gi) || []).length > 40) {
        const h = lineScan(file, /\b_0x[0-9a-f]{3,6}\b|while\s*\(\s*!!\s*\[\s*\]\s*\)|(\\x[0-9a-f]{2}){6}/i);
        return h.length ? h : [{ line: 1, snippet: "many hex-escaped strings" }];
      }
      return [];
    },
  },
  {
    id: "packed-line", severity: "medium", title: "Very long line or large encoded blob",
    why: "Minified or packed code in a file you would expect to read, or a long run of encoded characters, can hide a payload off the edge of the screen. Long lines in .min.js files and lockfiles are normal and are not checked.",
    docs: [{ title: "Trend research", url: SOURCES[1].url }, { title: "Elastic research", url: SOURCES[2].url }],
    check(file) {
      if (!isCodeKind(file.kind) || /\.min\.[cm]?js$/.test(file.path)) return [];
      const hits = [];
      file.lines.forEach((l, i) => {
        if (hits.length >= LIMITS.maxPerRuleFile) return;
        const blob = /[A-Za-z0-9+\/]{300,}={0,2}/.exec(l);
        if (blob) hits.push({ line: i + 1, snippet: snippetOf(l, blob.index), detail: "long run of base64-looking text", severity: file.kind === "config" ? "high" : "medium" });
        else if (l.length > LIMITS.longLine) hits.push({ line: i + 1, snippet: snippetOf(l, 0), detail: `${l.length} characters on one line`, severity: file.kind === "config" ? "high" : "medium" });
      });
      return hits;
    },
  },
  {
    id: "whitespace-padding", severity: "high", title: "Code pushed off-screen with spaces",
    why: "Trend reports malicious code placed after a long run of spaces or tabs on an ordinary line, so it sits past the edge of the editor and is easy to miss in review or in a diff.",
    docs: [{ title: "Trend research", url: SOURCES[1].url }],
    check(file) { return isCodeKind(file.kind) && file.kind !== "shell" ? lineScan(file, /\S[ \t]{60,}\S/) : []; },
  },
  {
    id: "hidden-unicode", severity: "high", title: "Hidden or direction-changing characters",
    why: "Bidirectional controls can make code display differently from how it runs, and zero-width or tag characters can hide text. Shown here as <U+XXXX>. Source files rarely need any of them.",
    docs: [{ title: "Trojan Source", url: "https://trojansource.codes/" }],
    check(file) {
      if (file.kind === "lock") return [];
      const out = [];
      file.lines.forEach((l, i) => {
        if (out.length >= LIMITS.maxPerRuleFile) return;
        const m = /[‪-‮⁦-⁩]|[​-‏⁠⁤﻿]|[\u{e0000}-\u{e007f}]/u.exec(i === 0 ? l.replace(/^﻿/, "") : l);
        if (m) out.push({ line: i + 1, snippet: snippetOf(l, m.index), severity: /[‪-‮⁦-⁩]/.test(m[0]) ? "high" : "medium" });
      });
      return out;
    },
  },
  {
    id: "remote-dependency", severity: "medium", title: "Dependency from a URL, git repo or unusual registry",
    why: "Packages normally come from the npm registry. A dependency pulled from a git address or a web URL, a custom registry in .npmrc, or lockfile entries resolved from other hosts bypass the registry's checks and can change without a version bump.",
    docs: [{ title: "package.json dependencies", url: "https://docs.npmjs.com/cli/v10/configuring-npm/package-json#dependencies" }, { title: ".npmrc", url: "https://docs.npmjs.com/cli/v10/configuring-npm/npmrc" }, { title: "Socket research", url: SOURCES[3].url }],
    check(file) {
      const out = [];
      if (file.kind === "pkg") {
        const pkg = parseJson(file.text);
        for (const sec of ["dependencies", "devDependencies", "optionalDependencies"]) {
          for (const [name, spec] of Object.entries((pkg && pkg[sec]) || {})) {
            if (typeof spec !== "string") continue;
            if (/^(git(\+\w+)?:|github:|gitlab:|bitbucket:|gist:|https?:|[\w.-]+\/[\w.-]+(#.*)?$)/i.test(spec))
              out.push({ line: lineOfText(file.lines, `"${name}"`), snippet: clean(`"${name}": "${spec}"`), severity: /^http:/i.test(spec) ? "high" : "medium", detail: `${sec} entry is not from the npm registry` });
          }
        }
      } else if (file.kind === "rc") {
        out.push(...lineScan(file, /^\s*(@[\w-]+:)?registry\s*=\s*(?!https?:\/\/registry\.(npmjs\.org|yarnpkg\.com)\/?\s*$)\S+|npmRegistryServer\s*:\s*(?!["']?https:\/\/registry\.(npmjs\.org|yarnpkg\.com))\S+|^\s*script-shell\s*=|^\s*node-options\s*=/i, () => ({ severity: "high" })));
      } else if (file.kind === "lock") {
        const seen = new Set();
        file.lines.forEach((l, i) => {
          const m = /(?:resolved|tarball)["']?\s*[:=]?\s*["']?((?:git\+)?[a-z+]+:\/\/([^\/"'\s#]+)[^"'\s]*)/i.exec(l);
          if (!m || seen.size >= LIMITS.maxPerRuleFile) return;
          if (/^(registry\.npmjs\.org|registry\.yarnpkg\.com)$/i.test(m[2].split("@").pop())) return;
          if (seen.has(m[2])) return; seen.add(m[2]);
          out.push({ line: i + 1, snippet: snippetOf(l, m.index), detail: `lockfile resolves a package from ${m[2]}` });
        });
      }
      return out;
    },
  },
  {
    id: "typosquat-name", severity: "medium", title: "Dependency name close to a popular package",
    why: "Attackers publish packages whose names differ from a famous one by a letter, a dash or a swapped character, hoping you install the wrong one. This uses a small built-in list, so it only catches near-misses of well-known names. Check that the name is the one you meant.",
    docs: [{ title: "Socket research", url: SOURCES[3].url }, { title: "npm package page", url: "https://www.npmjs.com/" }],
    check(file) {
      if (file.kind !== "pkg") return [];
      const pkg = parseJson(file.text); const out = [];
      for (const sec of ["dependencies", "devDependencies", "optionalDependencies"]) {
        for (const name of Object.keys((pkg && pkg[sec]) || {})) {
          const near = nearPopular(name);
          if (near) out.push({ line: lineOfText(file.lines, `"${name}"`), snippet: clean(`"${name}" (looks like "${near}")`), detail: `${sec} entry` });
        }
      }
      return out;
    },
  },
  {
    id: "binary-file", severity: "high", title: "Executable or disguised binary committed",
    why: "A take-home project is source code. Executables, installers, scripts for Windows, native libraries, or an image or font file that is really an executable (Trend reports payloads bundled as fake fonts and images) have no place in one.",
    docs: [{ title: "Trend research", url: SOURCES[1].url }, { title: "Elastic research", url: SOURCES[2].url }],
    check(file) {
      const e = ext(file.path), h = file.head || [];
      const magic = (h[0] === 0x4d && h[1] === 0x5a) ? "Windows executable (MZ)" : (h[0] === 0x7f && h[1] === 0x45 && h[2] === 0x4c && h[3] === 0x46) ? "Linux executable (ELF)" :
        ([0xfe, 0xca, 0xcf].includes(h[0]) && [0xed, 0xfa, 0xbe].includes(h[1]) && [0xfa, 0xed, 0xce, 0xfe, 0xba].includes(h[2])) ? "macOS executable (Mach-O)" : "";
      if (magic && (DISGUISE_EXT.has(e) || !BIN_EXEC.has(e))) return [{ line: 0, snippet: `${file.path}: contents are a ${magic}`, detail: "file name and contents do not match" }];
      if (BIN_EXEC.has(e) && !["sh", "bat", "cmd", "ps1"].includes(e)) return [{ line: 0, snippet: file.path, severity: e === "node" ? "medium" : "high", detail: `.${e} file` }];
      if (e === "node") return [{ line: 0, snippet: file.path, severity: "medium", detail: "native Node addon" }];
      if (["bat", "cmd", "ps1"].includes(e) && !isVendor(file.path)) return [{ line: 0, snippet: file.path, severity: "medium", detail: `${e} script (read it before running)` }];
      return [];
    },
  },
  {
    id: "svg-comment-payload", severity: "medium", title: "Large encoded comment inside an image file",
    why: "Elastic documented fake take-home repos that split a payload into base64 fragments inside HTML comments in SVG files. A real SVG icon almost never has a long comment of encoded text.",
    docs: [{ title: "Elastic research", url: SOURCES[2].url }],
    check(file) {
      if (ext(file.path) !== "svg") return [];
      const out = [];
      file.lines.forEach((l, i) => { if (out.length < LIMITS.maxPerRuleFile && /<!--[^>]{0,40}?[A-Za-z0-9+\/=]{150,}/.test(l)) out.push({ line: i + 1, snippet: snippetOf(l, l.indexOf("<!--")) }); });
      return out;
    },
  },
  {
    id: "git-settings", severity: "low", title: "Git settings that can change what you receive",
    why: "A .gitattributes filter or a .gitmodules submodule pulls code from elsewhere or runs a command when files are checked out. Plain git clone does not run repo code, but a later submodule update or checkout can fetch from the listed URL.",
    docs: [{ title: "gitattributes", url: "https://git-scm.com/docs/gitattributes" }, { title: "gitmodules", url: "https://git-scm.com/docs/gitmodules" }],
    check(file) {
      const b = base(file.path);
      if (b === ".gitattributes") return lineScan(file, /\b(filter|diff|merge)=\S+/);
      if (b === ".gitmodules") return lineScan(file, /^\s*url\s*=/);
      return [];
    },
  },
];

export const RULE_BY_ID = Object.fromEntries(RULES.map((r) => [r.id, r]));

function lev(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
export function nearPopular(name) {
  const n = name.toLowerCase();
  if (POPULAR.includes(n) || NEIGHBOURS.has(n) || n.startsWith("@")) return null;
  const flat = n.replace(/[-_.]/g, "");
  for (const p of POPULAR) {
    if (p.length < 5) continue;
    if (flat === p.replace(/[-_.]/g, "")) return p;
    const lim = p.length >= 9 ? 2 : 1;
    if (Math.abs(p.length - n.length) <= lim && lev(n, p) <= lim && n[0] === p[0]) return p;
  }
  return null;
}

export function makeFile(path, text, size, head) {
  const kind = classify(path);
  return { path, kind, size: size ?? (text ? text.length : 0), head, text: text ?? "", lines: text == null ? [] : text.split(/\r\n|\r|\n/) };
}

// files: [{path, text?, size?, head?: number[]}]. text omitted for files that were not read.
export function scanFiles(files, rules = RULES) {
  const findings = [];
  for (const f of files) {
    if (isVendor(f.path)) continue;
    const file = makeFile(f.path, f.text, f.size, f.head);
    for (const rule of rules) {
      let hits = [];
      try { hits = rule.check(file) || []; } catch { hits = []; }
      for (const h of hits) findings.push({ ruleId: rule.id, severity: h.severity || rule.severity, path: file.path, line: h.line ?? 0, snippet: h.snippet, detail: h.detail || "" });
    }
  }
  findings.sort((a, b) => SEV_ORDER[a.severity] - SEV_ORDER[b.severity] || a.path.localeCompare(b.path) || a.line - b.line);
  return findings;
}

export function verdict(findings, notes = {}) {
  const n = findings.length;
  const high = findings.filter((f) => f.severity === "high").length;
  const caveat = notes.partial ? " Some files were not read (see the list below), so this covers less than the whole repo." : "";
  if (!n) return { level: "none", headline: "Nothing from this list found. That is not a guarantee.", body: "The rules look for known tricks, not every possible one. Run unknown code only in a disposable VM or container with no credentials." + caveat };
  return { level: high ? "high" : "medium", headline: `Found ${n} thing${n === 1 ? "" : "s"} to look at${high ? `, ${high} of them high priority` : ""}.`,
    body: "A finding is a reason to read that code, not proof of malware. Do not run npm install, npm run or open the folder in an editor until you have read the listed files." + caveat };
}

// Which repo paths are worth reading. tree: [{path, size, type}] with type "blob". Returns {fetch: [paths], binaries: [entries], skipped}.
export function pickFiles(tree, { maxFiles = 40, maxBytes = 400_000 } = {}) {
  const blobs = tree.filter((t) => t.type === "blob" && !isVendor(t.path));
  const prio = (p) => {
    const k = classify(p), depth = p.split("/").length, b = base(p);
    if (k === "vscode" || k === "devcontainer") return 0;
    if (k === "pkg") return depth === 1 ? 1 : 3;
    if (k === "rc" || b === ".gitattributes" || b === ".gitmodules") return 2;
    if (k === "config") return 4;
    if (k === "ci" && /\.ya?ml$/.test(p)) return 5;
    if (k === "script" && depth === 1) return 6;
    if (k === "shell" && depth === 1) return 6;
    if (k === "lock" && depth === 1) return 7;
    if (b.toLowerCase() === "readme.md" && depth === 1) return 8;
    if (ext(p) === "svg") return 9;
    return -1;
  };
  const cand = blobs.map((t) => ({ ...t, p: prio(t.path) })).filter((t) => t.p >= 0).sort((a, b) => a.p - b.p || a.path.localeCompare(b.path));
  const svgs = []; const fetch = []; const skipped = [];
  for (const t of cand) {
    const cap = t.p === 7 ? 3_000_000 : maxBytes;
    if (t.size > cap) { skipped.push({ path: t.path, reason: "too large to read" }); continue; }
    if (t.p === 9) { if (svgs.length >= 5) continue; svgs.push(t.path); }
    if (fetch.length >= maxFiles) { skipped.push({ path: t.path, reason: "file budget reached" }); continue; }
    fetch.push(t.path);
  }
  const binaries = blobs.filter((t) => { const e = ext(t.path); return BIN_EXEC.has(e) || e === "node"; });
  return { fetch, binaries, skipped };
}

// Script files named in package.json scripts (node server/index.js, nodemon app.js ...), for a second fetch pass.
export function scriptTargets(pkgText, dir = "") {
  const pkg = parseJson(pkgText); const out = new Set();
  for (const cmd of Object.values((pkg && pkg.scripts) || {})) {
    if (typeof cmd !== "string") continue;
    for (const m of cmd.matchAll(/(?:^|[\s&;|])(?:node|nodemon|ts-node|tsx|bun|deno run|python3?|sh|bash)\s+(?:-[-\w=]+\s+)*([\w@./-]+\.(?:[cm]?js|ts|py|sh))/g)) {
      const p = m[1].replace(/^\.\//, "");
      if (!p.includes("..") && !p.startsWith("/")) out.add((dir ? dir + "/" : "") + p);
    }
  }
  return [...out];
}

export function parseGithubUrl(input) {
  const m = /^\s*(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?(?:\/.*)?\s*$/.exec(input || "");
  return m ? { owner: m[1], repo: m[2] } : null;
}

export function report(findings) {
  const by = {}; for (const f of findings) (by[f.ruleId] ||= []).push(f);
  return Object.entries(by).map(([id, list]) => ({ rule: RULE_BY_ID[id], list, severity: list.reduce((m, f) => (SEV_ORDER[f.severity] < SEV_ORDER[m] ? f.severity : m), "low") }))
    .sort((a, b) => SEV_ORDER[a.severity] - SEV_ORDER[b.severity]);
}
