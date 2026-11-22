export type ProfileSkillKind =
  | "archery"
  | "swordplay"
  | "sorcery"
  | "mining"
  | "woodcutting"
  | "fishing"
  | "smithing"
  | "fletching"
  | "enchanting"
  | "cooking";

export type SkillVisual = {
  color: string;
  svg: string;
};

const SKILL_VISUALS: Readonly<Record<ProfileSkillKind, SkillVisual>> = {
  archery: {
    color: "#6be088",
    svg: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M5 19C4.5 11.5 11.5 4.5 19 5M5 19L19 5M14 5h5v5M5 19l-1.5 1.5M8 16l-1.5 4.5"/></svg>',
  },
  swordplay: {
    color: "#eb7c70",
    svg: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M19 4l-3 1-8.5 8.5 3 3L19 8l0-4zM6 12l6 6M4.5 19.5l3-3"/></svg>',
  },
  sorcery: {
    color: "#b794ff",
    svg: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3zM5 19l3-3m11 3l-2-2"/></svg>',
  },
  mining: {
    color: "#e2b262",
    svg: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M14.5 5.5C11 4 7 5 4.5 7.5L9 9l6 6 1.5 4.5C19 17 20 13 18.5 9.5M14 10l-9 9"/></svg>',
  },
  woodcutting: {
    color: "#84d46c",
    svg: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M14 4c3 1 5 3.5 5 6.5 0 2-1.2 3.5-3.2 4L12 11l2-7zM12 11l-7.5 8.5"/></svg>',
  },
  fishing: {
    color: "#5ec6f2",
    svg: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M19 12c-2.5 3.2-6 4.5-9.5 3.5L5 18v-12l4.5 2.5C13 7.5 16.5 8.8 19 12z"/><circle cx="14.5" cy="11.5" r="1" fill="currentColor"/></svg>',
  },
  smithing: {
    color: "#e8985a",
    svg: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M4 9h15l1 2.5c-1.5 1.5-3.2 2-5 2H9.5c-2.5 0-4.2-1.2-5.5-3.5V9zm5 4.5L7.5 19h9L15 13.5"/></svg>',
  },
  fletching: {
    color: "#7dd9b2",
    svg: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M19 5L5 19M19 5c-4.5.3-8 2.2-10 6l4 4c3.8-2 5.7-5.5 6-10zM5 15v4h4"/></svg>',
  },
  enchanting: {
    color: "#9aa4ff",
    svg: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M12 3l6 6-6 12-6-12 6-6zm-6 6h12"/></svg>',
  },
  cooking: {
    color: "#f5a752",
    svg: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M12 3.5c2.2 2.4 4.5 4.8 4.5 8a4.5 4.5 0 0 1-9 0c0-1.7.8-3.3 2-4.6.2 1.2.9 2 1.8 2.4-.5-2-.2-4 .7-5.8zM5 19.5h14"/></svg>',
  },
};

export function skillVisual(kind: string): SkillVisual {
  return SKILL_VISUALS[kind as ProfileSkillKind] ?? { color: "#cfd6df", svg: SKILL_VISUALS.mining.svg };
}
