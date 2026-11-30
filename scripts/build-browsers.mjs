#!/usr/bin/env node
import { cp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import path from "node:path";

const root = process.cwd();
const manifest = JSON.parse(await readFile(path.join(root, "manifest.json"), "utf8"));
const version = manifest.version;
const releaseDir = path.join(root, "release");
const chromiumDir = path.join(releaseDir, "chromium");
const firefoxDir = path.join(releaseDir, "firefox");

await rm(releaseDir, { recursive: true, force: true });
await mkdir(releaseDir, { recursive: true });
await cp(path.join(root, "dist"), chromiumDir, { recursive: true });
await cp(path.join(root, "dist"), firefoxDir, { recursive: true });

// Firefox build: add a Gecko identity and use MV3-compatible optional host permissions.
const firefoxManifest = { ...manifest };
firefoxManifest.browser_specific_settings = {
  gecko: {
    id: "yiyu@yiyu.dev",
    strict_min_version: "128.0",
  },
};
// Firefox MV3 不支持 service_worker，改用后台脚本
firefoxManifest.background = { scripts: [manifest.background.service_worker] };
delete firefoxManifest.minimum_chrome_version;
if (firefoxManifest.optional_host_permissions) {
  firefoxManifest.optional_permissions = firefoxManifest.optional_host_permissions;
  delete firefoxManifest.optional_host_permissions;
}
await writeFile(
  path.join(firefoxDir, "manifest.json"),
  `${JSON.stringify(firefoxManifest, null, 2)}\n`,
  "utf8",
);

const chromiumZip = path.join(releaseDir, `yiyu-chromium-v${version}.zip`);
const firefoxZip = path.join(releaseDir, `yiyu-firefox-v${version}.zip`);
execFileSync("zip", ["-qr", chromiumZip, "."], { cwd: chromiumDir });
execFileSync("zip", ["-qr", firefoxZip, "."], { cwd: firefoxDir });

const README = `# 译语 ${version}\n\n- yiyu-chromium-v${version}.zip — Chrome / Edge / Brave 等 Chromium 浏览器（在 Chrome 149 上测试）\n- yiyu-firefox-v${version}.zip — Firefox 实验版，未测试，需在 about:debugging 临时载入\n`;
await writeFile(path.join(releaseDir, "README.md"), README, "utf8");

const entries = [];
for (const file of [chromiumZip, firefoxZip]) {
  if (!existsSync(file)) continue;
  const bytes = await readFile(file);
  entries.push(`${createHash("sha256").update(bytes).digest("hex")}  ${path.basename(file)}`);
}
await writeFile(path.join(releaseDir, "SHA256SUMS"), `${entries.join("\n")}\n`, "utf8");
console.log(entries.join("\n"));
