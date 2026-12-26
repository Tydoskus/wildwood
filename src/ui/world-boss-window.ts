import { RAID_ACTION, WORLD_BOSS, raidRewardText, worldBossClock } from "../../shared/world-boss";
import { DRAGON_FIELD, DRAGON_MAP } from "../../shared/dragon-field";
import { EXCHANGE_NAME } from "../../shared/exchange";
import type { createWorldBossService, WorldBossView } from "../coop/services/world-boss-service";
import type { PlayGameSound } from "../game/runtime/game-sounds";
import type { DragonScene } from "../game/runtime/boss/world-boss-arena";
import type { DragonBossState, PlayerState } from "../game/runtime/types";
import type { Camera } from "../game/runtime/render/camera";
import { FLYOVER_SECONDS, LANDING, TOUCHDOWN } from "../game/runtime/boss/town-dragon-flight";
import { BOSS_ART } from "../game/runtime/boss/boss-art";

type Options = {
  coop: ReturnType<typeof createWorldBossService> | null;
  button: HTMLButtonElement;
  map: () => string;
  playing: () => boolean;
  traveling: () => boolean;
  serverTime: () => number;
  player: PlayerState;
  camera: Camera;
  canvas: HTMLCanvasElement;
  prepare: () => void;
  square: () => Promise<boolean>;
  enter: () => Promise<boolean>;
  returnToTown: () => Promise<boolean>;
  announce: (s: string, durationSeconds?: number) => void;
  sound: PlayGameSound;
  burst: (x: number, y: number, color: string, count?: number, speed?: number) => void;
  damage: (x: number, y: number, amount: number, critical?: boolean, taken?: boolean) => void;
};

const countdown = (s: number) => Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
const amount = (n: number) => Math.floor(n).toLocaleString("en-US");

function showResults(list: HTMLElement, data: WorldBossView) {
  list.replaceChildren();
  const heading = document.createElement("h2");
  heading.textContent = "Dragon defeated";
  list.append(heading);
  if (data.gearName) {
    const drop = document.createElement("p");
    drop.textContent = (data.wonGear ? "You" : data.gearWinner) + " won " + data.gearName;
    if (data.inCollection) drop.textContent += " · Collect at the " + EXCHANGE_NAME;
    list.append(drop);
  }
  data.leaders.forEach((p, index) => {
    if (p.damage <= 0) return;
    const row = document.createElement("div");
    const position = document.createElement("span");
    const name = document.createElement("span");
    const damage = document.createElement("span");
    position.textContent = index ? String(index + 1) : "MVP";
    name.textContent = p.mine ? p.name + " (You)" : p.name;
    damage.textContent = amount(p.damage);
    row.append(position, name, damage);
    list.append(row);
  });
  list.hidden = false;
}

export function installWorldBoss(options: Options) {
  const { coop, button, player, camera } = options;
  // A dialog is only needed for the schedule and final standings. The
  // battlefield and everyone on it use the same canvas as the campaign.
  const dialog = document.createElement("dialog");
  dialog.className = "world-boss";
  dialog.setAttribute("aria-label", "World Boss");
  dialog.innerHTML = `
    <div class="guild-window">
      <header><h2>World Boss</h2><span data-time></span>
        <button type="button" class="guild-button guild-button--icon" aria-label="Close" data-close>×</button>
      </header>
      <section class="world-boss-brief"><h2>Christmas Dragon</h2>
        <p>Every hour in Town · 10 minutes</p>
        <p>Fight for 20s for full rewards</p><strong>${raidRewardText(WORLD_BOSS)}</strong>
        <p>Guaranteed Eternal drop · 1 winner</p>
      </section>
      <section class="world-boss-results" aria-label="Top damage" hidden></section>
      <footer class="world-boss-controls"><span role="status"></span>
        <button class="guild-button" data-action type="button">Close</button>
      </footer>
    </div>`;
  const hud = document.createElement("div");
  hud.className = "dragon-hud";
  hud.hidden = true;
  hud.innerHTML = `<div class="world-boss-bar"><i></i><strong></strong></div><span></span>`;
  document.body.append(dialog);
  (document.getElementById("hud") ?? document.body).append(hud);
  const timer = dialog.querySelector<HTMLElement>("[data-time]")!;
  const brief = dialog.querySelector<HTMLElement>(".world-boss-brief")!;
  const results = dialog.querySelector<HTMLElement>(".world-boss-results")!;
  const hint = dialog.querySelector<HTMLElement>("[role=status]")!;
  const action = dialog.querySelector<HTMLButtonElement>("[data-action]")!;
  const bar = hud.querySelector("i")!, label = hud.querySelector("strong")!, totals = hud.querySelector("span")!;

  const target: DragonBossState = {
    ...DRAGON_FIELD.boss, isBoss: true, hp: WORLD_BOSS.hp, maxHp: WORLD_BOSS.hp, dead: false,
    hurt: 0, contactDamageClock: 0, hpLossFlashFrom: WORLD_BOSS.hp, hpLossFlashTimer: 0,
    attackClock: 0, nextAttack: "cone", encounter: null, cone: null,
  };
  const clock = () => worldBossClock(options.serverTime());
  const field = () => options.map() === DRAGON_MAP;
  const town = () => options.map() === "town";
  const near = () => Math.hypot(player.x - LANDING.x, player.y - LANDING.y) < 360;
  let round = -1, previousMap = "", seenSecond = -1, lastRead = -Infinity, lastSend = -Infinity;
  let flightStart = -1, victory = -1, lastHit = -10, nextAttempt = 0;
  let joining = false, traveling = false, landed = false, resultsSeen = false;
  let sheet: HTMLImageElement | undefined;
  let view: WorldBossView | null | undefined;
  let scene: DragonScene | null = null;
  let pending = false, critical = false, lastStrike = -Infinity;
  let generation = 0;
  function close() {
    if (dialog.open) dialog.close();
  }
  function reset() {
    generation++;
    view = scene = null;
    lastRead = lastStrike = lastSend = -Infinity;
    victory = flightStart = -1;
    lastHit = -10;
    resultsSeen = joining = pending = critical = landed = false;
    results.hidden = true;
    brief.hidden = false;
    hud.hidden = true;
    target.dead = false;
    target.hp = WORLD_BOSS.hp;
  }
  function prepareArt(now: number) {
    if (sheet || now < nextAttempt) return;
    const image = new Image();
    sheet = image;
    image.onerror = () => {
      if (sheet !== image) return;
      sheet = undefined;
      nextAttempt = options.serverTime() + 5000;
      if (joining) options.announce("Couldn’t load the Dragon. Tap Boss to retry.");
      joining = false;
    };
    image.src = "assets/wildstat/" + BOSS_ART.DRAGON.sheet;
  }
  function request(action: number) {
    if (!coop || pending || !field() || document.hidden || view?.hp === 0) return;
    const token = generation;
    pending = true;
    lastSend = options.serverTime();
    void coop.playWorldBoss(round, action).catch(() => {
      if (token === generation) lastRead = -Infinity;
    }).finally(() => { if (token === generation) pending = false; });
  }
  function hit(isCritical: boolean) {
    if (!field() || target.dead || !scene || !scene.health) return;
    critical ||= isCritical;
    lastHit = scene.time;
    const now = options.serverTime();
    if (now - lastStrike < 450 || pending) return;
    lastStrike = now;
    request(RAID_ACTION.strike);
  }
  async function travel(move: () => Promise<boolean>) {
    if (traveling || options.traveling()) return false;
    traveling = true;
    try {
      return await move();
    } catch {
      return false;
    } finally {
      traveling = false;
    }
  }
  async function join() {
    if (!town() || !options.playing() || joining || traveling || options.traveling()) return;
    const c = clock();
    if (!c.open || view?.hp === 0) return;
    close();
    options.prepare();
    joining = true;
    const token = generation;
    if (!near() && !await travel(options.square)) {
      if (token === generation) { joining = false; options.announce("Couldn’t reach Town Square."); }
      return;
    }
    if (token === generation && flightStart < 0) prepareArt(options.serverTime());
  }

  button.onclick = () => {
    if (!town() || !options.playing() || options.traveling() || dialog.open) return;
    if (clock().open && view?.hp !== 0) { void join(); return; }
    options.prepare();
    dialog.showModal();
    lastRead = -Infinity;
    tick();
  };
  function tapTown(clientX: number, clientY: number) {
    if (!scene || scene.field || !landed || !town()) return false;
    const bounds = options.canvas.getBoundingClientRect();
    const x = (clientX - bounds.left) / camera.zoom + camera.x - LANDING.x;
    const y = (clientY - bounds.top) / camera.zoom + camera.y - LANDING.y + 85;
    if (Math.hypot(x / 152, y / 126) > 1) return false;
    void join();
    return true;
  }
  function leave() {
    close();
    if (field()) void travel(options.returnToTown);
  }
  dialog.querySelector<HTMLButtonElement>("[data-close]")!.onclick = leave;
  dialog.oncancel = e => { e.preventDefault(); leave(); };
  dialog.onkeydown = e => e.stopPropagation();
  action.onclick = () => {
    if (town() && clock().open && view?.hp !== 0) void join();
    else leave();
  };
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      joining = false;
      if (field() && view?.hp !== 0) void coop?.playWorldBoss(round, RAID_ACTION.leave).catch(() => {});
    }
    lastRead = lastSend = -Infinity;
  });

  function read(now: number, c: ReturnType<typeof clock>) {
    lastRead = now;
    const data = coop?.worldBoss(c.open);
    const before = view;
    if (data !== undefined || !c.open) view = data?.round === c.round ? data : null;
    const won = view?.hp === 0;
    const seconds = Math.ceil(c.open ? WORLD_BOSS.duration - c.elapsed : (c.next - now) / 1000);
    if (field() && view && before) {
      const dealt = view.damage - before.damage;
      if (dealt > 0) {
        options.damage(target.x, target.y - 141, Math.max(1, Math.round(dealt)), critical);
        critical = false;
      }
      if (view.health < before.health) {
        player.hurtClock = .32;
        options.sound("impact");
        options.burst(player.x, player.y, "#88ff53", 12, 118);
        options.damage(player.x, player.y - 36, before.health - view.health, false, true);
      } else if (view.health && !before.health) {
        options.burst(player.x, player.y, "#edfaff", 20, 98);
        options.sound("portal");
      }
    }
    if (won && victory < 0) {
      victory = field() ? c.elapsed : c.elapsed - 5;
      if (field()) options.sound("portal");
      if (joining) { options.announce("Dragon defeated"); joining = false; }
    }
    target.hp = view?.hp ?? WORLD_BOSS.hp;
    target.dead = won;
    hud.hidden = !field() || won;
    if (field() && !won) {
      bar.style.transform = "scaleX(" + target.hp / WORLD_BOSS.hp + ")";
      label.textContent = WORLD_BOSS.name + "  " + amount(Math.ceil(target.hp)) + " / " + amount(WORLD_BOSS.hp);
      const wait = Math.ceil((view?.recoverAt ?? 0) - c.elapsed);
      const count = view?.count ?? 0;
      const text = wait > 0 ? "Reviving in " + wait : countdown(seconds) + " · " + count + (count === 1 ? " player" : " players") +
        " · " + amount(view?.damage ?? 0) + " damage";
      if (text !== totals.textContent) totals.textContent = text;
    }
    if (won && view && c.elapsed - victory >= 4.3 && (dialog.open || field() && !resultsSeen)) {
      if (results.hidden) showResults(results, view);
      brief.hidden = true;
      resultsSeen = true;
      if (!dialog.open) dialog.showModal();
    }
    if (dialog.open) {
      timer.textContent = won ? "Defeated" : (c.open ? "Ends in " : "Starts in ") + countdown(seconds);
      hint.textContent = won && view?.gold ? "+" + raidRewardText(view) : "";
      action.textContent = field() ? "Town" : c.open && !won ? "Join" : "Close";
      action.classList.toggle("guild-button--primary", field() || c.open && !won);
    }
  }

  function tick() {
    const now = options.serverTime(), c = worldBossClock(now);
    const second = Math.floor(now / 1000);
    const canPlay = !!coop && options.playing();
    if (second !== seenSecond) {
      if (canPlay && seenSecond >= 0) {
        const warning = c.next - WORLD_BOSS.notice * 1000;
        if (now >= warning && seenSecond * 1000 < warning) options.announce("World Boss in 5 min · Town", 4);
        if (c.elapsed < 3 && seenSecond * 1000 < c.start) options.announce("The Christmas Dragon is landing in Town!");
      }
      seenSecond = second;
    }
    if (round !== c.round || previousMap !== options.map()) {
      if (previousMap && previousMap !== options.map()) close();
      round = c.round;
      previousMap = options.map();
      reset();
    }
    button.hidden = !canPlay || !town();
    if (!coop || (!field() && !town())) {
      if (scene || dialog.open) close();
      if (lastRead === -Infinity) { coop?.worldBoss(false); lastRead = now; }
      sheet = undefined;
      return;
    }
    if (!canPlay || document.hidden) { scene = null; hud.hidden = true; lastRead = -Infinity; return; }
    if (!c.open && field()) {
      scene = null;
      hud.hidden = true;
      if (now >= nextAttempt && !traveling) {
        nextAttempt = now + 5000;
        options.announce("The Dragon has left.");
        leave();
      }
      return;
    }
    if (now - lastRead >= (field() ? 100 : dialog.open || c.open ? 250 : 1000) || now < lastRead) read(now, c);
    if (!c.open || (town() && view?.hp === 0)) {
      joining = false;
      scene = null;
      sheet = undefined;
      return;
    }
    if (field() && now - lastSend >= 2400) request(RAID_ACTION.present);
    if (!field() && !joining && !near() && flightStart < 0) return;
    prepareArt(now);
    if (!sheet?.complete || !sheet.naturalWidth) return;
    if (town() && flightStart < 0 && near() && !traveling) flightStart = c.elapsed;
    if (town() && flightStart < 0) return;
    const flight = c.elapsed - flightStart;
    if (town() && flight >= TOUCHDOWN && !landed) {
      landed = true;
      if (near() && flight < TOUCHDOWN + .5) options.sound("impact");
    }
    if (town() && joining && !traveling && flight >= FLYOVER_SECONDS) {
      joining = false;
      options.sound("portal");
      void travel(options.enter).then(ok => { if (!ok && town()) options.announce("Couldn’t enter. Tap Boss to retry."); });
    }
    scene ??= { field: field(), time: 0, round, flight: 0, death: -1, hit: 1, health: 100, target, sheet };
    scene.time = c.elapsed;
    scene.flight = flight;
    scene.death = victory < 0 ? -1 : c.elapsed - victory;
    scene.hit = Math.max(0, c.elapsed - lastHit);
    scene.health = view?.health ?? 100;
  }
  // Reframe the square just during the entrance. Keep the simulation camera
  // untouched so teleportation and normal movement can resume without a jump.
  function render(draw: () => void) {
    if (!joining || !scene || scene.field || scene.flight >= FLYOVER_SECONDS) return draw();
    const { clientWidth: width, clientHeight: height } = options.canvas;
    if (!width || !height) return draw();
    const { x, y, zoom } = camera;
    const t = Math.min(1, Math.max(0, Math.min(scene.flight, FLYOVER_SECONDS - scene.flight) / .72));
    const focus = t * t * (3 - 2 * t);
    camera.zoom += (Math.min(zoom, width / 650, height / 540) - zoom) * focus;
    camera.x += (LANDING.x - width / camera.zoom / 2 - x) * focus;
    camera.y += (LANDING.y - 75 - height / camera.zoom / 2 - y) * focus;
    try { draw(); } finally { camera.x = x; camera.y = y; camera.zoom = zoom; }
  }
  return {
    tick, tapTown, hit, render, scene: () => scene,
    health: () => field() ? scene?.health : undefined,
    isOpen: () => dialog.open,
    blocksInput: () => joining || field() && (!scene || !scene.health || target.dead),
    target: () => field() && scene?.health && !target.dead ? target : null,
  };
}
