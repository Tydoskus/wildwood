/** A run of text in one colour; a label's runs sit side by side on one sprite. */
export type TextSegment = { text: string; color: string };

/** Atlas pages and standalone sprites must have identical ink and spacing. */
export function paintTextRuns(ctx: CanvasRenderingContext2D, runs: readonly TextSegment[], widths: readonly number[] | null | undefined,
  left: number, baseline: number, stroke: number | null, outline: string) {
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.lineJoin = "round";
  if (stroke !== null) {
    ctx.lineWidth = stroke;
    ctx.strokeStyle = outline;
  }
  let x = left;
  for (let i = 0; i < runs.length; i++) {
    const run = runs[i];
    if (stroke !== null) ctx.strokeText(run.text, x, baseline);
    ctx.fillStyle = run.color;
    ctx.fillText(run.text, x, baseline);
    x += widths?.[i] ?? 0;
  }
}

type TextSpriteMetrics = {
  width: number;
  actualBoundingBoxAscent?: number;
  actualBoundingBoxDescent?: number;
  fontBoundingBoxAscent?: number;
  fontBoundingBoxDescent?: number;
};

export function textSpriteLayout(metrics: TextSpriteMetrics, fontSize: number, strokeWidth: number | null, width = metrics.width) {
  const safeFontSize = Number.isFinite(fontSize) && fontSize > 0 ? fontSize : 16;
  const positiveMetric = (value: number | undefined) => Number.isFinite(value) && value! > 0 ? value! : undefined;
  const nonNegativeMetric = (value: number | undefined) => Number.isFinite(value) && value! >= 0 ? value! : undefined;
  const measuredAscent = positiveMetric(metrics.actualBoundingBoxAscent)
    ?? positiveMetric(metrics.fontBoundingBoxAscent)
    ?? safeFontSize * .8;
  // Zero descent is valid for digits. Extra raster bleed protects glyphs with
  // unreliable descent metrics without moving centered number labels.
  const measuredDescent = nonNegativeMetric(metrics.actualBoundingBoxDescent)
    ?? nonNegativeMetric(metrics.fontBoundingBoxDescent)
    ?? safeFontSize * .2;
  const textWidth = Math.max(1, Math.ceil(Number.isFinite(width) ? width : 1));
  const ascent = Math.max(1, Math.ceil(measuredAscent));
  const descent = Math.max(0, Math.ceil(measuredDescent));
  const glyphBleed = Math.max(2, Math.ceil(safeFontSize * .2));
  const padding = Math.ceil((strokeWidth ?? 0) / 2) + glyphBleed;
  return {
    textWidth,
    ascent,
    descent,
    padding,
    logicalWidth: textWidth + padding * 2,
    logicalHeight: ascent + descent + padding * 2,
  };
}
