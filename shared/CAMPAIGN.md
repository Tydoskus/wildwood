# Adding campaign content

Append maps to `campaign-registry.json` in play order. Keep existing `claimIndex`
values unchanged; they are saved boss-clear bits. The current u32 save field
supports 32 campaign claims. Endless itself has no fixed map count.

The registry drives map names, campaign access, balance entries, default portal
links, final campaign baseline, Endless entry, and prestige requirements.
Stage numbers continue across the boundary. With 25 campaign maps, players see
`endless_1` as Endless 26. Prestige 1 requires Map 15, Prestige 11 requires Map 25,
and Prestige 12 requires beating the first Endless boss. Each subsequent Prestige
requires one more boss. Use `endlessStageNumber` for display and `endlessIndexForStage`
for travel and clear requirements. Keep procedural IDs, generation and saves relative.
New map settings default to neutral multipliers when loading older balance data.

A new map still needs authored terrain/spawn camps and its boss encounter/art
integration in the game. Add its map identifier to the game's MapId type while
wiring that content. Put the spawn-camp export in `campsKey`, or provide live
spawn camps in map-designs.json. New maps can use the preceding boss claim for
access instead of adding another unlock boolean/database column.

Register boss artwork in `src/game/boss-art.json`: sheet, single image, or an
atlas manifest. The tuner discovers that registry on reload; its save operation
adds missing tuning constants. Wire those constants into any newly authored
renderer/encounter. Existing renderer styles share crop geometry with the tuner.
New attack mechanics and image loading still need their normal game integration.
