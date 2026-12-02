/**
 * The Chime SDK pulls in Node stream polyfills that call `process.nextTick` and friends without
 * checking for `process`. Give them a minimal browser one. This runs in the content script's
 * isolated world, so Slack's page never sees it. Import it before anything else.
 */
const g = globalThis as { process?: unknown };
g.process ??= {
  browser: true,
  env: {},
  version: "",
  versions: {},
  platform: "browser",
  cwd: () => "/",
  nextTick: (fn: (...args: unknown[]) => void, ...args: unknown[]) => queueMicrotask(() => fn(...args)),
};
