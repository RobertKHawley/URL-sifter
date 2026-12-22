import { build } from "esbuild";
import { access, copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const projectRoot = resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const browserArg = args.find((arg) => arg.startsWith("--browser="))?.split("=")[1];
const browsers = browserArg ? [browserArg] : ["chrome", "firefox"];

for (const browser of browsers) {
  if (browser !== "chrome" && browser !== "firefox") {
    throw new Error(`Unknown browser: ${browser}`);
  }

  const outDir = resolve(projectRoot, `dist/${browser}`);
  await mkdir(outDir, { recursive: true });

  const pkg = JSON.parse(await readFile(resolve(projectRoot, "package.json"), "utf8"));
  const manifest = JSON.parse(
    await readFile(resolve(projectRoot, `manifests/${browser}.json`), "utf8"),
  );
  manifest.version = pkg.version;
  await writeFile(resolve(outDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);

  const target = browser === "firefox" ? "firefox121" : "chrome116";

  for (const [entry, outfile] of [
    ["src/content/index.ts", "content.js"],
    ["src/background/index.ts", "background.js"],
  ]) {
    await build({
      entryPoints: [resolve(projectRoot, entry)],
      outfile: resolve(outDir, outfile),
      bundle: true,
      format: "iife",
      platform: "browser",
      target,
      sourcemap: false,
      minify: false,
      legalComments: "none",
      define: {
        "process.env.NODE_ENV": JSON.stringify("production"),
      },
      logLevel: "warning",
    });
  }

  for (const icon of ["icon16.png", "icon32.png", "icon48.png", "icon128.png"]) {
    await access(resolve(outDir, "icons", icon));
  }

  for (const notice of ["LICENSE", "THIRD_PARTY_NOTICES.md"]) {
    await copyFile(resolve(projectRoot, notice), resolve(outDir, notice));
  }

  console.log(`Built ${browser} extension in dist/${browser}`);
}
