// Installs Panelo UI items (https://github.com/raycanvas-ai/paneloui, MIT) from its shadcn
// registry into ./components, the same files `npx shadcn add @panelo/<item>` would write,
// without needing a Next.js project. Prints the npm packages they need.
//   node scripts/add-panelo.mjs stats-1 trends-chart
import fs from "node:fs";
import path from "node:path";

const seen = new Set();
const deps = new Set();
const css = [];
async function add(ref) {
  const url = ref.startsWith("http") ? ref : `https://www.paneloui.com/r/${ref}.json`;
  if (seen.has(url)) return;
  seen.add(url);
  const item = await (await fetch(url)).json();
  for (const d of item.dependencies || []) deps.add(d);
  if (item.cssVars || item.css) css.push({ name: item.name, cssVars: item.cssVars, css: item.css });
  for (const f of item.files || []) {
    const target = f.target || f.path;
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, f.content);
    console.log("wrote", target);
  }
  for (const r of item.registryDependencies || []) await add(r);
}
for (const name of process.argv.slice(2)) await add(name);
fs.writeFileSync("components/panelo-ui/theme.json", JSON.stringify(css, null, 1));
console.log("\nnpm packages:", [...deps].join(" "));
