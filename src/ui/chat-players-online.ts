import type { OnlinePlayer } from "../../shared/online-players";
import { endlessStageNumber } from "../../shared/campaign-registry";
import { proceduralMapNumber } from "../../shared/procedural-maps";
import { formatPlayerPower } from "../game/power-display";
import { setChatAttribute, setChatHidden, setChatText } from "./chat-refresh-cache";
import { appendPlayerIdentity } from "./player-identity";

const PEOPLE_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><g fill="currentColor"><circle cx="16.4" cy="8" r="3.4" opacity=".6"/><path d="M15.8 13c3.9 0 6.7 2.3 6.7 5.6v.9h-6.2c0-2.7-1-4.8-2.8-6.2.7-.2 1.5-.3 2.3-.3Z" opacity=".6"/><circle cx="8.3" cy="8.6" r="4.1"/><path d="M8.3 14.2c4 0 6.8 2.1 6.8 5.3v.9H1.5v-.9c0-3.2 2.8-5.3 6.8-5.3Z"/></g></svg>`;
/** How often the open list asks again. */
const RELOAD_MS = 10_000;

/** Chat's Players Online button and the list it opens: who is on, the map they are on and their power. */
export function createChatPlayersOnline(options: {
  document: Document;
  load: () => Promise<OnlinePlayer[]> | undefined;
  mapName: (mapId: string) => string;
  nameColor: (identity: string) => number | undefined;
  localIdentity: () => string;
  openPlayer?: (identity: string, name: string) => void;
  paintPortrait: (portrait: HTMLElement, icon: number, identity: string) => void;
  /** Opened or closed: the messages behind it show or hide. */
  changed: () => void;
}) {
  const doc = options.document;
  const button = doc.createElement("button");
  button.type = "button"; button.className = "chat-online-button"; button.innerHTML = PEOPLE_SVG;
  const count = doc.createElement("span");
  button.append(count);
  const root = doc.createElement("section");
  root.className = "chat-online"; root.hidden = true; root.setAttribute("aria-label", "Players Online");
  const heading = doc.createElement("div");
  heading.className = "chat-online-heading";
  const title = doc.createElement("h3"), powerTitle = doc.createElement("span");
  title.textContent = "Players Online"; powerTitle.textContent = "True Power";
  heading.append(title, powerTitle);
  const status = doc.createElement("p");
  status.className = "chat-online-status"; status.setAttribute("role", "status");
  const list = doc.createElement("div");
  list.className = "chat-online-list";
  root.append(heading, status, list);

  let open = false, loading = false, loadedAt = 0, session = 0, drawn = "";
  /** Rows on screen by what they show, so a reload rebuilds only the players who changed. */
  let rows = new Map<string, HTMLElement>();

  /** An Endless map is named from its number: its config builds the whole map. */
  function placeName(mapId: string) {
    const index = proceduralMapNumber(mapId);
    return index ? `Endless ${endlessStageNumber(index)}` : options.mapName(mapId);
  }
  function row(player: OnlinePlayer) {
    const item = doc.createElement("button");
    item.type = "button"; item.className = "chat-online-row";
    item.classList.toggle("is-you", player.identity === options.localIdentity());
    const portrait = doc.createElement("span");
    portrait.className = "chat-profile-icon chat-online-portrait";
    options.paintPortrait(portrait, player.profileIcon, player.identity);
    const about = doc.createElement("span"), name = doc.createElement("span"), place = doc.createElement("span");
    about.className = "chat-online-about"; name.className = "chat-online-name"; place.className = "chat-online-place";
    appendPlayerIdentity(name, { identity: player.identity, name: player.name, nameColor: options.nameColor(player.identity) }, { chat: true });
    place.textContent = placeName(player.mapId);
    about.append(name, place);
    const power = doc.createElement("span");
    power.className = "chat-online-power"; power.textContent = formatPlayerPower(player.power);
    item.append(portrait, about, power);
    item.addEventListener("click", () => options.openPlayer?.(player.identity, player.name));
    return item;
  }
  async function load() {
    if (loading) return;
    const started = session, request = options.load();
    if (!request) { setChatText(status, "Reconnect to see who is online."); setChatHidden(status, false); return; }
    loading = true; loadedAt = performance.now();
    if (!drawn) setChatText(status, "Loading…");
    try {
      const players = await request;
      if (started !== session) return;
      setChatHidden(status, true);
      const next = JSON.stringify(players);
      if (next !== drawn) {
        const top = list.scrollTop;
        const kept = new Map(players.map(player => {
          const key = JSON.stringify(player);
          return [key, rows.get(key) ?? row(player)] as const;
        }));
        list.replaceChildren(...kept.values()); rows = kept;
        list.scrollTop = top; drawn = next;
      }
    } catch (error) {
      if (started !== session || drawn) return;
      setChatText(status, error instanceof Error ? error.message : "Could not load who is online.");
    } finally { loading = false; }
  }
  function setOpen(next: boolean) {
    if (open === next) return;
    open = next; root.hidden = !open; button.setAttribute("aria-expanded", String(open));
    session++; drawn = ""; rows = new Map(); list.replaceChildren(); setChatHidden(status, false);
    if (open) void load();
    options.changed();
  }
  button.setAttribute("aria-expanded", "false");
  button.addEventListener("click", () => setOpen(!open));
  return {
    button, root, isOpen: () => open, close: () => setOpen(false),
    refresh(online: number | null, visible: boolean) {
      setChatText(count, String(online ?? 0));
      setChatAttribute(button, "aria-label", `Players Online: ${online ?? 0}`);
      if (!visible) { setOpen(false); return; }
      if (open && document.visibilityState !== "hidden" && performance.now() - loadedAt >= RELOAD_MS) void load();
    },
  };
}
