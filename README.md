<p align="center">
  <img src="public/assets/wildstat/wildstat-wordmark.webp" width="520" alt="WildStat">
</p>

<p align="center"><strong>A multiplayer incremental RPG, right in your browser.</strong></p>

<p align="center"><a href="https://tydoskus.github.io/wildwood/"><strong>Play WildStat</strong></a></p>

Fight monsters, find better gear, and build your stats as you explore forests, deserts, snowlands, and beyond. Take on map bosses, challenge other players to duels, and see how far you can climb the leaderboard.

WildStat is in early access on mobile and desktop.

Found a bug? Use `/bug` in game or [open an issue](https://github.com/Tydoskus/wildwood/issues).

For native iPhone and Android test builds, see the [phone preview guide](mobile/README.md).

## Run locally

Use Node.js 22 (see [.nvmrc](.nvmrc)) and the SpacetimeDB CLI version used by [CI](.github/workflows/server-checks.yml). Run these commands from the repository root.

```sh
npm ci
npm ci --prefix spacetimedb
npm ci --prefix mobile
spacetime version install 2.19.0 --use -y
spacetime start --listen-addr 127.0.0.1:3000
```

Leave the database running. In a second terminal, run `npm run dev:local` and open [the local game](http://127.0.0.1:8000/).

The watcher publishes to the local `wildwood-balance-local` database, generates bindings in a temporary workspace, and serves the client from memory. CSS edits update in place. Client edits reload the page. Server and shared changes also republish the local module.

## How the game fits together

| Area | Start here |
| --- | --- |
| Game client | [main.ts](src/main.ts) connects the [game runtime](src/game/runtime/) and [UI](src/ui/). |
| Multiplayer | [wildstat-coop.ts](src/wildstat-coop.ts) connects the game to [client services](src/coop/) and [generated bindings](src/module_bindings/). |
| Game rules | [shared/](shared/) contains calculations used by both client and server. Tests sit beside the code they exercise. |
| Server | [index.ts](spacetimedb/src/index.ts) registers the schema and operations. Feature modules in [spacetimedb/src/](spacetimedb/src/) handle validation and state changes. |
| UI and art | [game.css](public/assets/wildstat/game.css) lists screen styles in load order. [public/](public/) holds game assets and [art-source/](art-source/) holds editable originals. |
| Development tools | [tools/](tools/) includes the Balance Lab and UI Studio. [scripts/](scripts/) and [config/](config/) handle automation and builds. [launchers/](launchers/) contains double-click shortcuts. |

To trace one feature end to end, follow a startup timing sample from the [browser collector](src/coop/services/startup-telemetry.ts) through the [shared validation rules](shared/startup-telemetry.ts) to [server storage and cleanup](spacetimedb/src/startup-telemetry.ts).

### Working on the UI

Run `npm run ui:studio` and edit the relevant [screen stylesheet](public/assets/wildstat/styles/). For shared behavior, start with [window layouts](public/assets/wildstat/styles/windows.css) and [buttons and footers](public/assets/wildstat/styles/window-controls.css). Use `element.hidden` to show or hide controls. [base.css](public/assets/wildstat/styles/base.css) handles visibility even when the component uses flex or grid.

Add new screens to [game.css](public/assets/wildstat/game.css) in cascade order. Keep artwork paths relative to the screen file, such as `url("../ui/prestige-shield.svg")`. The [build plugin](config/vite-game-styles.ts) combines the imports into one stylesheet for players.

## Check a change

| Command | What it checks |
| --- | --- |
| `npm run test:unit -- shared/offline-progress.test.ts` | One focused test file. Substitute the path you are working on. |
| `npm run check:client` | Check the release files, Android OTA coverage, client and Balance Lab types, tests and production build locally. Both release commands use this check. |
| `npm run test:unit` | The default suite. Run `npm run test:balance` separately for the progression simulator. |
| `npm run typecheck:coop` · `npm run typecheck:server` · `npm run typecheck:balance` | TypeScript for the client, server, and Balance Lab. |
| `npm run spacetime:build` | Compiles the database module locally. |
| `npm run build:client` | Builds the web client into `dist/` and verifies its assets. |
| `npm run check:release` | Checks version consistency, asset stamps, subscribed schema, and code health. |

After a schema change, run `npm run spacetime:generate` and review the diff in [src/module_bindings/](src/module_bindings/). These files are generated. Make schema edits in the server source.

Use a feature branch for development. When the [repository hooks](.githooks/README.md) are enabled, committing on `main` automatically pushes it.
