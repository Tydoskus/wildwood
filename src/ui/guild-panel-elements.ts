import { createGuildEmblem } from "../game/guild-emblems";
import type { GuildRankId } from "../../shared/guilds";

const counts = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
export const formatGuildCount = (value: number) => counts.format(value);
export const guildDate = (micros: string) => new Date(Number(BigInt(micros) / 1000n));

export function createGuildPanelElements(doc: Document, isBusy: () => boolean,
  applyPortrait: (node: HTMLElement, icon: number, identity?: string) => void) {
  const element = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string) => {
    const node = doc.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  function button(label: string, action: () => void, style = "secondary", disabled = false, key = label) {
    const node = element("button", label, `guild-button guild-button--${style}`);
    node.type = "button"; node.disabled = isBusy() || disabled; node.dataset.focusKey = key;
    node.addEventListener("click", action); return node;
  }
  function mark(name: string, className = "guild-mark", emblem?: number, rank?: GuildRankId) {
    const node = createGuildEmblem(doc, name, className, emblem);
    if (rank) node.classList.add(`guild-rank-border--${rank}`);
    return node;
  }
  function heading(parent: HTMLElement, title: string, detail?: string) {
    const node = element("div", undefined, "guild-section-heading");
    node.append(element("h3", title));
    if (detail) node.append(element("p", detail));
    parent.append(node); return node;
  }
  function empty(parent: HTMLElement, title: string, detail: string) {
    const node = element("div", undefined, "guild-empty");
    node.append(element("h3", title), element("p", detail)); parent.append(node); return node;
  }
  function row(parent: HTMLElement, title: string, detail: string) {
    const node = element("div", undefined, "guild-row");
    const copy = element("div", undefined, "guild-row-copy");
    copy.append(element("strong", title), element("span", detail));
    node.append(copy); parent.append(node); return node;
  }

  return { doc, element, button, mark, heading, empty, row, applyPortrait };
}

export type GuildPanelElements = ReturnType<typeof createGuildPanelElements>;
