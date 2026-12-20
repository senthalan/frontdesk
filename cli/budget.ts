// Size budgets for what the landing page downloads, checked after a build.
//
//   npm run build && npm run budget
//
// The landing JavaScript (the entry chunk plus what index.html preloads) has
// a hard budget: going over fails, because it's code we control. Data files
// depend on the project's size, so their budgets only warn (dist/data exists
// only after a sync).

import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { gzipSync } from "node:zlib";

const DIST = "dist";
const KB = 1024;
// gzipped bytes
const LANDING_JS = 80 * KB;
const LANDING_DATA = 150 * KB; // config + manifest + pr-board + overview
const PER_FILE: Record<string, number> = { "config.json": 10 * KB, "overview.json": 50 * KB, "pr-board.json": 100 * KB };

const gz = async (file: string) => gzipSync(await readFile(file)).length;
const kb = (n: number) => `${(n / KB).toFixed(1)} KB`;

async function main() {
  const html = await readFile(path.join(DIST, "index.html"), "utf8");
  const js = [...html.matchAll(/<(?:script[^>]+src|link[^>]+rel="modulepreload"[^>]+href)="\.?\/?([^"]+\.js)"/g)].map((m) => m[1]);
  let landing = 0;
  for (const f of new Set(js)) landing += await gz(path.join(DIST, f));
  let failed = false;
  const line = (ok: boolean, what: string, size: number, budget: number, hard: boolean) => {
    const mark = ok ? "ok  " : hard ? "FAIL" : "warn";
    console.log(`${mark} ${what}: ${kb(size)} gzipped (budget ${kb(budget)})`);
    if (!ok && hard) failed = true;
    if (!ok && !hard && process.env.GITHUB_ACTIONS) console.log(`::warning::${what} is ${kb(size)} gzipped, over its ${kb(budget)} budget`);
  };
  line(landing <= LANDING_JS, `landing JS (${js.length} file${js.length === 1 ? "" : "s"})`, landing, LANDING_JS, true);

  const dataDir = path.join(DIST, "data");
  const files = await readdir(dataDir).catch(() => [] as string[]);
  if (files.length) {
    let data = 0;
    for (const f of ["config.json", "manifest.json", "pr-board.json", "overview.json"]) {
      if (!files.includes(f)) continue;
      const n = await gz(path.join(dataDir, f));
      data += n;
      if (PER_FILE[f]) line(n <= PER_FILE[f], f, n, PER_FILE[f], false);
    }
    line(data <= LANDING_DATA, "landing data", data, LANDING_DATA, false);
    for (const f of files.filter((f) => f.endsWith(".json") && !(f in PER_FILE) && f !== "manifest.json" && f !== "state.json").sort()) {
      console.log(`     ${f}: ${kb(await gz(path.join(dataDir, f)))} gzipped (loaded when a view needs it)`);
    }
  } else {
    console.log("     no dist/data (run a sync first to check data sizes)");
  }
  if (failed) process.exit(1);
}

main();
