import { worldTextFor } from "../game/canvas";
import { markCanvasChanged } from "../game/runtime/render/frozen-canvas";
import { healthBarFont } from "../game/runtime/render/health-bar-layout";
import { HUD_WRITER, type HudContext } from "../game/runtime/render/hud-instances";
import { outlinedGlyphs } from "../game/runtime/render/outlined-glyphs";

/** Replay names and HP have hard width limits. Keep a single reusable
 * canvas per constrained label for browser text fitting and Canvas 2D. */
export function createGuildReplayLabels(doc: Document) {
  const entries = new Map<string, { canvas: HTMLCanvasElement; key: string }>();
  const names = new Map<string, { key: string; fits: boolean }>();
  return {
    draw(ctx: CanvasRenderingContext2D, id: string, text: string, x: number, y: number,
      maxWidth: number, fontSize: number, outline: number, ratio: number) {
      const hp = id.startsWith("hp:");
      const font = hp ? healthBarFont(fontSize) : `900 ${fontSize}px "Arial Rounded MT Bold", "Arial Rounded MT", Arial, sans-serif`;
      const key = `${text}|${maxWidth}|${font}|${outline}|${ratio}`;
      if ((ctx as HudContext)[HUD_WRITER]) {
        if (hp) {
          if (outlinedGlyphs()?.draw(ctx, text, x, y, font, "#fff", outline, true, maxWidth)) return;
        } else {
          ctx.save();
          ctx.font = font;
          let cached = names.get(id);
          if (cached?.key !== key) names.set(id, cached = { key, fits: ctx.measureText(text).width <= maxWidth });
          if (cached.fits) {
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            worldTextFor(ctx).outlinedWorldText(text, x, y, "#fff", outline);
          }
          ctx.restore();
          if (cached.fits) return;
        }
      }
      let entry = entries.get(id);
      if (!entry) {
        entry = { canvas: doc.createElement("canvas"), key: "" };
        entries.set(id, entry);
      }
      const width = maxWidth + 10, height = fontSize * 2 + 10;
      if (entry.key !== key) {
        const canvas = entry.canvas;
        canvas.width = Math.ceil(width * ratio); canvas.height = Math.ceil(height * ratio);
        const label = canvas.getContext("2d");
        if (!label) return;
        label.setTransform(ratio, 0, 0, ratio, 0, 0);
        label.font = font;
        label.textAlign = "center"; label.textBaseline = "middle"; label.lineJoin = "round";
        label.strokeStyle = "#000"; label.fillStyle = "#fff"; label.lineWidth = outline;
        label.strokeText(text, width / 2, height / 2, maxWidth);
        label.fillText(text, width / 2, height / 2, maxWidth);
        markCanvasChanged(canvas);
        entry.key = key;
      }
      const left = Math.round((x - width / 2) * ratio), top = Math.round((y - height / 2) * ratio);
      ctx.drawImage(entry.canvas, left / ratio, top / ratio, entry.canvas.width / ratio, entry.canvas.height / ratio);
    },
    dispose() {
      for (const { canvas } of entries.values()) { canvas.width = 0; canvas.height = 0; }
      entries.clear();
      names.clear();
    },
  };
}
