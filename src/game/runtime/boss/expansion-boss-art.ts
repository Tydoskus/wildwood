import { ION_SWEEP, ION_BURSTS } from "../../../../shared/ion-attacks";
import {
  CINDERJAW_SPRITE_GROUND_OFFSET,
  BLOODTHORN_SPRITE_GROUND_OFFSET,
  ABYSSAL_MAW_SPRITE_GROUND_OFFSET,
  TEMPEST_REX_SPRITE_GROUND_OFFSET,
  ASTRAL_CROWN_SPRITE_GROUND_OFFSET,
  SUNSCARAB_SPRITE_GROUND_OFFSET,
  PLAGUEWING_SPRITE_GROUND_OFFSET,
  BONEKING_SPRITE_GROUND_OFFSET,
  JADEFANG_SPRITE_GROUND_OFFSET,
  VOIDWEAVER_SPRITE_GROUND_OFFSET,
} from "../../constants";
import type { AegisPrimeCrystalBurst, BossCone } from "../types";
import { BOSS_ART } from "./boss-art";
import { drawBossSheetFrame } from "./boss-frame-crop";

export const CINDERJAW_ART_SOURCE = "assets/wildstat/cinderjaw-boss-v1.webp";
export const BLOODTHORN_ART_SOURCE = "assets/wildstat/bloodthorn-boss-v1.webp";
export const ABYSSAL_MAW_ART_SOURCE = "assets/wildstat/abyssal-maw-boss-v1.webp";
export const TEMPEST_REX_ART_SOURCE = "assets/wildstat/tempest-rex-boss-v1.webp";
export const ASTRAL_CROWN_ART_SOURCE = "assets/wildstat/astral-crown-boss-v1.webp";

type FrontierArtId = "SUNSCARAB" | "PLAGUEWING" | "BONEKING" | "JADEFANG" | "VOIDWEAVER";
type ExpansionBossArtId = "CINDERJAW" | "BLOODTHORN" | "ABYSSAL_MAW" | "TEMPEST_REX" | "ASTRAL_CROWN" | FrontierArtId;

type ExpansionBossVisualSpec = {
  bossId: ExpansionBossArtId;
  drawSize: number;
  top: number;
  groundOffset: number;
  shadowRx: number;
  shadowRy: number;
  hoverAmplitude?: number;
  sweepFill: string;
  sweepActiveFill: string;
  sweepStroke: string;
  sweepActiveStroke: string;
  sweepWave: string;
  burstFill: string;
  burstActiveFill: string;
  burstStroke: string;
  burstActiveStroke: string;
  boltColor: string;
};

function frontierSpec(
  bossId: FrontierArtId,
  groundOffset: number, primary: string, secondary: string, highlight: string, hoverAmplitude = 0,
): ExpansionBossVisualSpec {
  const art = BOSS_ART[bossId];
  return {
    bossId, drawSize: art.drawWidth, top: art.spriteTop, groundOffset, hoverAmplitude,
    shadowRx: art.shadowWidth / 2, shadowRy: art.shadowHeight / 2,
    sweepFill: primary + "24", sweepActiveFill: primary + "66", sweepStroke: primary,
    sweepActiveStroke: highlight, sweepWave: secondary,
    burstFill: secondary + "26", burstActiveFill: secondary + "77", burstStroke: secondary,
    burstActiveStroke: highlight, boltColor: highlight,
  };
}

const SPECS: Readonly<Record<ExpansionBossArtId, ExpansionBossVisualSpec>> = {
  CINDERJAW: {
    bossId: "CINDERJAW", drawSize: 456, top: -240, groundOffset: CINDERJAW_SPRITE_GROUND_OFFSET,
    shadowRx: 150, shadowRy: 38,
    sweepFill: "#ff6e2b24", sweepActiveFill: "#ff7e3866", sweepStroke: "#ff8c42", sweepActiveStroke: "#ffe1a6", sweepWave: "#ffc86b",
    burstFill: "#ff5c1c26", burstActiveFill: "#ff853377", burstStroke: "#ff9947", burstActiveStroke: "#fff0c2", boltColor: "#ffd685",
  },
  BLOODTHORN: {
    bossId: "BLOODTHORN", drawSize: 452, top: -240, groundOffset: BLOODTHORN_SPRITE_GROUND_OFFSET,
    shadowRx: 140, shadowRy: 36,
    sweepFill: "#d92b5424", sweepActiveFill: "#e6396366", sweepStroke: "#f05478", sweepActiveStroke: "#ffd1dc", sweepWave: "#ff85a2",
    burstFill: "#c91c4226", burstActiveFill: "#eb426a77", burstStroke: "#f26384", burstActiveStroke: "#ffe0e8", boltColor: "#ffa3b8",
  },
  ABYSSAL_MAW: {
    bossId: "ABYSSAL_MAW", drawSize: 460, top: -240, groundOffset: ABYSSAL_MAW_SPRITE_GROUND_OFFSET,
    shadowRx: 155, shadowRy: 39,
    sweepFill: "#38d9c824", sweepActiveFill: "#4be8d866", sweepStroke: "#5ef2e3", sweepActiveStroke: "#dbfffb", sweepWave: "#9efffa",
    burstFill: "#20c4c426", burstActiveFill: "#47e6de77", burstStroke: "#6af0e8", burstActiveStroke: "#e6fffe", boltColor: "#b8fff8",
  },
  TEMPEST_REX: {
    bossId: "TEMPEST_REX", drawSize: 452, top: -240, groundOffset: TEMPEST_REX_SPRITE_GROUND_OFFSET,
    shadowRx: 142, shadowRy: 36,
    sweepFill: "#6aa8ff24", sweepActiveFill: "#7eb8ff66", sweepStroke: "#8cc2ff", sweepActiveStroke: "#e0efff", sweepWave: "#bddcff",
    burstFill: "#628eff26", burstActiveFill: "#8cbaff77", burstStroke: "#9ec4ff", burstActiveStroke: "#edf5ff", boltColor: "#d6e9ff",
  },
  ASTRAL_CROWN: {
    bossId: "ASTRAL_CROWN", drawSize: 476, top: -245, groundOffset: ASTRAL_CROWN_SPRITE_GROUND_OFFSET,
    shadowRx: 135, shadowRy: 34, hoverAmplitude: 7,
    sweepFill: "#9d78ff24", sweepActiveFill: "#b38cff66", sweepStroke: "#e8c46a", sweepActiveStroke: "#fff2c2", sweepWave: "#f5dc8c",
    burstFill: "#8b66f526", burstActiveFill: "#b596ff77", burstStroke: "#e8c46a", burstActiveStroke: "#fff6d6", boltColor: "#ffe999",
  },
  SUNSCARAB: frontierSpec("SUNSCARAB", SUNSCARAB_SPRITE_GROUND_OFFSET, "#ffc65b", "#65e4d6", "#fff0b3"),
  PLAGUEWING: frontierSpec("PLAGUEWING", PLAGUEWING_SPRITE_GROUND_OFFSET, "#c2ea56", "#df9afe", "#f5ffc5", 9),
  BONEKING: frontierSpec("BONEKING", BONEKING_SPRITE_GROUND_OFFSET, "#6bf3c5", "#9affee", "#fff7d5"),
  JADEFANG: frontierSpec("JADEFANG", JADEFANG_SPRITE_GROUND_OFFSET, "#55e6a2", "#ffc466", "#fff3bc"),
  VOIDWEAVER: frontierSpec("VOIDWEAVER", VOIDWEAVER_SPRITE_GROUND_OFFSET, "#c497ff", "#ff6ac8", "#fff0fc", 5),
};

export function makeBossArtDrawer(id: ExpansionBossArtId) {
  const spec = SPECS[id];
  return function drawBossArt(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    time: number,
    pose: "idle" | "laser" | "emp",
    hurt: number,
    sprite?: HTMLImageElement,
  ) {
    if (!sprite?.naturalWidth || !sprite.naturalHeight) return;
    const charging = pose !== "idle";
    const breath = Math.sin(time * (charging ? 7 : 2.1)) * (charging ? 0.015 : 0.005);
    const hover = spec.hoverAmplitude ? Math.sin(time * 2.2) * spec.hoverAmplitude : 0;
    ctx.save();
    try {
      ctx.translate(x, y);
      ctx.fillStyle = "rgba(4, 8, 16, 0.46)";
      ctx.beginPath();
      ctx.ellipse(0, spec.groundOffset, spec.shadowRx, spec.shadowRy, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.translate(pose === "laser" ? Math.sin(time * 7) * 3.5 : 0, spec.groundOffset + hover);
      ctx.scale(1 + breath, 1 - breath);
      ctx.imageSmoothingEnabled = true;
      if (hurt > 0) ctx.globalAlpha *= 0.8;
      drawBossSheetFrame(ctx, sprite, {
        bossId: spec.bossId,
        frame: 0,
        cellWidth: sprite.naturalWidth,
        cellHeight: sprite.naturalHeight,
        drawWidth: spec.drawSize,
        drawHeight: spec.drawSize,
        top: spec.top - spec.groundOffset,
      });
    } finally {
      ctx.restore();
    }
  };
}

export const drawCinderjawArt = makeBossArtDrawer("CINDERJAW");
export const drawBloodthornArt = makeBossArtDrawer("BLOODTHORN");
export const drawAbyssalMawArt = makeBossArtDrawer("ABYSSAL_MAW");
export const drawTempestRexArt = makeBossArtDrawer("TEMPEST_REX");
export const drawAstralCrownArt = makeBossArtDrawer("ASTRAL_CROWN");

type ExpansionBossAttackState = { x: number; y: number; shatter: BossCone | null };

/** Renders biome-themed sweep arcs and burst pillars sharing ION_SWEEP / ION_BURSTS hit geometry. */
export function drawExpansionBossAttacks(
  id: ExpansionBossArtId,
  ctx: CanvasRenderingContext2D,
  boss: ExpansionBossAttackState,
  bursts: AegisPrimeCrystalBurst[],
  camera: { x: number; y: number },
) {
  const spec = SPECS[id];
  const sweep = boss.shatter;
  if (sweep) {
    const active = sweep.windup <= 0;
    ctx.save();
    ctx.translate(boss.x - camera.x, boss.y - camera.y);
    ctx.rotate(sweep.angle);
    ctx.fillStyle = active ? spec.sweepActiveFill : spec.sweepFill;
    ctx.strokeStyle = active ? spec.sweepActiveStroke : spec.sweepStroke;
    ctx.lineWidth = active ? 5 : 2.5;
    ctx.setLineDash(active ? [] : [13, 9]);
    ctx.beginPath();
    ctx.arc(0, 0, ION_SWEEP.range, -ION_SWEEP.halfAngle, ION_SWEEP.halfAngle);
    ctx.arc(0, 0, ION_SWEEP.innerRange, ION_SWEEP.halfAngle, -ION_SWEEP.halfAngle, true);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    if (active) {
      ctx.setLineDash([]);
      ctx.strokeStyle = spec.sweepWave;
      ctx.lineWidth = 13;
      const radius = ION_SWEEP.innerRange + (1 - Math.max(0, sweep.timer) / sweep.duration) * (ION_SWEEP.range - ION_SWEEP.innerRange);
      ctx.beginPath();
      ctx.arc(0, 0, radius, -ION_SWEEP.halfAngle, ION_SWEEP.halfAngle);
      ctx.stroke();
    }
    ctx.restore();
  }
  for (const burst of bursts) {
    const elapsed = burst.maxTimer - burst.timer;
    if (elapsed < 0) continue;
    const active = elapsed >= ION_BURSTS.windup;
    ctx.save();
    ctx.translate(burst.x - camera.x, burst.y - camera.y);
    ctx.fillStyle = active ? spec.burstActiveFill : spec.burstFill;
    ctx.strokeStyle = active ? spec.burstActiveStroke : spec.burstStroke;
    ctx.lineWidth = active ? 5 : 2.5;
    ctx.setLineDash(active ? [] : [10, 7]);
    ctx.beginPath();
    ctx.arc(0, 0, burst.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(-22, 0); ctx.lineTo(22, 0);
    ctx.moveTo(0, -22); ctx.lineTo(0, 22);
    ctx.stroke();
    if (active) {
      ctx.strokeStyle = spec.boltColor;
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(0, -165); ctx.lineTo(-14, -96); ctx.lineTo(16, -52); ctx.lineTo(0, 0);
      ctx.stroke();
    }
    ctx.restore();
  }
}
