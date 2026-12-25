#!/usr/bin/env node
/**
 * Run from the repository root with a Spline2D lab-1 export and the unpacked Web SDK.
 * node scripts/bake-scorpion-motion.mjs path/to/Scorpion.splinepack path/to/sdk [output.json]
 *
 * Use the Web SDK 0.1.0-rc.2 core to sample bone transforms offline. No WebGL context,
 * editor, SDK binaries or independent animation clock are needed in the game.
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const [pack, sdk, output = "src/game/runtime/boss/scorpion-motion.json"] = process.argv.slice(2);
if (!sdk || !pack) throw new Error("Expected a Scorpion.splinepack file and a Web SDK folder");

const { default: initialize } = await import(pathToFileURL(join(sdk, "core.mjs")));
const module = await WebAssembly.compile(await readFile(join(sdk, "core.wasm")));
const core = await initialize({
  instantiateWasm(imports, ready) {
    ready(new WebAssembly.Instance(module, imports), module);
  },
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
const degrees = (matrix) => (-Math.atan2(matrix[1], matrix[0]) * 180) / Math.PI;

const rig = JSON.parse(await readFile(join(import.meta.dirname, "../src/game/runtime/boss/scorpion-rig.json")));
const motion = {};
try {
  const { types, names, clips } = command("info");
  function find(type, name) {
    const id = Object.keys(types).find((id) => types[id] === type && names[id] === name);
    if (!id) throw Error("Missing " + type + " " + name);
    return id;
  }
  const ids = rig.bones.map((p) => find("bone", p.id));
  for (const name of ["watch", "hit", "venom", "slam", "fall"]) {
    const clip = find("clip", name),
      { duration, loop } = clips[clip];
    command("play", clip, 0, loop, 1);
    const frames = Math.ceil(duration * (name === "watch" ? 24 : 60)),
      poses = [];
    for (let i = 0; i <= frames; i++) {
      const { bones } = command("seek", (duration * i) / frames);
      const body = bones[ids[1]];
      // Local angles are additive. Keep child joints attached when blending actions.
      const angles = rig.bones.map(({ parent }, k) => {
        const world = degrees(bones[ids[k]]),
          parentIndex = rig.bones.findIndex((p) => p.id === parent);
        const angle = world - (parent ? degrees(bones[ids[parentIndex]]) : 0);
        return ((angle + 540) % 360) - 180;
      });
      const pose = [body[4], 112 - body[5], ...angles];
      if (!pose.every(Number.isFinite)) throw Error("Invalid " + name + " sample " + i);
      poses.push(pose.map((v) => Math.round(v * 100) / 100));
    }
    console.log(name, duration, poses.length, "poses");
    motion[name] = { duration, poses };
  }
  const baked = Object.entries(motion).map(([name, { duration, poses }]) => {
    const rows = poses.map((row) => "      " + JSON.stringify(row)).join(",\n");
    return '  "' + name + '": {\n    "duration": ' + duration + ',\n    "poses": [\n' + rows + "\n    ]\n  }";
  });
  await writeFile(output, "{\n" + baked.join(",\n") + "\n}\n");
} finally {
  core._rw_close(handle);
}
