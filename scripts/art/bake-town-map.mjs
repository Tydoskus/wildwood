#!/usr/bin/env node
// Bakes the small picture of the whole Town that the minimap and the World Map show. Headless Chrome draws it with the
// game's own painters (the visual-check harness's town-map-bake scene); it is saved to public/assets/wildstat/town-map.webp.
// Run it whenever the Town's layout or art changes.
//
//   node scripts/art/bake-town-map.mjs [--no-build]
import { createRequire } from "node:module";
import { join } from "node:path";
import { buildHarness, cleanup, cleanupAsync, connect, launchChrome, portFree, repo, startServer, waitFor } from "../../tools/visual-check/chrome-runner.mjs";

const sharp = createRequire(import.meta.url)("sharp");
const BUILD_DIR = join(repo, "local-data/visual-check-build-bake");
const PORT = 4537, CDP_PORT = 9371;

async function main() {
  if (!(await portFree(PORT)) || !(await portFree(CDP_PORT))) throw new Error(`Port ${PORT} or ${CDP_PORT} is in use`);
  if (!process.argv.includes("--no-build")) buildHarness(BUILD_DIR);
  const { server } = await startServer(PORT, [BUILD_DIR, join(repo, "public")]);
  cleanup.server = server;
  const { target } = await launchChrome(CDP_PORT, join(repo, "local-data/.bake-chrome-profile"));
  const cdp = await connect(target.webSocketDebuggerUrl);
  cleanup.cdp = cdp;
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("Page.navigate", { url: `http://127.0.0.1:${PORT}/visual-check.html#town-map-bake` });
  const evaluate = async expression => (await cdp.send("Runtime.evaluate", { expression, returnByValue: true })).result.value;
  await waitFor(() => evaluate("window.__visualReady === true"), 60_000, "the Town");
  const failed = await evaluate("window.__visualError ?? null");
  if (failed) throw new Error(failed);
  const png = Buffer.from((await evaluate("window.__townMapBake")).split(",")[1], "base64");
  await cleanupAsync();
  const { width, height, size } = await sharp(png).removeAlpha().webp({ quality: 82, effort: 6 }).toFile(join(repo, "public/assets/wildstat/town-map.webp"));
  console.log(`The Town at ${width}x${height}, ${Math.round(size / 1024)} KB`);
}

main().catch(async error => { console.error(error); await cleanupAsync(); process.exit(1); });
