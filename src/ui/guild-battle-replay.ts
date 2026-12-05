import { buildGuildReplayEntrance } from "./guild-replay-entrance";
import type { GuildBattleResult } from "../../shared/guild-combat";
import { frameDeadlineReached, nextPresentationDeadline } from "../game/runtime/render/render-budget";
import { createGuildBattlefieldRenderer, type GuildReplayAssets } from "./guild-battlefield-renderer";
import { buildGuildReplayTimeline, type GuildReplayTimeline } from "./guild-replay-timeline";
import { renderGuildBattleLedger } from "./guild-battle-ledger";
import { appearanceHasGalaxyFinish } from "../game/item-presentation";
import { keepCanvasMoving } from "../app/moving-canvases";
export type { GuildReplayAssets } from "./guild-battlefield-renderer";

/** A single fitted canvas; deterministic frames are computed once, never from
 * the render loop. No world simulation, network polling, or per-actor DOM. */
export function createGuildBattleReplay(parent: HTMLElement, battle: GuildBattleResult, names: [string, string], assets?: GuildReplayAssets, onBack?: () => void, lowPerformanceMode: () => boolean = () => false, viewerIdentity?: string) {
  const doc = parent.ownerDocument, win = doc.defaultView;
  const entrance = battle.version >= 3 ? buildGuildReplayEntrance(battle) : undefined;
  const endTime = Math.round((battle.duration + 1.1) * 10) / 10;
  const root = doc.createElement("section"); root.className = "guild-replay";
  const title = doc.createElement("h3"); title.textContent = `[${names[0]}] vs [${names[1]}]`;
  const status = doc.createElement("p"); status.setAttribute("role", "status"); status.textContent = "Loading battlefield…";
  const canvas = doc.createElement("canvas"); canvas.setAttribute("aria-label", `${names[0]} versus ${names[1]} guild battle replay`);
  const ledgerHost = doc.createElement("div"); ledgerHost.className = "guild-ledger-host"; ledgerHost.hidden = true;
  const controls = doc.createElement("div"); controls.className = "guild-replay-controls";
  const back = doc.createElement("button"); back.type = "button"; back.className = "window-back-button"; back.textContent = "Back";
  back.onclick = () => onBack?.();
  const play = doc.createElement("button"); play.type = "button"; play.className = "guild-button"; play.textContent = "Pause";
  const restart = doc.createElement("button"); restart.type = "button"; restart.className = "guild-button"; restart.textContent = "Restart";
  const speedWrap = doc.createElement("div"); speedWrap.className = "guild-replay-speed";
  const speedReset = doc.createElement("button"); speedReset.type = "button"; speedReset.className = "guild-button guild-replay-speed-value"; speedReset.textContent = "1×"; speedReset.setAttribute("aria-label", "Reset replay speed to 1×");
  const speedSlider = doc.createElement("input"); speedSlider.type = "range"; speedSlider.className = "guild-replay-speed-slider"; speedSlider.min = "0.25"; speedSlider.max = "4"; speedSlider.step = "0.25"; speedSlider.value = "1"; speedSlider.setAttribute("aria-label", "Replay speed");
  speedWrap.append(speedReset, speedSlider);
  const cameraBtn = doc.createElement("button"); cameraBtn.type = "button"; cameraBtn.className = "guild-button"; cameraBtn.textContent = "Auto"; cameraBtn.setAttribute("aria-label", "Camera view");
  const breakdown = doc.createElement("button"); breakdown.type = "button"; breakdown.className = "guild-button"; breakdown.textContent = "Stats"; breakdown.setAttribute("aria-pressed", "false");
  const seek = doc.createElement("input"); seek.type = "range"; seek.className = "guild-replay-seek"; seek.min = "0"; seek.max = String(endTime); seek.step = ".1"; seek.value = "0"; seek.setAttribute("aria-label", "Replay time");
  controls.append(seek, speedWrap, play, restart, cameraBtn, breakdown);
  const footer = doc.createElement("footer"); footer.className = "window-back-footer"; footer.append(back);
  root.append(title, status, controls, canvas, ledgerHost, footer); parent.append(root);
  const fighters = [...battle.attackers, ...battle.defenders], split = battle.attackers.length;
  let timeline: GuildReplayTimeline | undefined;
  let renderer: ReturnType<typeof createGuildBattlefieldRenderer> | undefined;
  let disposed = false, ready = false, playing = true, elapsed = 0, rate = 1, request = 0, last = 0, nextFrameAt = 0;
  let showingLedger = false;
  let ctx: CanvasRenderingContext2D | null = null;
  try { ctx = canvas.getContext("2d"); } catch { /* Non-canvas hosts still show report text. */ }
  function setLedgerVisible(show: boolean) {
    showingLedger = show;
    ledgerHost.hidden = !show;
    breakdown.setAttribute("aria-pressed", String(show));
    breakdown.textContent = show ? "Field" : "Stats";
    if (show) playing = false;
  }
  breakdown.onclick = () => { setLedgerVisible(!showingLedger); if (!showingLedger) { draw(); schedule(); } };
  function schedule() { if (!disposed && ready && playing && !showingLedger && !doc.hidden && !request && win?.requestAnimationFrame) request = win.requestAnimationFrame(tick); }
  function draw() {
    if (!ready || !ctx) return;
    const combatTime = elapsed;
    const actors = renderer?.draw(combatTime, true, elapsed) ?? timeline!.sample(combatTime);
    const alive = (from: number, to: number) => actors.slice(from, to).filter(actor => actor.hp > 0).length;
    const done = elapsed >= endTime;
    const mvpName = timeline?.ledger.entries[timeline.ledger.mvpIndex]?.name;
    const nextStatus = done
      ? `${battle.outcome === "DRAW" ? "Draw" : `[${battle.outcome === "VICTORY" ? names[0] : names[1]}] wins`} · ${battle.attackerSurvivors}–${battle.defenderSurvivors} survivors${mvpName ? ` · MVP: ${mvpName}` : ""}`
      : `[${names[0]}] ${alive(0, split)}/${split}  ·  ${Math.min(battle.duration, combatTime).toFixed(1)}s  ·  [${names[1]}] ${alive(split, fighters.length)}/${fighters.length - split}`;
    if (status.textContent !== nextStatus) status.textContent = nextStatus;
    const seekValue = String(elapsed);
    if (seek.value !== seekValue) seek.value = seekValue;
    const playLabel = playing ? "Pause" : done ? "Replay" : "Play";
    if (play.textContent !== playLabel) play.textContent = playLabel;
  }
  function tick(timestamp: number) {
    request = 0;
    if (disposed || !playing || showingLedger || doc.hidden) { last = 0; return; }
    const lowPerf = lowPerformanceMode();
    if (lowPerf) {
      if (!frameDeadlineReached(timestamp, nextFrameAt)) { schedule(); return; }
      nextFrameAt = nextPresentationDeadline(timestamp, nextFrameAt, 30);
    } else {
      nextFrameAt = 0;
    }
    // Tick-speed simulation: aim for 60+ FPS (native 60/120/144Hz), and if heavy 20v20 frames run
    // slower than 60fps, cap each step to 1/60s so combat slows down smoothly instead of skipping/lagging.
    const maxStep = lowPerf ? 1 / 30 : 1 / 60;
    if (last) elapsed = Math.min(endTime, elapsed + Math.min(maxStep, Math.max(0, (timestamp - last) / 1000)) * rate);
    last = timestamp;
    if (elapsed >= endTime) playing = false;
    draw();
    schedule();
  }
  function syncCameraButton() {
    const mode = renderer?.cameraMode() ?? "auto";
    cameraBtn.textContent = mode === "auto" ? "Auto" : mode === "full" ? "Full" : "Reset";
  }
  cameraBtn.onclick = () => {
    if (!renderer) return;
    renderer.toggleCamera();
    syncCameraButton();
    draw();
  };
  // Drag to pan, wheel or two-finger pinch to zoom cleanly on the battlefield canvas.
  const pointers = new Map<number, { x: number; y: number }>();
  let lastPinchDist = 0;
  const pointerPos = (event: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };
  const onPointerDown = (event: PointerEvent) => {
    if (!renderer || showingLedger) return;
    canvas.setPointerCapture?.(event.pointerId);
    pointers.set(event.pointerId, pointerPos(event));
    lastPinchDist = 0;
  };
  const onPointerMove = (event: PointerEvent) => {
    if (!renderer || !pointers.has(event.pointerId)) return;
    const prev = pointers.get(event.pointerId)!;
    const next = pointerPos(event);
    pointers.set(event.pointerId, next);
    if (pointers.size === 1) {
      renderer.panBy(next.x - prev.x, next.y - prev.y);
      syncCameraButton();
      draw();
    } else if (pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      if (lastPinchDist > 10 && dist > 10) {
        renderer.zoomAt(dist / lastPinchDist, (a.x + b.x) / 2, (a.y + b.y) / 2);
        syncCameraButton();
        draw();
      }
      lastPinchDist = dist;
    }
  };
  const onPointerUp = (event: PointerEvent) => {
    pointers.delete(event.pointerId);
    lastPinchDist = 0;
  };
  const onWheel = (event: WheelEvent) => {
    if (!renderer || showingLedger) return;
    event.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const factor = event.deltaY < 0 ? 1.14 : 1 / 1.14;
    renderer.zoomAt(factor, event.clientX - rect.left, event.clientY - rect.top);
    syncCameraButton();
    draw();
  };
  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerUp);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  play.onclick = () => { if (showingLedger) setLedgerVisible(false); if (elapsed >= endTime) elapsed = 0; playing = !playing; last = 0; draw(); schedule(); };
  restart.onclick = () => { if (showingLedger) setLedgerVisible(false); elapsed = 0; playing = true; last = 0; draw(); schedule(); };
  const formatRate = (v: number) => `${Number(v.toFixed(2))}×`;
  const applyRate = (next: number) => {
    rate = Math.max(0.25, Math.min(4, Math.round(next * 4) / 4));
    speedReset.textContent = formatRate(rate);
    speedSlider.value = String(rate);
  };
  speedSlider.oninput = () => applyRate(Number(speedSlider.value));
  speedReset.onclick = () => applyRate(1);
  seek.oninput = () => { if (showingLedger) setLedgerVisible(false); elapsed = Number(seek.value); last = 0; draw(); };
  const visibility = () => { last = 0; nextFrameAt = 0; schedule(); }; doc.addEventListener("visibilitychange", visibility);
  const resize = () => { renderer?.resize(); draw(); }; win?.addEventListener("resize", resize);
  const observer = win?.ResizeObserver ? new win.ResizeObserver(resize) : undefined;
  observer?.observe(canvas);
  void (assets?.prepare() ?? Promise.resolve()).then(() => {
    if (disposed) return;
    timeline = buildGuildReplayTimeline(battle);
    ledgerHost.replaceChildren(renderGuildBattleLedger(doc, timeline.ledger, names, battle.outcome));
    if (ctx && assets) renderer = createGuildBattlefieldRenderer(canvas, ctx, timeline, split, assets, entrance, () => { if (!disposed && !showingLedger) draw(); }, viewerIdentity);
    ready = true;
    if (!ctx) {
      status.textContent = `${battle.attackers.length} vs ${battle.defenders.length} · ${battle.duration.toFixed(1)}s`;
      controls.hidden = true;
      setLedgerVisible(true);
      return;
    }
    draw(); schedule();
    // Paused or finished, the frame holds still; a galaxy piece on the field still moves.
    if (timeline.fighters.some(fighter => appearanceHasGalaxyFinish(fighter.appearance))) keepCanvasMoving(canvas, () => { if (!playing && !showingLedger) draw(); });
  }).catch(() => { if (!disposed) status.textContent = "Could not load the replay. Close it and try again."; });
  return { dispose() { disposed = true; keepCanvasMoving(canvas, null); if (request) win?.cancelAnimationFrame(request); doc.removeEventListener("visibilitychange", visibility); win?.removeEventListener("resize", resize); observer?.disconnect(); canvas.removeEventListener("pointerdown", onPointerDown); canvas.removeEventListener("pointermove", onPointerMove); canvas.removeEventListener("pointerup", onPointerUp); canvas.removeEventListener("pointercancel", onPointerUp); canvas.removeEventListener("wheel", onWheel); renderer?.dispose(); timeline = undefined; root.remove(); } };
}
