import { GUILD_COMBAT_VERSION, simulateGuildBattle } from "../../shared/guild-combat";
import {
  DEFAULT_GUILD_FORMATION_SHAPE, GUILD_FORMATION_SHAPE_LIST, GUILD_FORMATION_SHAPE_META,
  guildFighterRole, guildShapePositions,
  type GuildFormationShape, type GuildRoleBucket,
} from "../../shared/guild-formations";
import type { GuildFighter, GuildReport, GuildSnapshot } from "../../shared/guilds";
import { itemDefinition } from "../../shared/items";

export type FormationSandboxState = {
  myShape: GuildFormationShape;
  enemyShape: GuildFormationShape;
  mode: "guild" | "demo";
};

type FormationSandboxOptions = {
  doc: Document;
  snapshot: GuildSnapshot;
  busy: boolean;
  canSave: boolean;
  state: FormationSandboxState;
  applyPortrait: (target: HTMLElement, icon: number, identity?: string) => void;
  onStateChange: (next: FormationSandboxState) => void;
  onSaveFormation: (shape: GuildFormationShape) => void;
  onTestBattle: (report: GuildReport) => void;
};

type VisualMember = {
  fighter: GuildFighter;
  profileIcon: number;
  isSelf: boolean;
  role: GuildRoleBucket;
};

const ROLE_SHORT: Record<GuildRoleBucket, string> = { front: "F", flank: "S", back: "B" };

const DEMO_TEMPLATES: readonly { name: string; weapon: string; hp: number; dmg: number; armor: number; rate: number; range: number; speed: number; skills?: GuildFighter["skills"] }[] = [
  { name: "Vanguard 1", weapon: "iron_sword", hp: 1450, dmg: 135, armor: 55, rate: 0.85, range: 75, speed: 165, skills: { whirlwind: 22, deflect: 24, cleave: true } },
  { name: "Vanguard 2", weapon: "iron_sword", hp: 1400, dmg: 132, armor: 52, rate: 0.85, range: 75, speed: 165, skills: { shockwave: 20, deflect: 20, bloodlust: true } },
  { name: "Vanguard 3", weapon: "wooden_sword", hp: 1320, dmg: 128, armor: 48, rate: 0.88, range: 75, speed: 165, skills: { whirlwind: 18, deflect: 18 } },
  { name: "Flanker 1", weapon: "common_dagger", hp: 980, dmg: 148, armor: 22, rate: 0.58, range: 70, speed: 235, skills: { backstab: 28, poison: 26, dodge: 18 } },
  { name: "Flanker 2", weapon: "common_dagger", hp: 960, dmg: 144, armor: 20, rate: 0.58, range: 70, speed: 235, skills: { backstab: 26, poison: 24, dodge: 16 } },
  { name: "Archer 1", weapon: "starter_bow", hp: 920, dmg: 152, armor: 18, rate: 0.72, range: 215, speed: 185, skills: { arrowStorm: 20, ricochet: 22 } },
  { name: "Archer 2", weapon: "starter_bow", hp: 900, dmg: 148, armor: 18, rate: 0.74, range: 215, speed: 185, skills: { piercingShot: 22, ricochet: 18 } },
  { name: "Archer 3", weapon: "starter_bow", hp: 880, dmg: 144, armor: 16, rate: 0.74, range: 210, speed: 185, skills: { arrowStorm: 18 } },
  { name: "Mage 1", weapon: "starter_staff", hp: 870, dmg: 160, armor: 16, rate: 0.88, range: 215, speed: 175, skills: { meteor: 22, chain: 24, manaShield: true } },
  { name: "Mage 2", weapon: "starter_staff", hp: 850, dmg: 155, armor: 15, rate: 0.90, range: 210, speed: 175, skills: { frostNova: 24, chain: 20, manaShield: true } },
];

function fighterFromMember(member: NonNullable<GuildSnapshot["guild"]>["members"][number], sidePrefix: string): GuildFighter {
  const power = Math.max(100, member.warSetup?.snapshotPower ?? member.power ?? 1000);
  const scale = Math.pow(power / 1000, 0.36);
  const weapon = member.warSetup?.weaponItem || "wooden_sword";
  const def = itemDefinition(weapon)?.weapon;
  const isRanged = def?.mode === "RANGED";
  const isDagger = def?.dagger === true;
  const maxHp = Math.round((isRanged ? 880 : isDagger ? 960 : 1360) * scale);
  const damage = Math.round((isRanged ? 150 : isDagger ? 142 : 130) * scale);
  const armor = Math.round((isRanged ? 18 : isDagger ? 22 : 50) * Math.pow(scale, 0.7));
  const attackRate = isDagger ? 0.58 : isRanged ? 0.76 : 0.86;
  const range = isRanged ? 215 : 75;
  const moveSpeed = isDagger ? 235 : isRanged ? 180 : 165;
  return {
    identity: `${sidePrefix}:${member.identity}`,
    name: member.name,
    weaponItem: weapon,
    formation: member.warSetup?.formation ?? "midline",
    doctrine: member.warSetup?.doctrine ?? "hold",
    range,
    moveSpeed,
    appearance: { rightHandItem: weapon },
    fighter: { maxHp, damage, armor, regen: Math.round(maxHp * 0.005), attackRate },
    skills: isDagger
      ? { backstab: 24, poison: 20, dodge: 14 }
      : isRanged
        ? (weapon.includes("staff") ? { meteor: 20, chain: 22, manaShield: true } : { arrowStorm: 20, ricochet: 20 })
        : { whirlwind: 20, deflect: 20, cleave: true },
  };
}

function buildDemoSquad(sidePrefix: string): VisualMember[] {
  return DEMO_TEMPLATES.map((tpl, i) => {
    const fighter: GuildFighter = {
      identity: `${sidePrefix}:demo-${i}`,
      name: tpl.name,
      weaponItem: tpl.weapon,
      range: tpl.range,
      moveSpeed: tpl.speed,
      appearance: { rightHandItem: tpl.weapon },
      fighter: { maxHp: tpl.hp, damage: tpl.dmg, armor: tpl.armor, regen: 6, attackRate: tpl.rate },
      skills: tpl.skills,
    };
    return {
      fighter,
      profileIcon: i % 8,
      isSelf: false,
      role: guildFighterRole(fighter),
    };
  });
}

function buildVisualTeams(snapshot: GuildSnapshot, mode: "guild" | "demo"): { left: VisualMember[]; right: VisualMember[] } {
  const own = snapshot.guild;
  if (mode === "demo" || !own || !own.members.length) {
    return { left: buildDemoSquad("att"), right: buildDemoSquad("def") };
  }
  const sorted = [...own.members].sort((a, b) =>
    (b.warSetup?.snapshotPower ?? b.power ?? 0) - (a.warSetup?.snapshotPower ?? a.power ?? 0)
    || a.name.localeCompare(b.name),
  );
  const left: VisualMember[] = sorted.map(member => {
    const fighter = fighterFromMember(member, "att");
    return {
      fighter,
      profileIcon: member.profileIcon ?? 0,
      isSelf: member.identity === snapshot.identity,
      role: guildFighterRole(fighter),
    };
  });
  const right: VisualMember[] = sorted.map(member => {
    const fighter = fighterFromMember(member, "def");
    return {
      fighter,
      profileIcon: member.profileIcon ?? 0,
      isSelf: false,
      role: guildFighterRole(fighter),
    };
  });
  return { left, right };
}

/**
 * Interactive dark-matte Guild Formation picker & unlimited client-side Test Battle sandbox.
 * Updates unit positions in-place via CSS transforms so switching shapes smoothly glides the whole squad.
 */
export function renderGuildFormationSandbox(parent: HTMLElement, options: FormationSandboxOptions) {
  const { doc, snapshot, busy, canSave, applyPortrait, onStateChange, onSaveFormation, onTestBattle } = options;
  const own = snapshot.guild;
  if (!own) return;

  const savedShape = own.formation ?? DEFAULT_GUILD_FORMATION_SHAPE;
  let state: FormationSandboxState = { ...options.state };

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string) => {
    const node = doc.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  };

  // Header + live squad mode toggle (Your Guild vs 10v10 Demo).
  const head = el("div", undefined, "guild-section-heading guild-formation-head");
  const headTitle = el("h3", "Formation");
  const modeBar = el("div", undefined, "guild-formation-mode");
  const guildModeBtn = el("button", `Guild (${own.members.length})`, `guild-button guild-formation-mode-btn${state.mode === "guild" ? " is-active" : ""}`);
  const demoModeBtn = el("button", "10v10 Demo", `guild-button guild-formation-mode-btn${state.mode === "demo" ? " is-active" : ""}`);
  guildModeBtn.type = "button";
  demoModeBtn.type = "button";
  modeBar.append(guildModeBtn, demoModeBtn);
  head.append(headTitle, modeBar);
  parent.append(head);

  // Interactive top-down arena board.
  const board = el("div", undefined, "guild-formation-board");
  board.setAttribute("role", "img");
  board.setAttribute("aria-label", "Guild formation preview");
  const midLine = el("div", undefined, "guild-formation-midline");
  const leftTag = el("span", `${own.name} · ${GUILD_FORMATION_SHAPE_META[state.myShape].label}`, "guild-formation-tag guild-formation-tag--left");
  const rightTag = el("span", `Test · ${GUILD_FORMATION_SHAPE_META[state.enemyShape].label}`, "guild-formation-tag guild-formation-tag--right");
  const unitsLayer = el("div", undefined, "guild-formation-units");
  board.append(midLine, leftTag, rightTag, unitsLayer);
  parent.append(board);

  const summary = el("p", GUILD_FORMATION_SHAPE_META[state.myShape].summary, "guild-formation-summary");
  parent.append(summary);

  // Your Guild's Formation Shape picker (6 shapes).
  const shapeGrid = el("div", undefined, "guild-formation-grid");
  const myShapeButtons = new Map<GuildFormationShape, HTMLButtonElement>();
  for (const def of GUILD_FORMATION_SHAPE_LIST) {
    const btn = el("button", def.label, `guild-button guild-formation-chip${state.myShape === def.id ? " is-active" : ""}`);
    btn.type = "button";
    btn.disabled = busy;
    btn.dataset.focusKey = `formation-${def.id}`;
    btn.setAttribute("aria-pressed", String(state.myShape === def.id));
    shapeGrid.append(btn);
    myShapeButtons.set(def.id, btn);
  }
  parent.append(shapeGrid);

  // Primary Save CTA (officers only, active/green when dirty) + Test Battle CTA.
  const ctaRow = el("div", undefined, "guild-formation-cta");
  const saveBtn = el("button", "Save Formation", "guild-button guild-button--primary guild-formation-save");
  saveBtn.type = "button";
  saveBtn.dataset.focusKey = "save-formation";
  const testBtn = el("button", "Test Battle", "guild-button guild-button--secondary guild-formation-test");
  testBtn.type = "button";
  testBtn.dataset.focusKey = "test-formation-battle";
  if (canSave) ctaRow.append(saveBtn);
  ctaRow.append(testBtn);
  parent.append(ctaRow);

  // Enemy test shape row.
  const enemyGroup = el("div", undefined, "guild-formation-enemy-group");
  enemyGroup.append(el("span", "Test opponent shape", "guild-setup-kicker"));
  const enemyGrid = el("div", undefined, "guild-formation-enemy-grid");
  const enemyShapeButtons = new Map<GuildFormationShape, HTMLButtonElement>();
  for (const def of GUILD_FORMATION_SHAPE_LIST) {
    const btn = el("button", def.label, `guild-button guild-formation-enemy-chip${state.enemyShape === def.id ? " is-active" : ""}`);
    btn.type = "button";
    btn.disabled = busy;
    btn.setAttribute("aria-pressed", String(state.enemyShape === def.id));
    enemyGrid.append(btn);
    enemyShapeButtons.set(def.id, btn);
  }
  enemyGroup.append(enemyGrid);
  parent.append(enemyGroup);

  let teams = buildVisualTeams(snapshot, state.mode);
  let leftNodes: HTMLElement[] = [];
  let rightNodes: HTMLElement[] = [];

  function rebuildMarkers() {
    unitsLayer.replaceChildren();
    teams = buildVisualTeams(snapshot, state.mode);
    leftNodes = teams.left.map(unit => {
      const marker = el("span", undefined, `guild-formation-unit guild-formation-unit--ally${unit.isSelf ? " is-self" : ""}`);
      marker.title = `${unit.fighter.name} (${unit.role})`;
      const portrait = el("span", undefined, "guild-avatar");
      applyPortrait(portrait, unit.profileIcon, unit.fighter.identity.replace(/^att:/, ""));
      const roleDot = el("em", ROLE_SHORT[unit.role], `guild-formation-role guild-formation-role--${unit.role}`);
      marker.append(portrait, roleDot);
      unitsLayer.append(marker);
      return marker;
    });
    rightNodes = teams.right.map(unit => {
      const marker = el("span", undefined, "guild-formation-unit guild-formation-unit--enemy");
      marker.title = `Test ${unit.fighter.name} (${unit.role})`;
      marker.append(el("em", ROLE_SHORT[unit.role], `guild-formation-role guild-formation-role--${unit.role}`));
      unitsLayer.append(marker);
      return marker;
    });
    updateLayout();
  }

  function updateLayout() {
    const leftPts = guildShapePositions(teams.left.map(u => u.fighter), 0, state.myShape);
    const rightPts = guildShapePositions(teams.right.map(u => u.fighter), 1, state.enemyShape);
    // Map combat coords x∈[80..920], y∈[60..580] cleanly into percentage positions inside the board.
    const toPctX = (x: number) => `${Math.max(4, Math.min(96, ((x - 80) / 840) * 100)).toFixed(2)}%`;
    const toPctY = (y: number) => `${Math.max(10, Math.min(90, ((y - 50) / 540) * 100)).toFixed(2)}%`;

    leftPts.forEach((pt, i) => {
      const node = leftNodes[i];
      if (!node) return;
      node.style.left = toPctX(pt.x);
      node.style.top = toPctY(pt.y);
    });
    rightPts.forEach((pt, i) => {
      const node = rightNodes[i];
      if (!node) return;
      node.style.left = toPctX(pt.x);
      node.style.top = toPctY(pt.y);
    });

    leftTag.textContent = `${state.mode === "demo" ? "Demo" : own!.name} · ${GUILD_FORMATION_SHAPE_META[state.myShape].label}`;
    rightTag.textContent = `Test · ${GUILD_FORMATION_SHAPE_META[state.enemyShape].label}`;
    summary.textContent = `${GUILD_FORMATION_SHAPE_META[state.myShape].label} — ${GUILD_FORMATION_SHAPE_META[state.myShape].summary}`;

    for (const [id, btn] of myShapeButtons) {
      const active = state.myShape === id;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", String(active));
    }
    for (const [id, btn] of enemyShapeButtons) {
      const active = state.enemyShape === id;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", String(active));
    }
    guildModeBtn.classList.toggle("is-active", state.mode === "guild");
    demoModeBtn.classList.toggle("is-active", state.mode === "demo");

    const dirty = state.myShape !== savedShape;
    saveBtn.disabled = busy || !dirty;
    saveBtn.textContent = dirty ? `Save ${GUILD_FORMATION_SHAPE_META[state.myShape].label}` : "Saved";
    saveBtn.classList.toggle("guild-button--primary", dirty);
    saveBtn.classList.toggle("guild-button--secondary", !dirty);
    testBtn.disabled = busy;
  }

  for (const [id, btn] of myShapeButtons) {
    btn.addEventListener("click", () => {
      state = { ...state, myShape: id };
      onStateChange(state);
      updateLayout();
    });
  }
  for (const [id, btn] of enemyShapeButtons) {
    btn.addEventListener("click", () => {
      state = { ...state, enemyShape: id };
      onStateChange(state);
      updateLayout();
    });
  }
  guildModeBtn.addEventListener("click", () => {
    if (state.mode === "guild") return;
    state = { ...state, mode: "guild" };
    onStateChange(state);
    rebuildMarkers();
  });
  demoModeBtn.addEventListener("click", () => {
    if (state.mode === "demo") return;
    state = { ...state, mode: "demo" };
    onStateChange(state);
    rebuildMarkers();
  });
  saveBtn.addEventListener("click", () => {
    if (!busy && canSave && state.myShape !== savedShape) onSaveFormation(state.myShape);
  });
  testBtn.addEventListener("click", () => {
    const attackers = teams.left.map(u => u.fighter);
    const defenders = teams.right.map(u => u.fighter);
    const result = simulateGuildBattle(attackers, defenders, undefined, GUILD_COMBAT_VERSION, {
      attackerFormation: state.myShape,
      defenderFormation: state.enemyShape,
    });
    const attName = `${state.mode === "demo" ? "Demo" : own.name} (${GUILD_FORMATION_SHAPE_META[state.myShape].label})`;
    const defName = `Test (${GUILD_FORMATION_SHAPE_META[state.enemyShape].label})`;
    onTestBattle({
      id: `sandbox-${Date.now()}`,
      attackerId: own.id,
      defenderId: "0",
      attacker: attName,
      defender: defName,
      at: String(BigInt(Date.now()) * 1000n),
      result,
    });
  });

  rebuildMarkers();
}
