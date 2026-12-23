// Draws flat, thick-outlined game art in VectorCraft through its MCP server (brew install vectorcraft-cli).
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createInterface } from "node:readline";
import { dirname, resolve } from "node:path";

export const INK = "#15181b";
const ROOT = resolve(import.meta.dirname, "../..");
/** The editable drawings. */
const SOURCES = resolve(ROOT, "art-source/vectorcraft");

async function openSession() {
  mkdirSync(SOURCES, { recursive: true });
  const child = spawn("vectorcraft-cli", ["mcp", "--automation-read-root", SOURCES, "--automation-write-root", SOURCES], { stdio: ["pipe", "pipe", "ignore"] });
  const waiting = new Map();
  let id = 0;
  const failed = new Promise((_, reject) => child.on("error", reject));
  createInterface({ input: child.stdout }).on("line", line => { const reply = JSON.parse(line); waiting.get(reply.id)?.(reply); waiting.delete(reply.id); });
  const send = message => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  const call = (method, params) => Promise.race([failed, new Promise(done => { waiting.set(++id, done); send({ id, method, params }); })]);
  await call("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "game-art", version: "1" } });
  send({ method: "notifications/initialized" });
  return {
    async tool(name, args) {
      const { error, result } = await call("tools/call", { name, arguments: args });
      if (error || result.isError) throw new Error(`${name}: ${JSON.stringify(error ?? result.content).slice(0, 1_200)}`);
      return result.structuredContent ?? JSON.parse(result.content.find(part => part.type === "text")?.text ?? "{}");
    },
    close: () => child.kill(),
  };
}

// ---- Shapes ----

/** A filled path; `line` is its outline's width, 0 for none. */
export const fill = (d, color, line = 0) => ({ d, fill: color, line });
/** An open line. */
export const stroke = (d, color, width) => ({ d, stroke: color, width });
/** `inside` shapes clipped to `d`, painted over a base colour; the outline goes on top. */
export const part = (d, color, inside = [], line = 5) => ({ clip: d, fill: color, inside, line });
/** Tapering limbs joined under one outline, each `[d, from, to]` wide at its start and end, with lighter `shine` lines on top. */
export const limbs = (color, list, shine = [], line = 4) => ({ limbs: list, color, shine, line });
export const ring = (x, y, rx, ry = rx) => `M${x - rx} ${y} A${rx} ${ry} 0 1 0 ${x + rx} ${y} A${rx} ${ry} 0 1 0 ${x - rx} ${y} Z`;

/** Draws `shapes`, bottom first, on a `width` x `height` board, saves the drawing and returns it as a PNG at `scale`. */
async function draw(session, name, { width, height, shapes, ink = INK, offset }, scale) {
  const { tool } = session;
  await tool("command_run", { id: "file.new", params: { name, width, height, units: "px" } });
  const path = async params => (await tool("draw_path", { join: "round", cap: "round", ...params })).id;
  const paint = async shape => {
    if (shape.limbs) {
      const taper = async (d, color, from, to) => {
        const widest = Math.max(from, to), id = await path({ d, fill: "none", stroke: color, strokeWidth: widest });
        await tool("command_run", { id: "stroke.widthProfile.set", params: { id, points: [[0, from / widest, from / widest], [1, to / widest, to / widest]] } });
      };
      for (const [d, from, to] of shape.limbs) await taper(d, ink, from + shape.line * 2, to + shape.line * 2);
      for (const [d, from, to] of shape.limbs) await taper(d, shape.color, from, to);
      for (const [d, color, from, to] of shape.shine) await taper(d, color, from, to);
      return;
    }
    if (shape.clip) {
      const ids = [await path({ d: shape.clip, fill: shape.fill, stroke: "none" })];
      for (const each of shape.inside) ids.push(await paint(each));
      if (shape.inside.length) {
        ids.push(await path({ d: shape.clip, fill: ink, stroke: "none" }));
        await tool("command_run", { id: "object.clippingMask.make", params: { ids } });
      }
      if (shape.line) await path({ d: shape.clip, fill: "none", stroke: ink, strokeWidth: shape.line });
      return;
    }
    if (shape.stroke) return path({ d: shape.d, fill: "none", stroke: shape.stroke, strokeWidth: shape.width });
    return path({ d: shape.d, fill: shape.fill, ...(shape.line ? { stroke: ink, strokeWidth: shape.line } : { stroke: "none" }) });
  };
  for (const shape of shapes) await paint(shape);
  if (offset) {
    await tool("command_run", { id: "select.all" });
    await tool("transform", { dx: offset[0], dy: offset[1] });
  }
  const file = resolve(SOURCES, `${name}.vectorcraft`);
  mkdirSync(dirname(file), { recursive: true });
  await tool("save_file", { path: file, compress: true, preview: false, precision: 2 });
  const { dataBase64 } = await tool("export", { format: "png", scale, options: { transparency: true } });
  return Buffer.from(dataBase64, "base64");
}

/** Every drawing's PNG, by name. */
export async function drawAll(drawings, scale = 1) {
  const session = await openSession(), pictures = {};
  try {
    for (const [name, drawing] of Object.entries(drawings)) pictures[name] = await draw(session, name, drawing, scale);
  } finally { session.close(); }
  return pictures;
}
