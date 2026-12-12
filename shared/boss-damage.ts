// Values already include campaign tuning and reward boosts. Do not multiply them by the
// progression reward scales again.
export const BOSS_DAMAGE_PROFILES = {
  "dragon": {
    "rain": 96,
    "cone": 480,
    "contact": 192
  },
  "spider": {
    "web": 4113.86566928202,
    "venom": 5759.411936994827,
    "contact": 3291.092535425615
  },
  "frostclaw": {
    "roar": 8378.264800440711,
    "icefall": 11729.570720616995,
    "rift": 16756.529600881422,
    "contact": 7540.43832039664
  },
  "magmalisk": {
    "bite": 66033.19993650304,
    "eruption": 44022.13329100202,
    "contact": 26413.279974601217
  },
  "gloomroot": {
    "sweep": 221186.96759149324,
    "bloom": 154830.87731404527,
    "contact": 110593.48379574662
  },
  "tidewyrm": {
    "surge": 740895.1054827704,
    "whirlpool": 518626.57383793924,
    "contact": 370447.5527413852
  },
  "koiShogun": {
    "slash": 2481726.4927747804,
    "whirlpool": 1737208.5449423462,
    "contact": 1240863.2463873902
  },
  "tempestKirin": {
    "charge": 8312872.280249446,
    "thunder": 5819010.596174612,
    "contact": 4156436.140124723
  },
  "miremaw": {
    "tongue": 27845069.047264617,
    "bogBurst": 19491548.33308523,
    "contact": 13922534.523632308
  },
  "prismshell": {
    "shatter": 93270754.57289095,
    "crystalBurst": 65289528.20102366,
    "contact": 46635377.286445476
  },
  "ironhorn": {
    "shatter": 312422772.0114435,
    "crystalBurst": 218695940.40801042,
    "contact": 156211386.00572175
  },
  "dreadreaper": {
    "shatter": 1046501541.8636277,
    "crystalBurst": 732551079.3045393,
    "contact": 523250770.93181384
  },
  "voltwarden": {
    "shatter": 3505395813.730366,
    "crystalBurst": 2453777069.611256,
    "contact": 1752697906.865183
  },
  "gravebloom": {
    "shatter": 11741788539.590723,
    "crystalBurst": 8219251977.713506,
    "contact": 5870894269.7953615
  },
  "aegisPrime": {
    "shatter": 39330679168.50915,
    "crystalBurst": 27531475417.9564,
    "contact": 19665339584.254574
  },
  "cinderjaw": {
    "shatter": 131743330743.5,
    "crystalBurst": 92220331520.45,
    "contact": 65871665371.75
  },
  "bloodthorn": {
    "shatter": 441291790179.7,
    "crystalBurst": 308904253125.79,
    "contact": 220645895089.85
  },
  "abyssalMaw": {
    "shatter": 1478165460535.9,
    "crystalBurst": 1034715822375.13,
    "contact": 739082730267.95
  },
  "tempestRex": {
    "shatter": 4951311442431.2,
    "crystalBurst": 3465918009701.84,
    "contact": 2475655721215.6
  },
  "astralCrown": {
    "shatter": 16585075001279.0,
    "crystalBurst": 11609552500895.3,
    "contact": 8292537500639.5
  },
  "sunscarab": { shatter: 55556684239284, crystalBurst: 38889678967499, contact: 27778342119642 },
  "plaguewing": { shatter: 186103780864755, crystalBurst: 130272646605328, contact: 93051890432377 },
  "boneking": { shatter: 623410445140756, crystalBurst: 436387311598529, contact: 311705222570378 },
  "jadefang": { shatter: 2088300309132504, crystalBurst: 1461810216392753, contact: 1044150154566252 },
  "voidweaver": { shatter: 6995388375532063, crystalBurst: 4896771862872444, contact: 3497694187766032 },
} as const;

/**
 * Each boss's heaviest attack. Derived, not authored: the largest value in
 * each profile above (shared/boss-damage.test.ts holds
 * them equal). Computed once at load, before a map snapshot can retune the
 * profiles, so it stays the authored reference the campaign baseline expects.
 */
export const BOSS_DAMAGE_REFERENCE: { readonly [K in keyof typeof BOSS_DAMAGE_PROFILES]: number } = Object.freeze(
  Object.fromEntries(Object.entries(BOSS_DAMAGE_PROFILES).map(([boss, profile]) => [boss, Math.max(...Object.values(profile))])),
) as { readonly [K in keyof typeof BOSS_DAMAGE_PROFILES]: number };
