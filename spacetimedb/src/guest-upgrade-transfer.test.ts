import { expect, it, vi } from "vitest";
import { campaignClaimsThrough } from "../../shared/campaign-registry";
import { ATTACK_BALANCE_VERSION, SPACETIME_AUTH_CLIENT_ID, SPACETIME_AUTH_ISSUER } from "../../shared/rules";
import { crystalFixture, identity, server } from "../../tests/helpers/crystal-hollows-fixture";
import { progressOf } from "../../tests/helpers/progress";
import { slotUpgradeKey } from "./progress-helpers";

vi.mock("spacetimedb/server", () => import("../../tests/helpers/spacetime-module"));

it.each([[3, 7], [9, 4]])("transfers a guest save once and keeps the higher upgrade (guest %i, account %i)", (guestLevel, accountLevel) => {
  const f = crystalFixture();
  const guest = identity("2"), account = f.ctx.sender;
  const code = "upgrade-link", updatedAt = f.ctx.timestamp;
  const bossRewardClaims = campaignClaimsThrough(19);
  f.db.playerProgress.identity.delete(account);
  f.progress(guest, { bossRewardClaims });
  f.seed("playerBalanceVersion", { identity: guest, version: ATTACK_BALANCE_VERSION });
  f.seed("accountLink", { code, guest, createdAt: updatedAt });
  f.ctx.senderAuth = { jwt: { issuer: SPACETIME_AUTH_ISSUER, audience: [SPACETIME_AUTH_CLIENT_ID] } };
  f.seed("playerResearch", { identity: guest, foraging: 4, warcraft: 3 });
  f.seed("playerUpgradeBench", { identity: guest, secondSlotUnlocked: true, updatedAt });
  for (const [who, level, balance] of [[guest, guestLevel, 17n], [account, accountLevel, 5n]] as const) {
    f.seed("playerGemWallet", { identity: who, balance, revision: 0n, updatedAt });
    f.seed("playerItemUpgrade", { identity: who, key: slotUpgradeKey(who, "HAND"), itemId: "HAND", level });
  }

  f.run(server.claimGuestAccount, { code });
  expect(() => f.run(server.claimGuestAccount, { code })).toThrow(/expired/i);
  expect(progressOf(f, account).bossRewardClaims).toBe(bossRewardClaims);
  expect(f.db.playerGemWallet.identity.find(account).balance).toBe(22n);
  expect(f.db.playerResearch.identity.find(account)).toMatchObject({ foraging: 4, warcraft: 3 });
  expect(f.db.playerUpgradeBench.identity.find(account).secondSlotUnlocked).toBe(true);
  expect(f.db.playerItemUpgrade.key.find(slotUpgradeKey(account, "HAND")).level).toBe(Math.max(guestLevel, accountLevel));
  expect(progressOf(f, guest)).toBeNull();
  expect(f.db.playerGemWallet.identity.find(guest)).toBeNull();
  expect(f.db.playerResearch.identity.find(guest)).toBeNull();
  expect(f.db.playerUpgradeBench.identity.find(guest)).toBeNull();
  expect(f.db.playerItemUpgrade.key.find(slotUpgradeKey(guest, "HAND"))).toBeNull();
});
