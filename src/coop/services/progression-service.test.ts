import { afterEach, describe, expect, it, vi } from "vitest";
import { createGameBootstrap } from "../../game/runtime/game-bootstrap";
import type { ReducerPort } from "../ports";
import type { PlayerProgress, ProgressSave } from "./progress";
import { createProgressionService, PROGRESS_STORE_WRITE_DELAY_MS, type ServerEquip } from "./progression-service";
import { bindProgressFlushOnHide } from "./flush-on-hide";

class MemoryStorage implements Storage {
  private values = new Map<string, string>();
  get length() { return this.values.size; }
  clear() { this.values.clear(); }
  getItem(key: string) { return this.values.get(key) ?? null; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  removeItem(key: string) { this.values.delete(key); }
  setItem(key: string, value: string) { this.values.set(key, String(value)); }
}

const identity = "guest-identity";

function progress(): PlayerProgress {
  const { inventory } = createGameBootstrap();
  return {
    maxHp: 100,
    damage: 4,
    attackRate: 1.56,
    projectileSpeed: 390,
    projectileCount: 1,
    attackRange: 200,
    armor: 0,
    regen: 0,
    speed: 190,
    speedOverride: 0,
    bootsCollected: false,
    inventoryJson: JSON.stringify(inventory.itemIds),
    equippedHead: inventory.equippedHead,
    equippedChest: inventory.equippedChest,
    equippedFeet: inventory.equippedFeet,
    equippedRightHand: inventory.equippedRightHand,
    equippedLeftHand: inventory.equippedLeftHand,
    cosmeticHead: "",
    cosmeticChest: "",
    cosmeticFeet: "",
    cosmeticRightHand: "",
    cosmeticLeftHand: "",
    introComplete: true,
    desertUnlocked: false,
    snowlandsUnlocked: false,
    lavaUnlocked: false,
    infernalUnlocked: false,
    waterUnlocked: false,
    samuraiUnlocked: false,
    cloudspireUnlocked: false,
    moonfenUnlocked: false,
    crystalHollowsUnlocked: false, clockworkRuinsUnlocked: false, duskfallOrchardUnlocked: false, neonBastionUnlocked: false, verdantCatacombsUnlocked: false, ionCitadelUnlocked: false,
    bowCount: 0,
    woodenArmorCount: 0,
  };
}

function saveFrom(current: PlayerProgress, changes: Partial<ProgressSave> = {}): ProgressSave {
  const {
    speedOverride: _speedOverride,
    introComplete: _introComplete,
    desertUnlocked: _desertUnlocked,
    snowlandsUnlocked: _snowlandsUnlocked,
    lavaUnlocked: _lavaUnlocked,
    infernalUnlocked: _infernalUnlocked,
    waterUnlocked: _waterUnlocked,
    samuraiUnlocked: _samuraiUnlocked,
    cloudspireUnlocked: _cloudspireUnlocked,
    moonfenUnlocked: _moonfenUnlocked,
    crystalHollowsUnlocked: _crystalHollowsUnlocked,
    clockworkRuinsUnlocked: _clockworkRuinsUnlocked,
    duskfallOrchardUnlocked: _duskfallOrchardUnlocked, neonBastionUnlocked: _neonBastionUnlocked, verdantCatacombsUnlocked: _verdantCatacombsUnlocked, ionCitadelUnlocked: _ionCitadelUnlocked,
    bowCount: _bowCount,
    woodenArmorCount: _woodenArmorCount,
    ...saved
  } = current;
  return { ...saved, enemyKills: 1, ...changes };
}

function setup(extra: Partial<Parameters<typeof createProgressionService>[0]> = {}) {
  vi.stubGlobal("window", {
    setInterval: vi.fn(() => 1),
    clearInterval: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
  const reportEnemyDefeats = vi.fn(async (_request: any): Promise<void> => {});
  const reportAutoFarmEnemyDefeats = vi.fn(async (_request: any): Promise<void> => {});
  const recordEnemyDefeats = vi.fn(async (_request: any): Promise<void> => {});
  const savePlayerProgress = vi.fn(async (): Promise<void> => {});
  const prestigeAccount = vi.fn(async (): Promise<void> => {});
  const resetPlayerProgress = vi.fn(async (): Promise<void> => {});
  const claimDeveloperItemGift = vi.fn(async (): Promise<void> => {});
  const entry = { ready: true, blocked: false, hydrated: true };
  const destroyEquipment = vi.fn(async () => {});
  const connection = { reducers: { reportEnemyDefeats, reportAutoFarmEnemyDefeats, recordEnemyDefeats, savePlayerProgress, prestigeAccount, resetPlayerProgress, claimDeveloperItemGift, destroyEquipment } };
  const reducers = {
    connection: () => connection,
    protocolBlocked: () => false,
    worldEntryBlocked: () => entry.blocked,
    runWorldReducer: async <T>(reducer: () => T | PromiseLike<T>) => await reducer(),
    sendReducer: vi.fn(),
    errorMessage: (error: unknown) => String(error),
    handleFailure: vi.fn(),
  } as unknown as ReducerPort;
  const notify = vi.fn();
  const storage = new MemoryStorage();
  const service = createProgressionService({
    ...extra,
    reducers,
    notify,
    localIdentity: () => identity,
    worldEntryReady: () => entry.ready,
    hydrationReady: () => entry.hydrated,
    activeProfileIdentity: () => identity,
    completeAccountReturn: vi.fn(),
    reserveStoppedMotion: () => ({ sequence: 1, simulationTick: 1, motionEpoch: 1 }),
    commitStoppedPosition: vi.fn(),
    storage,
    pendingProgressKey: "pending-progress",
  });
  return { reportEnemyDefeats, reportAutoFarmEnemyDefeats, recordEnemyDefeats, notify, savePlayerProgress, prestigeAccount, resetPlayerProgress, service, entry, claimDeveloperItemGift, destroyEquipment, storage };
}

describe("local progression profile snapshots", () => {
  it("keeps prestige perks through a challenge, Reflect included", () => {
    const h = setup();
    const local = { toHexString: () => identity } as never;
    h.service.tables.upsertPrestigePerk({ identity: local, keenEdge: 3, doubleStrike: 2, splitShot: 1, riposte: 1 });
    h.service.tables.upsertPrestigeExpansionPerk({ identity: local, bossSlayer: 4, secondWind: 3, longShot: 2, fleetFoot: 1 });
    const before = h.service.api.prestigePerks();
    h.service.tables.upsertPrestigeChallenge({ identity: local, active: true, completed: 2 });
    expect(h.service.api.prestigePerks()).toEqual(before);
    h.service.tables.upsertPrestigeChallenge({ identity: local, active: false, completed: 3 });
    expect(h.service.api.prestigePerks()).toEqual(before);
    expect(h.service.api.prestigeChallenge()).toEqual({ active: false, completed: 3, parked: false });
    h.service.tables.upsertPrestigeChallengeParked({ identity: local });
    expect(h.service.api.prestigeChallenge()).toMatchObject({ parked: true });
    h.service.tables.removePrestigeChallengeParked({ identity: local });
    expect(h.service.api.prestigeChallenge()).toMatchObject({ parked: false });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("merges rank-table research into the research, through a player_research row arriving later and the row's removal", () => {
    const h = setup();
    const local = { toHexString: () => identity } as never;
    h.service.tables.upsertResearchRank({ identity: local, researchId: "resourceRespawn", rank: 3 });
    expect(h.service.api.research().resourceRespawn).toBe(3);
    h.service.tables.upsertResearch({ identity: local, warcraft: 2 });
    expect(h.service.api.research()).toMatchObject({ warcraft: 2, resourceRespawn: 3 });
    h.service.tables.upsertResearchRank({ identity: local, researchId: "notANode", rank: 9 });
    expect(h.service.api.research()).not.toHaveProperty("notANode");
    h.service.tables.removeResearchRank({ identity: local, researchId: "resourceRespawn" });
    expect(h.service.api.research()).toMatchObject({ warcraft: 2, resourceRespawn: 0 });
  });

  it("removes confirmed destruction from cached and pending inventory without losing earned stats", async () => {
    const h = setup();
    const saved = { ...progress(), inventoryJson: '["samurai_hat"]', equippedHead: "samurai_hat", cosmeticHead: "samurai_hat" };
    h.service.tables.upsertProgress({ ...saved, identity: { toHexString: () => identity } } as any);
    h.service.api.saveProgress(saveFrom(saved, { damage: 123 }), false);
    expect((await h.service.api.destroyEquipment("samurai_hat")).ok).toBe(true);
    const current = h.service.api.savedProgress()!;
    expect(current.damage).toBe(123);
    expect(JSON.parse(current.inventoryJson)).not.toContain("samurai_hat");
    expect(current.equippedHead).toBe(""); expect(current.cosmeticHead).toBe("");
  });

  it("preserves inventory after rejected destruction", async () => {
    const h = setup();
    const saved = { ...progress(), inventoryJson: '["samurai_hat"]', equippedHead: "samurai_hat" };
    h.service.tables.upsertProgress({ ...saved, identity: { toHexString: () => identity } } as any);
    h.destroyEquipment.mockRejectedValueOnce(new Error("Finish your duel first."));
    expect((await h.service.api.destroyEquipment("samurai_hat")).ok).toBe(false);
    expect(h.service.api.savedProgress()!.equippedHead).toBe("samurai_hat");
  });

  it("keeps gifts pending until world entry is ready and never submits claims from a blocked session", async () => {
    const h = setup();
    h.service.tables.upsertItemGift({ identity: { toHexString: () => identity } as never, key: "gift", itemId: "superior_golden_helmet" });
    h.entry.ready = false;
    expect(h.service.api.pendingItemGift()).toBeNull();
    expect((await h.service.api.claimItemGift("gift")).ok).toBe(false);
    h.entry.ready = true; h.entry.blocked = true;
    expect(h.service.api.pendingItemGift()).toBeNull();
    expect((await h.service.api.claimItemGift("gift")).ok).toBe(false);
    expect(h.claimDeveloperItemGift).not.toHaveBeenCalled();
    h.entry.blocked = false;
    expect(h.service.api.pendingItemGift()?.key).toBe("gift");
    expect((await h.service.api.claimItemGift("gift")).ok).toBe(true);
    expect(h.claimDeveloperItemGift).toHaveBeenCalledExactlyOnceWith({ key: "gift" });
  });

  it("rechecks gift claim readiness after draining progress", async () => {
    const h = setup();
    const result = h.service.api.claimItemGift("gift");
    h.entry.blocked = true;
    expect((await result).ok).toBe(false);
    expect(h.claimDeveloperItemGift).not.toHaveBeenCalled();
  });

  it.each([true, false])("clears cutscene history only after an acknowledged character reset: success=%s", async (success) => {
    const { resetPlayerProgress, service } = setup();
    const cutscene = "wildwood-dragon-portal-cutscene-v2";
    service.tables.upsertCutsceneHistory({ identity: { toHexString: () => identity }, seenMask: 1, generation: 0 } as never);
    if (!success) resetPlayerProgress.mockRejectedValueOnce(new Error("offline"));
    await service.api.resetProgress();
    expect(service.api.hasSeenPortalCutscene(cutscene)).toBe(!success);
    service.dispose();
  });

  it("returns reset failure while preserving unsent progress for retry", async () => {
    const { resetPlayerProgress, service } = setup();
    const server = progress();
    service.tables.upsertProgress({ ...server, identity: { toHexString: () => identity } } as never);
    const pending = saveFrom(server, { damage: server.damage + 10 });
    service.api.saveProgress(pending);
    resetPlayerProgress.mockRejectedValueOnce(new Error("offline"));
    expect(await service.api.resetProgress()).toMatchObject({ ok: false });
    expect(service.progressFor(identity)?.damage).toBe(pending.damage);
    service.dispose();
  });

  it("waits for an existing save and prevents stale autosaves crossing the reset", async () => {
    const { resetPlayerProgress, savePlayerProgress, service } = setup();
    const server = progress();
    let finishSave!: () => void;
    let finishReset!: () => void;
    savePlayerProgress.mockImplementationOnce(() => new Promise<void>(done => { finishSave = done; }));
    resetPlayerProgress.mockImplementationOnce(() => new Promise<void>(done => { finishReset = done; }));
    service.api.saveProgress(saveFrom(server, { damage: 50 }), true);
    const reset = service.api.resetProgress();
    service.api.saveProgress(saveFrom(server, { damage: 100 }), true);
    expect(resetPlayerProgress).not.toHaveBeenCalled();
    finishSave();
    for (let i = 0; i < 10; i++) await Promise.resolve();
    expect(resetPlayerProgress).toHaveBeenCalledTimes(1);
    expect(savePlayerProgress).toHaveBeenCalledTimes(1);
    expect(await service.api.resetProgress()).toMatchObject({ ok: false });
    finishReset();
    expect(await reset).toEqual({ ok: true });
    expect(await service.drainPendingProgress()).toBe(true);
    expect(savePlayerProgress).toHaveBeenCalledTimes(1);
    service.dispose();
  });

  it("predicts stats immediately but only confirms server-provided rewards", async () => {
    const { savePlayerProgress, service } = setup();
    const server = progress();
    service.tables.upsertProgress({
      ...server,
      identity: { toHexString: () => identity },
    } as never);

    const pending = saveFrom(server, { attackRate: 1.2, regen: 0.6 });
    service.api.saveProgress(pending);

    expect(service.progressFor(identity)).toMatchObject({ attackRate: 1.2, regen: 0.6 });

    await service.drainPendingProgress();

    expect(savePlayerProgress).not.toHaveBeenCalled();
    expect(service.progressFor(identity)).toMatchObject({ attackRate: server.attackRate, regen: server.regen });
    service.dispose();
  });
});

describe("server-calculated defeat batches", () => {
  it("discards old-map predictions even if the saved stats were already at the starting values", async () => {
    const h = setup();
    const base = { ...progress(), damage: 3, regen: .2, identity: { toHexString: () => identity } };
    h.service.tables.upsertProgress({ ...base, desertUnlocked: true, bossRewardClaims: 1 } as never);
    h.service.recordRegularEnemyDefeat("endless_62", "site:0");
    h.service.api.saveProgress(saveFrom(base, { damage: 2e22 }));
    h.service.tables.upsertProgress({ ...base, bossRewardClaims: 0 } as never);
    expect(h.service.api.savedProgress()?.damage).toBe(3);
    expect(await h.service.drainEnemyLoot()).toBe(true);
    expect(h.reportEnemyDefeats).not.toHaveBeenCalled();
    h.service.dispose();
  });

  it("sends a fresh equipment save as chosen: gear from a map not reached is not stripped", async () => {
    const h = setup(); const base = { ...progress(), equippedRightHand: "" };
    h.service.tables.upsertProgress({ ...base, identity: { toHexString: () => identity } } as never);
    h.service.api.saveProgress(saveFrom(base, { equippedHead: "neon_helmet", equippedRightHand: "starter_stone" }), true);
    expect(await h.service.drainPendingProgress()).toBe(true);
    expect(h.savePlayerProgress).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      equippedHead: "neon_helmet", equippedRightHand: "starter_stone",
    }));
    h.service.dispose();
  });

  it("holds a restored loadout until hydration, then sends it", async () => {
    const h = setup(); const base = progress(); h.entry.hydrated = false;
    h.service.api.saveProgress(saveFrom(base, { equippedRightHand: "neon_bow" }), true);
    expect(await h.service.drainPendingProgress()).toBe(false);
    expect(h.savePlayerProgress).not.toHaveBeenCalled();
    h.service.tables.upsertProgress({ ...base, identity: { toHexString: () => identity } } as never);
    h.entry.hydrated = true;
    expect(await h.service.drainPendingProgress()).toBe(true);
    expect(h.savePlayerProgress).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ equippedRightHand: "neon_bow" }));
    h.service.dispose();
  });

  it("retains gate clears until the reconnect snapshot has hydrated", async () => {
    const h = setup(); h.entry.hydrated = false;
    h.service.recordRegularEnemyDefeat("tutorial_forest", "boss");
    expect(await h.service.drainEnemyLoot()).toBe(false);
    expect(h.reportEnemyDefeats).not.toHaveBeenCalled();
    h.entry.hydrated = true;
    expect(await h.service.drainEnemyLoot()).toBe(true);
    expect(h.reportEnemyDefeats).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ mapId: "tutorial_forest", enemies: [{ enemy: "boss", count: 1 }] }));
    h.service.dispose();
  });
  it("reports a local gate without an equipment save or clearing predicted regular rewards", async () => {
    const h = setup(); const base = { ...progress(), equippedRightHand: "" };
    const order: string[] = [];
    h.savePlayerProgress.mockImplementation(async () => { order.push("equipment"); });
    h.reportEnemyDefeats.mockImplementation(async () => { order.push("boss"); });
    h.service.tables.upsertProgress({ ...base, identity: { toHexString: () => identity } } as never);
    h.service.api.saveProgress(saveFrom(base, { equippedRightHand: "starter_stone", damage: 50 }));
    h.service.recordRegularEnemyDefeat("tutorial_forest", "boss");
    expect(await h.service.drainEnemyLoot()).toBe(true);
    expect(order).toEqual(["boss"]);
    expect(h.service.progressFor(identity)?.damage).toBe(50);
    h.service.dispose();
  });

  it("does not hold a gate clear behind a failing equipment save", async () => {
    const h = setup(); const base = { ...progress(), equippedRightHand: "" };
    h.service.tables.upsertProgress({ ...base, identity: { toHexString: () => identity } } as never);
    h.savePlayerProgress.mockRejectedValueOnce(new Error("Connection lost"));
    h.service.api.saveProgress(saveFrom(base, { equippedRightHand: "starter_stone" }));
    h.service.recordRegularEnemyDefeat("tutorial_forest", "boss");
    expect(await h.service.drainEnemyLoot()).toBe(true);
    expect(h.savePlayerProgress).not.toHaveBeenCalled();
    expect(h.reportEnemyDefeats).toHaveBeenCalledOnce();
    h.service.dispose();
  });

  it("sends only enemy counts and avoids a redundant stat save", async () => {
    const h = setup(); const base = progress();
    h.service.tables.upsertProgress({ ...base, identity: { toHexString: () => identity } } as never);
    h.service.api.saveProgress(saveFrom(base, { damage: 20, enemyKills: 10 }));
    h.service.recordRegularEnemyDefeat("water_reach", "Tide Raider");
    expect(await h.service.drainPendingProgress()).toBe(true);
    expect(h.reportEnemyDefeats).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      enemies: [{ enemy: "Tide Raider", count: 1 }],
    }));
    expect(h.savePlayerProgress).not.toHaveBeenCalled();
    expect(h.service.progressFor(identity)?.damage).toBe(base.damage);
    expect(h.reportEnemyDefeats.mock.calls[0][0]).not.toHaveProperty("progress");
    h.service.dispose();
  });

  it("routes Auto Farm kills to the Auto Farm reward reducer", async () => {
    const h = setup();
    h.service.recordRegularEnemyDefeat("water_reach", "Tide Raider", true);
    expect(await h.service.drainEnemyLoot()).toBe(true);
    expect(h.reportAutoFarmEnemyDefeats).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      enemies: [{ enemy: "Tide Raider", count: 1 }],
    }));
    expect(h.reportEnemyDefeats).not.toHaveBeenCalled();
    h.service.dispose();
  });

  it("keeps equipment changes on the normal validated save path", async () => {
    const h = setup(); const base = { ...progress(), samuraiUnlocked: true };
    h.service.tables.upsertProgress({ ...base, identity: { toHexString: () => identity } } as never);
    h.service.api.saveProgress(saveFrom(base, { equippedHead: "samurai_hat", damage: 20 }));
    h.service.recordRegularEnemyDefeat("water_reach", "Tide Raider");
    expect(await h.service.drainPendingProgress()).toBe(true);
    expect(h.reportEnemyDefeats.mock.calls[0][0].progress).toBeUndefined();
    expect(h.savePlayerProgress).toHaveBeenCalledTimes(1);
    h.service.dispose();
  });

  it("does not clear newer progress when an older batch is acknowledged", async () => {
    const h = setup(); const base = progress(); let finish!: () => void;
    h.service.tables.upsertProgress({ ...base, identity: { toHexString: () => identity } } as never);
    h.reportEnemyDefeats.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    h.service.api.saveProgress(saveFrom(base, { damage: 20 }));
    h.service.recordRegularEnemyDefeat("water_reach", "Tide Raider");
    const first = h.service.drainEnemyLoot();
    h.service.api.saveProgress(saveFrom(base, { damage: 30, enemyKills: 2 }));
    finish(); await first;
    expect(h.service.progressFor(identity)?.damage).toBe(30);
    await h.service.drainPendingProgress();
    expect(h.savePlayerProgress).not.toHaveBeenCalled();
    h.service.dispose();
  });

  it("times out a stuck checkpoint and retries instead of blocking all subsequent saves", async () => {
    vi.useFakeTimers();
    try {
      const h = setup(); const base = progress();
      h.service.tables.upsertProgress({ ...base, identity: { toHexString: () => identity } } as never);
      h.reportEnemyDefeats.mockImplementationOnce(() => new Promise(() => {}));
      h.service.api.saveProgress(saveFrom(base, { damage: 20 }));
      h.service.recordRegularEnemyDefeat("water_reach", "Tide Raider");
      const first = h.service.drainEnemyLoot();
      await vi.advanceTimersByTimeAsync(15_001);
      expect(await first).toBe(false);
      expect(await h.service.drainPendingProgress()).toBe(true);
      expect(h.reportEnemyDefeats.mock.calls[1][0]).toEqual(h.reportEnemyDefeats.mock.calls[0][0]);
      expect(h.savePlayerProgress).not.toHaveBeenCalled();
      h.service.dispose();
    } finally { vi.useRealTimers(); }
  });

  it("never reports through the retired kill reducers, whatever the server answers", async () => {
    const h = setup();
    for (const refusal of ["No such reducer `report_enemy_defeats`", "Enemy defeat batches must arrive in order."]) {
      h.reportEnemyDefeats.mockImplementation(async () => { throw new Error(refusal); });
      h.service.recordRegularEnemyDefeat("water_reach", "Tide Raider");
      expect(await h.service.drainEnemyLoot()).toBe(false);
    }
    expect(h.recordEnemyDefeats).not.toHaveBeenCalled();
    h.service.dispose();
  });

  it("recovers from an expired stream without retrying the refused receipt under a new ID", async () => {
    const h = setup();
    h.service.recordRegularEnemyDefeat("water_reach", "Tide Raider");
    expect(await h.service.drainEnemyLoot()).toBe(true);
    h.reportEnemyDefeats.mockRejectedValueOnce(new Error("Enemy defeat batches must arrive in order."));
    h.service.recordRegularEnemyDefeat("water_reach", "Tide Raider");
    h.service.recordRegularEnemyDefeat("endless_1", "site:0");
    expect(await h.service.drainEnemyLoot()).toBe(true);
    const [first, refused, fresh] = h.reportEnemyDefeats.mock.calls.map(([request]) => request);
    expect(refused).toMatchObject({ streamId: first.streamId, sequence: 2n });
    expect(fresh).toMatchObject({ mapId: "endless_1", sequence: 1n });
    expect(fresh.streamId).not.toBe(first.streamId);
    expect(h.reportEnemyDefeats).toHaveBeenCalledTimes(3);
    h.service.dispose();
  });

  it("hands the bridge only to the game bundle as it starts, never to a console that asks first", () => {
    let callerIsGame = false;
    const h = setup({ gameBridgeCaller: () => callerIsGame });
    expect(h.service.api.claimGameBridge(() => 0)).toBeNull();     // the sign-in screen's console
    callerIsGame = true;
    const bridge = h.service.api.claimGameBridge(() => 0);
    expect(bridge).not.toBeNull();                                 // game.js, still unclaimed
    expect(h.service.api.claimGameBridge(() => 0)).toBeNull();
    h.service.dispose();
  });

  it("reports kills through the simulation-clock reducers with the game time behind them", async () => {
    const h = setup(); let simulated = 0;
    const bridge = h.service.api.claimGameBridge(() => simulated)!;
    expect(h.service.api.claimGameBridge(() => 0)).toBeNull();   // one claim per page
    h.service.beginSession(false);
    simulated = 12.5;
    bridge.recordRegularEnemyDefeat("water_reach", "Tide Raider", true);
    expect(await h.service.drainEnemyLoot()).toBe(true);
    expect(h.reportAutoFarmEnemyDefeats).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      mapId: "water_reach", simulatedMillis: 12_500, enemies: [{ enemy: "Tide Raider", count: 1 }],
    }));
    h.service.dispose();
  });
});

it("does not acknowledge a newer session with an old checkpoint response", async () => {
  const h = setup(); const base = progress(); let finish!: () => void;
  h.service.tables.upsertProgress({ ...base, identity: { toHexString: () => identity } } as never);
  h.reportEnemyDefeats.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  h.service.api.saveProgress(saveFrom(base, { damage: 20 }));
  h.service.recordRegularEnemyDefeat("water_reach", "Tide Raider");
  const first = h.service.drainEnemyLoot();
  h.service.beginSession(false);
  h.service.api.saveProgress(saveFrom(base, { damage: 30, enemyKills: 2 }));
  finish(); expect(await first).toBe(false);
  expect(await h.service.drainPendingProgress()).toBe(true);
  expect(h.savePlayerProgress).not.toHaveBeenCalled();
  h.service.dispose();
});

it("keeps every player's prestige level for the badge, and the full record only for the local player", () => {
  const h = setup();
  const row = (id: string, level: number) => ({ identity: { toHexString: () => id }, level, perkPoints: 1, peakPower: 5, prestigedAt: { microsSinceUnixEpoch: 1_000n } }) as never;
  h.service.tables.upsertPrestige(row("someone-else", 3));
  expect(h.service.api.prestigeLevelFor("someone-else")).toBe(3);
  expect(h.service.api.prestige()).toBeNull();
  h.service.tables.upsertPrestige(row(identity, 1));
  expect(h.service.api.prestigeLevelFor(identity)).toBe(1);
  expect(h.service.api.prestige()?.level).toBe(1);
  h.service.tables.removePrestige({ identity: { toHexString: () => "someone-else" } } as never);
  expect(h.service.api.prestigeLevelFor("someone-else")).toBe(0);
  h.service.dispose();
});

describe("local progress store writes on the kill path", () => {
  const key = `pending-progress/${identity}`;
  const storedDamage = (storage: Storage) => JSON.parse(storage.getItem(key) ?? "null")?.progress?.damage;

  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("keeps writing during continuous kills instead of waiting for a pause", () => {
    vi.useFakeTimers();
    const h = setup(); const base = progress();
    h.service.tables.upsertProgress({ ...base, identity: { toHexString: () => identity } } as never);
    for (let kill = 1; kill <= 10; kill += 1) {
      h.service.api.saveProgress(saveFrom(base, { damage: 4 + kill }));
      vi.advanceTimersByTime(500);
    }
    expect(storedDamage(h.storage)).toBeGreaterThanOrEqual(11);
    h.service.dispose();
  });

  it("writes the pending snapshot when the page hides", () => {
    vi.useFakeTimers();
    const h = setup(); const base = progress();
    h.service.tables.upsertProgress({ ...base, identity: { toHexString: () => identity } } as never);
    h.service.api.saveProgress(saveFrom(base, { damage: 40 }));
    // A kill also queues its claim, which keeps the snapshot pending until the server answers.
    h.service.recordRegularEnemyDefeat("water_reach", "Tide Raider");
    expect(storedDamage(h.storage)).toBeUndefined();
    const listeners = new Map<string, () => void>();
    const doc = { hidden: false, addEventListener: (type: string, listener: () => void) => listeners.set(`doc:${type}`, listener) };
    const win = { addEventListener: (type: string, listener: () => void) => listeners.set(`win:${type}`, listener) };
    bindProgressFlushOnHide(doc as never, win as never, force => h.service.flushPendingProgress(force));
    listeners.get("win:pagehide")!();
    expect(storedDamage(h.storage)).toBe(40);
    h.service.dispose();
  });

  it("writes the pending snapshot before a new session reads the store back", () => {
    vi.useFakeTimers();
    const h = setup(); const base = progress();
    h.service.tables.upsertProgress({ ...base, identity: { toHexString: () => identity } } as never);
    h.service.api.saveProgress(saveFrom(base, { damage: 40 }));
    h.service.beginSession(false);
    expect(storedDamage(h.storage)).toBe(40);
    h.service.dispose();
  });

  it("writes an immediate save at once, and never lets an older deferred snapshot overwrite it", () => {
    vi.useFakeTimers();
    const h = setup(); const base = progress();
    h.service.tables.upsertProgress({ ...base, identity: { toHexString: () => identity } } as never);
    h.service.api.saveProgress(saveFrom(base, { damage: 40 }));
    h.service.recordRegularEnemyDefeat("water_reach", "Tide Raider");
    h.service.api.saveProgress(saveFrom(base, { damage: 41 }), true);
    expect(storedDamage(h.storage)).toBe(41);
    vi.advanceTimersByTime(PROGRESS_STORE_WRITE_DELAY_MS);
    expect(storedDamage(h.storage)).toBe(41);
    h.service.dispose();
  });

  it("does not resurrect a cleared snapshot from a deferred write", () => {
    vi.useFakeTimers();
    const h = setup(); const base = progress();
    h.service.tables.upsertProgress({ ...base, identity: { toHexString: () => identity } } as never);
    h.service.api.saveProgress(saveFrom(base, { damage: 40 }));
    h.service.clearPendingProgress(identity);
    vi.advanceTimersByTime(PROGRESS_STORE_WRITE_DELAY_MS);
    expect(h.storage.getItem(key)).toBeNull();
    h.service.dispose();
  });
});

it("treats every portal cutscene as seen once the player has prestiged", () => {
  const h = setup();
  const cutscene = "wildwood-dragon-portal-cutscene-v2";
  h.service.tables.upsertCutsceneHistory({ identity: { toHexString: () => identity }, seenMask: 0, generation: 0 } as never);
  expect(h.service.api.hasSeenPortalCutscene(cutscene)).toBe(false);
  h.service.tables.upsertPrestige({ identity: { toHexString: () => identity }, level: 1, perkPoints: 1, peakPower: 5, prestigedAt: { microsSinceUnixEpoch: 1_000n } } as never);
  expect(h.service.api.hasSeenPortalCutscene(cutscene)).toBe(true);
  h.service.dispose();
});

it.each([true, false])("uses reset stats only after prestige succeeds: %s", async success => {
  const h = setup();
  const row = (value: PlayerProgress) => ({ ...value, identity: { toHexString: () => identity } }) as never;
  const before = { ...progress(), damage: 9000 };
  h.service.tables.upsertProgress(row(before));
  h.service.api.saveProgress(saveFrom(before, { damage: 9003 }));
  if (success) h.prestigeAccount.mockImplementationOnce(async () => { h.service.tables.upsertProgress(row(progress())); });
  else h.prestigeAccount.mockRejectedValueOnce(new Error("Defeat Aegis Prime first"));
  expect(await h.service.api.prestigeAccount()).toMatchObject({ ok: success });
  expect(h.service.api.savedProgress()?.damage).toBe(success ? 4 : 9003);
  expect(h.service.progressFor(identity)?.damage).toBe(success ? 4 : 9003);
  // The unsaved prediction is gone; only the kill queue's empty record may stay.
  const keys = Array.from({ length: h.storage.length }, (_, index) => h.storage.key(index) ?? "");
  if (success) expect(keys.filter(key => key.startsWith("pending-progress"))).toEqual([]);
  h.service.dispose();
  vi.unstubAllGlobals();
});

describe("the server's loadout is the one shown", () => {
  const row = (p: PlayerProgress) => ({ ...p, identity: { toHexString: () => identity } } as never);
  const swordsman = (rightHand: string) => ({ ...progress(), inventoryJson: '["starter_stone","eternal_sword"]', equippedRightHand: rightHand });

  it("takes a hand the server emptied while nothing local is queued", () => {
    const h = setup(); const equips: ServerEquip[] = [];
    h.service.api.setOnServerEquip(equip => equips.push(equip));
    h.service.tables.upsertProgress(row(swordsman("eternal_sword")));
    h.service.tables.upsertProgress(row(swordsman("")));
    expect(equips.at(-1)?.changes).toEqual([{ field: "equippedRightHand", itemId: "", previous: "eternal_sword" }]);
    expect(h.service.api.savedProgress()?.equippedRightHand).toBe("");
    h.service.dispose();
  });

  it("takes the server's answer when it does not put a saved weapon on, and does not send it again", async () => {
    const h = setup(); const equips: ServerEquip[] = [];
    h.service.api.setOnServerEquip(equip => equips.push(equip));
    const base = swordsman("");
    h.service.tables.upsertProgress(row(base));
    // The server's row comes back unchanged: the hand stayed empty.
    h.service.api.saveProgress(saveFrom(base, { equippedRightHand: "eternal_sword" }), true);
    expect(await h.service.drainPendingProgress()).toBe(true);
    expect(h.savePlayerProgress).toHaveBeenCalledOnce();
    expect(equips.at(-1)).toMatchObject({ refused: true, changes: [{ field: "equippedRightHand", itemId: "", previous: "eternal_sword" }] });
    expect(h.service.api.savedProgress()?.equippedRightHand).toBe("");
    h.service.dispose();
  });

  it("says nothing when the server puts the weapon on", async () => {
    const h = setup(); const equips: ServerEquip[] = [];
    h.service.api.setOnServerEquip(equip => equips.push(equip));
    const base = swordsman("");
    h.service.tables.upsertProgress(row(base));
    h.savePlayerProgress.mockImplementation(async () => { h.service.tables.upsertProgress(row(swordsman("eternal_sword"))); });
    h.service.api.saveProgress(saveFrom(base, { equippedRightHand: "eternal_sword" }), true);
    expect(await h.service.drainPendingProgress()).toBe(true);
    expect(equips).toEqual([]);
    expect(h.service.api.savedProgress()?.equippedRightHand).toBe("eternal_sword");
    h.service.dispose();
  });

  const ranger = (feet: string) => ({ ...progress(), inventoryJson: '["starter_stone","ancient_bow","ancient_ranger_boots"]',
    equippedRightHand: "ancient_bow", equippedFeet: feet });

  it("keeps boots put on from another device through a reconnect while a save is queued", () => {
    const h = setup();
    h.service.tables.upsertProgress(row(ranger("")));
    // Unreported kills keep a save queued, ahead of the row.
    h.service.api.saveProgress(saveFrom(ranger(""), { damage: 9 }));
    h.service.tables.upsertProgress(row(ranger("ancient_ranger_boots")));
    expect(h.service.api.savedProgress()?.equippedFeet).toBe("ancient_ranger_boots");
    // The reconnect restores the stored save, not the one from before the boots went on.
    h.service.beginSession(false);
    h.service.tables.upsertProgress(row(ranger("ancient_ranger_boots")));
    expect(h.service.api.savedProgress()?.equippedFeet).toBe("ancient_ranger_boots");
    h.service.dispose();
  });

  it("keeps boots put back on while the save that took them off is on its way", async () => {
    const h = setup(); const equips: ServerEquip[] = [];
    h.service.api.setOnServerEquip(equip => equips.push(equip));
    h.service.tables.upsertProgress(row(ranger("ancient_ranger_boots")));
    let land!: () => void;
    // The server takes each save as sent; the first is slow to come back.
    h.savePlayerProgress.mockImplementation(async (...args: unknown[]) => {
      h.service.tables.upsertProgress(row(ranger((args[0] as ProgressSave).equippedFeet)));
    });
    h.savePlayerProgress.mockImplementationOnce(async () => {
      await new Promise<void>(resolve => { land = resolve; });
      h.service.tables.upsertProgress(row(ranger("")));
    });
    h.service.api.saveProgress(saveFrom(ranger(""), { damage: 9 }), true);
    await vi.waitFor(() => expect(land).toBeDefined());
    // Boots back on before the first save lands: its row is that save, not the server taking them off.
    h.service.api.saveProgress(saveFrom(ranger("ancient_ranger_boots"), { damage: 9 }), true);
    land();
    expect(await h.service.drainPendingProgress()).toBe(true);
    expect(equips).toEqual([]);
    expect(h.savePlayerProgress).toHaveBeenLastCalledWith(expect.objectContaining({ equippedFeet: "ancient_ranger_boots" }));
    expect(h.service.api.savedProgress()?.equippedFeet).toBe("ancient_ranger_boots");
    h.service.dispose();
  });
});
