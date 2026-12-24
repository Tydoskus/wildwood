#!/usr/bin/env node
/**
 * Run from the repository root with a Spline2D lab-1 export and the unpacked Web SDK.
 * node scripts/bake-dragon-motion.mjs path/to/Dragon.splinepack path/to/sdk [output.json]
 *
 * Use the Web SDK 0.1.0-rc.2 core to sample bone transforms offline. No WebGL context,
 * editor, SDK binaries or independent animation clock are needed in the game.
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const [pack, sdk, output = "src/game/runtime/boss/dragon-motion.json"] = process.argv.slice(2);
if (!sdk || !pack) throw new Error("Expected a Dragon.splinepack file and a Web SDK folder");

const { default: initialize } = await import(pathToFileURL(join(sdk, "core.mjs")));
const module = await WebAssembly.compile(await readFile(join(sdk, "core.wasm")));
const core = await initialize({
  instantiateWasm(imports, ready) { ready(new WebAssembly.Instance(module, imports), module); },
});

// The lab-1 JS player couples loading to WebGL. Use its core interface to evaluate a pose without textures.
function invoke(bytes, handle) {
  const ptr = core._malloc(bytes.length);
  if (!ptr) throw new Error("Spline2D could not allocate the input buffer");
  try {
    core.HEAPU8.set(bytes, ptr);
    const address = handle ? core._rw_call(handle, ptr, bytes.length) : core._rw_open(ptr, bytes.length);
    const result = JSON.parse(core.UTF8ToString(address));
    if (result.error) throw new Error(result.error);
    return result;
  } finally {
    core._free(ptr);
  }
}

const handle = invoke(await readFile(pack));
const command = (...args) => invoke(Buffer.from(JSON.stringify(args)), handle);
const degrees = matrix => -Math.atan2(matrix[1], matrix[0]) * 180 / Math.PI;

function sample({ clips, names, types }, name) {
  const find = (type, label) => {
    const id = Object.keys(types).find(id => types[id] === type && names[id] === label);
    if (!id) throw new Error(`Missing Dragon ${type} ${label}`);
    return id;
  };
  const clip = find("clip", name);
  const ids = ["left", "right", "chest", "head"].map(bone => find("bone", bone));
  const { duration, loop } = clips[clip];
  if (!(duration > 0 && duration <= 60)) throw new Error(`Invalid duration for ${name}`);
  command("play", clip, 0, loop, 1);
  const steps = Math.ceil(duration * 25);
  const samples = [];
  for (let i = 0; i <= steps; i++) {
    const { bones } = command("seek", duration * i / steps);
    const [left, right, chest, head] = ids.map(id => bones[id]);
    const pose = name === "watch"
      ? [degrees(left), degrees(right), -chest[5], head[4], -head[5], degrees(head)]
      : [degrees(right), 45 - head[5], degrees(head)];
    if (!pose.every(Number.isFinite)) throw new Error(`Invalid pose in ${name} at sample ${i}`);
    samples.push(pose.map(value => Math.round(value * 100) / 100));
  }
  return { duration, samples };
}

try {
  const info = command("info");
  const clips = ["brace", "hit", "watch"].map(name => {
    const { duration, samples } = sample(info, name);
    const rows = samples.map(row => "      [" + row.join(", ") + "]").join(",\n");
    return `  "${name}": {\n    "duration": ${duration},\n    "samples": [\n${rows}\n    ]\n  }`;
  });
  await writeFile(output, "{\n" + clips.join(",\n") + "\n}\n");
  console.log(`Baked Dragon motion to ${output}`);
} finally {
  core._rw_close(handle);
}
