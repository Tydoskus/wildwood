import { WORLD_BOSS, raidRewards, raidRewardText, worldBossClock } from "../../shared/world-boss";
import { EXCHANGE_NAME } from "../../shared/exchange";
import type { createWorldBossService, WorldBossView } from "../coop/services/world-boss-service";
import type { PlayerAppearanceAssets } from "../game/player-appearance";
import type { PlayGameSound } from "../game/runtime/game-sounds";
import { BOSS_ART } from "../game/runtime/boss/boss-art";
import { arenaHeight, arenaWidth } from "../game/runtime/boss/winter-arena";
import { createWorldBossArena, selectedSpot, type RaidOutfit } from "../game/runtime/boss/world-boss-arena";

export type WorldBossAssets = { playerAppearanceAssets: PlayerAppearanceAssets; actorShadowSprite: HTMLImageElement };
type Options = {
  coop: ReturnType<typeof createWorldBossService> | null;
  toolbar: HTMLElement;
  inTown: () => boolean;
  playing: () => boolean;
  serverTime: () => number;
  prepare: () => void;
  announce: (s: string) => void;
  sound: PlayGameSound;
  assets: () => WorldBossAssets;
  outfit: () => RaidOutfit;
  lowPower: () => boolean;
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
  const { coop, toolbar } = options;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "settings-button";
  button.setAttribute("aria-label", "World Boss");
  button.hidden = true;
  button.innerHTML =
    '<img class="toolbar-icon" src="assets/wildstat/icons/Icon_Battle_Candy_v2.webp" alt=""><span class="toolbar-label">Boss</span>';
  toolbar.insertBefore(button, toolbar.querySelector("#townBtn"));
  const dialog = document.createElement("dialog");
  dialog.className = "world-boss";
  dialog.setAttribute("aria-label", "World Boss");
  dialog.innerHTML = `
    <div class="guild-window">
      <header><h2>World Boss</h2><span data-time></span>
        <button type="button" class="guild-button guild-button--icon" aria-label="Close" data-close>×</button>
      </header>
      <div class="world-boss-stage">
        <div class="world-boss-bar"><i></i><strong></strong></div>
        <canvas aria-label="Dodge by tapping a spot or pressing 1 to 5"></canvas>
        <section class="world-boss-results" aria-label="Top damage" hidden></section>
      </div>
      <footer>
        <div class="world-boss-totals"><span data-count></span><span data-damage></span><span data-dodges></span></div>
        <div class="world-boss-controls"><span role="status"></span>
        <button class="guild-button" data-action type="button">Join</button></div>
      </footer>
    </div>`;
  document.body.append(dialog);
  const element = (selector: string) => dialog.querySelector<HTMLElement>(selector)!;
  const timer = element("[data-time]"),
    bar = element("i"),
    label = element("strong");
  const count = element("[data-count]"),
    damage = element("[data-damage]"),
    dodges = element("[data-dodges]");
  const hint = element("[role=status]"),
    action = dialog.querySelector<HTMLButtonElement>("[data-action]")!;
  const canvas = dialog.querySelector("canvas")!;
  const results = element(".world-boss-results");
  let paint: ReturnType<typeof createWorldBossArena> | null = null;
  let lane: number | null = null,
    round = -1,
    sent = -1,
    lastSend = 0,
    lastFrame = -1,
    lastRead = -1;
  let seenSecond = -1,
    lastNotice = -1,
    lastSound = -1,
    victory = -1,
    generation = 0;
  let error = "",
    view: WorldBossView | null | undefined;
  const set = (el: HTMLElement, value: string) => {
    if (el.textContent !== value) el.textContent = value;
  };
  const clock = () => worldBossClock(options.serverTime());

  function leave() {
    if (lane !== null && view?.hp !== 0) void coop?.playWorldBoss(round, WORLD_BOSS.spots).catch(() => {});
    generation++;
    lane = null;
    sent = -1;
  }
  function close() {
    leave();
    if (dialog.open) dialog.close();
    coop?.worldBoss(false);
    view = undefined;
    paint = null;
    canvas.width = canvas.height = 1;
  }
  function send(now: number) {
    if (lane === null || !coop || view?.hp === 0 || document.hidden) return;
    // Coalesce quick swipes. Always send the last selection, including after a burst of input.
    if (sent !== -1 && now - lastSend < (sent === lane ? 2500 : 155)) return;
    const token = generation;
    lastSend = now;
    sent = lane;
    void coop.playWorldBoss(round, lane).catch(() => {
      if (generation !== token) return;
      lane = null;
      sent = -1;
      error = "Couldn’t join. Check your connection and try again.";
      lastRead = -1;
    });
  }
  function choose(i: number) {
    if (lane === null || view?.hp === 0) return;
    const next = Math.max(0, Math.min(WORLD_BOSS.spots - 1, i));
    if (next !== lane) options.sound("step-snow");
    lane = next;
    send(options.serverTime());
  }
  function aim(e: PointerEvent) {
    const rect = canvas.getBoundingClientRect();
    choose(selectedSpot((e.clientX - rect.left) / rect.width));
  }
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId);
    aim(e);
  };
  canvas.onpointermove = (e) => {
    if (canvas.hasPointerCapture(e.pointerId)) aim(e);
  };
  dialog.onkeydown = (e) => {
    e.stopPropagation();
    if (e.key === "Escape") {
      e.preventDefault();
      close();
      return;
    }
    if (lane === null) return;
    if (/^[1-5]$/.test(e.key)) choose(Number(e.key) - 1);
    else if (["ArrowLeft", "a", "A"].includes(e.key)) choose(lane - 1);
    else if (["ArrowRight", "d", "D"].includes(e.key)) choose(lane + 1);
    else return;
    e.preventDefault();
  };
  dialog.onkeyup = (e) => e.stopPropagation();
  dialog.oncancel = (e) => {
    e.preventDefault();
    close();
  };
  element("[data-close]").onclick = close;
  action.onclick = () => {
    const c = clock();
    if (lane !== null || view?.hp === 0 || !c.open) {
      close();
      return;
    }
    if (view === undefined || !paint) return;
    generation++;
    error = "";
    lane = view?.lane ?? 2;
    send(options.serverTime());
    lastRead = -1;
  };
  button.onclick = () => {
    if (!options.inTown() || !options.playing() || dialog.open) return;
    options.prepare();
    results.hidden = true;
    error = "";
    victory = -1;
    lastFrame = lastRead = lastSound = -1;
    round = clock().round;
    dialog.showModal();
    const token = ++generation;
    const sheet = new Image();
    sheet.onload = () => {
      if (token !== generation || !dialog.open) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        error = "Couldn’t open the arena.";
        return;
      }
      const { playerAppearanceAssets, actorShadowSprite } = options.assets();
      paint = createWorldBossArena(ctx, sheet, playerAppearanceAssets, options.outfit(), actorShadowSprite);
      lastRead = -1;
    };
    sheet.onerror = () => {
      if (token === generation) error = "Couldn’t load the Dragon. Reopen to retry.";
    };
    sheet.src = "assets/wildstat/" + BOSS_ART.DRAGON.sheet;
    tick();
  };
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && dialog.open) close();
  });

  function read(now: number, c: ReturnType<typeof clock>) {
    lastRead = now;
    const data = coop?.worldBoss(c.open);
    view = data && data.round === c.round ? data : data === undefined && c.open ? undefined : null;
    const won = view?.hp === 0;
    if (won && victory < 0) {
      victory = lane === null ? c.elapsed - 5 : c.elapsed;
      if (lane !== null) options.sound("portal");
    }
    if (!won) {
      victory = -1;
      results.hidden = true;
    } else if (view && results.hidden && c.elapsed - victory >= 4.3) {
      showResults(results, view);
    }
    const seconds = c.open ? Math.ceil(WORLD_BOSS.duration - c.elapsed) : Math.ceil((c.next - now) / 1000);
    const hp = Math.ceil(view?.hp ?? WORLD_BOSS.hp);
    set(timer, won ? "Defeated" : (c.open ? "Ends in " : "Starts in ") + countdown(seconds));
    bar.style.width = (100 * hp) / WORLD_BOSS.hp + "%";
    set(label, WORLD_BOSS.name + "   " + amount(hp) + " / " + amount(WORLD_BOSS.hp));
    const n = view?.count ?? 0;
    set(count, n + (n === 1 ? " player" : " players"));
    const preview = !won && lane === null && !view?.seconds;
    set(damage, preview ? WORLD_BOSS.gearChance * 100 + "% Eternal drop" : amount(view?.damage ?? 0) + " damage");
    set(dodges, preview ? "1 winner" : (view?.dodges ?? 0) + " dodges");
    const join = lane === null && c.open && !won;
    const rewards = raidRewards({ seconds: view?.seconds ?? 0 });
    set(
      hint,
      won
        ? view?.gold
          ? "+" + raidRewardText(view)
          : "Dragon defeated"
        : error ||
            (!c.open
              ? "Starts every hour in Town"
              : !paint || view === undefined
                ? "Connecting…"
                : join
                  ? WORLD_BOSS.fullCredit + "s to earn " + raidRewardText(WORLD_BOSS) + " on victory"
                  : "Tap to dodge · " + raidRewardText(rewards) + " on victory"),
    );
    set(action, join ? "Join" : !won && c.open ? "Leave" : "Close");
    action.classList.toggle("guild-button--primary", join);
    action.disabled = join && (view === undefined || !paint);
    if (lane !== null && view?.hp && view.second !== lastSound) {
      if (lastSound >= 0) options.sound(view.second % 6 === 0 ? "impact" : view.second % 6 === 4 ? "cast" : "hit");
      lastSound = view.second;
    }
  }
  function tick() {
    const now = options.serverTime();
    const second = Math.floor(now / 1000);
    if (second !== seenSecond) {
      const canPlay = Boolean(coop && options.playing());
      button.hidden = !canPlay || !options.inTown();
      if (canPlay && seenSecond >= 0) {
        const c = worldBossClock(now);
        const early = c.next - now <= WORLD_BOSS.notice * 1000;
        if (
          (early || c.elapsed < 3) &&
          lastNotice !== second &&
          (early ? c.next - seenSecond * 1000 > WORLD_BOSS.notice * 1000 : seenSecond * 1000 < c.start)
        ) {
          options.announce(early ? "World Boss in 5 min · Town" : "World Boss started in Town");
          lastNotice = second;
        }
      }
      seenSecond = second;
    }
    if (!dialog.open) return;
    if (!options.inTown() || !options.playing()) {
      close();
      return;
    }
    const c = worldBossClock(now);
    if (round !== c.round || (!c.open && lane !== null)) {
      leave();
      round = c.round;
      victory = -1;
      lastRead = -1;
    }
    if (now - lastRead >= 100 || now < lastRead || lastRead === -1) read(now, c);
    if (c.open) send(now);
    const low = options.lowPower();
    if (!paint || !results.hidden || (now >= lastFrame && now - lastFrame < (low ? 48 : 30))) return;
    lastFrame = now;
    const scale = Math.min(low ? 1 : 1.75, Math.max(0.5, (canvas.clientWidth * window.devicePixelRatio) / arenaWidth));
    if (canvas.width !== Math.round(arenaWidth * scale)) {
      canvas.width = Math.round(arenaWidth * scale);
      canvas.height = Math.round(arenaHeight * scale);
      canvas.getContext("2d")!.setTransform(canvas.width / arenaWidth, 0, 0, canvas.height / arenaHeight, 0, 0);
    }
    paint(c.elapsed, c.round, view ?? null, lane, c.open, victory < 0 ? -1 : c.elapsed - victory);
  }
  return { tick, isOpen: () => dialog.open };
}
