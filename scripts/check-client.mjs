import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const npm = (label, script) => [label, "npm", ["run", "--silent", script]];

/** Local checks only. No version changes, network publication or staging. */
export async function checkClient({ quick = false, server = false } = {}, run = parallel) {
  await run([
    npm("release files", "check:release"),
    ["Android OTA coverage", "node", ["mobile/scripts/ota/watch.mjs", "--preflight"]],
    npm("client typecheck", "typecheck:coop"),
    npm("balance typecheck", "typecheck:balance"),
    ...(server ? [npm("server typecheck", "typecheck:server")] : []),
    ...(quick ? [] : [npm("unit tests", "test:unit")]),
  ]);
  // build:client already fingerprints and verifies the resulting assets.
  await run([npm("client build", "build:client"), npm("balance scenarios", "test:balance")]);
}

/** Runs commands side by side; prints each one's result as it finishes. */
async function parallel(tasks) {
  const results = await Promise.all(tasks.map(([label, command, args]) => new Promise(done => {
    const child = spawn(command, args, { cwd: root, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    child.on("error", error => { output += error.message; });
    child.stdout.on("data", chunk => { output += chunk; });
    child.stderr.on("data", chunk => { output += chunk; });
    child.on("close", code => {
      console.log(`  ${code === 0 ? "✓" : "✗"} ${label}`);
      done({ label, ok: code === 0, output });
    });
  })));
  const failed = results.filter(result => !result.ok);
  for (const { label, output } of failed) console.error(`\n--- ${label} ---\n${output.trim().split("\n").slice(-25).join("\n")}`);
  if (failed.length) throw new Error(`Checks failed: ${failed.map(result => result.label).join(", ")}. Nothing was shipped.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await checkClient();
}
