/** Bundle the extension into dist/. `--watch` rebuilds on changes in src/ and static/. */
import { cp, mkdir, rm } from "node:fs/promises";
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
