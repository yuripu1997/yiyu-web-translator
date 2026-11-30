import { build } from "esbuild";
import { cp, mkdir, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const watch = process.argv.includes("--watch");

await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });

const entries = {
  // 文件名与 0.1.x 的 background.js 不同：Chrome 按脚本地址缓存 Service Worker，
  // 原地覆盖升级时同名文件可能继续执行缓存的旧代码
  sw: "src/background/service-worker.js",
  content: "src/content/index.js",
  popup: "src/popup/main.jsx",
  options: "src/options/main.jsx",
};

const options = {
  entryPoints: Object.fromEntries(Object.entries(entries)
    .filter(([, file]) => existsSync(path.join(root, file)))
    .map(([name, file]) => [name, path.join(root, file)])),
  outdir: dist,
  bundle: true,
  format: "iife",
  target: ["chrome116"],
  jsx: "automatic",
  jsxImportSource: "preact",
  legalComments: "none",
  minify: !watch,
  sourcemap: watch ? "inline" : false,
  logLevel: "info",
  loader: { ".svg": "text" },
};

const staticFiles = [
  ["manifest.json", "manifest.json"],
  ["src/popup/popup.html", "popup.html"],
  ["src/options/options.html", "options.html"],
  ["src/ui/base.css", "base.css"],
  ["src/popup/popup.css", "popup.css"],
  ["src/options/options.css", "options.css"],
];

async function copyStatic() {
  for (const [from, to] of staticFiles) {
    if (existsSync(path.join(root, from))) await cp(path.join(root, from), path.join(dist, to));
  }
  for (const dir of ["icons", "_locales"]) {
    if (existsSync(path.join(root, dir))) await cp(path.join(root, dir), path.join(dist, dir), { recursive: true });
  }
}

if (watch) {
  const { context } = await import("esbuild");
  const ctx = await context(options);
  await copyStatic();
  await ctx.watch();
  console.log("Watching…");
} else {
  await build(options);
  await copyStatic();
  console.log(`\nBuild complete: ${dist}`);
}
