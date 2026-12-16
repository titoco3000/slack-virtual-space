/** Bundle the extension into dist/. `--watch` rebuilds on changes in src/ and static/. */
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { watch } from "node:fs";

const root = new URL("..", import.meta.url).pathname;
const out = `${root}dist`;

async function build() {
  const started = performance.now();
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  const result = await Bun.build({
    entrypoints: [`${root}src/content.ts`, `${root}src/main-world.ts`, `${root}src/background.ts`],
    outdir: out,
    target: "browser",
    format: "iife",
    minify: true,
    sourcemap: "linked",
    // The Chime SDK bundles AWS SDK code that reads process.env and Node's `global`; a page has
    // neither (`"document" in global` threw on huddle join).
    define: { "process.env.NODE_ENV": '"production"', "process.env": "{}", global: "globalThis" },
  });
  if (!result.success) {
    for (const log of result.logs) console.error(log);
    return false;
  }
  await cp(`${root}static`, out, { recursive: true });
  // The extension can't list its own files, so give it the list.
  const files = (await readdir(`${out}/tileset`, { recursive: true })).filter((f) => /\.(png|json)$/.test(f));
  await writeFile(`${out}/tileset/files.json`, JSON.stringify(files.sort()));
  // package.json holds the version (make release bumps it); Chrome reads it from the manifest.
  const { version } = JSON.parse(await readFile(`${root}package.json`, "utf8"));
  const manifest = JSON.parse(await readFile(`${out}/manifest.json`, "utf8"));
  await writeFile(`${out}/manifest.json`, JSON.stringify({ ...manifest, version }, null, 2));
  console.log(`built dist/ in ${Math.round(performance.now() - started)} ms`);
  return true;
}

const ok = await build();
if (process.argv.includes("--watch")) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  for (const dir of ["src", "static"]) {
    watch(`${root}${dir}`, { recursive: true }, () => {
      clearTimeout(timer);
      timer = setTimeout(() => void build(), 100);
    });
  }
  console.log("watching src/ and static/ (reload the extension in chrome://extensions after changes)");
} else if (!ok) process.exit(1);
