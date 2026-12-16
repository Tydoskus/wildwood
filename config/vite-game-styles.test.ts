import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "postcss";
import { expect, it, onTestFinished } from "vitest";
import { stylesheetUrl } from "../scripts/local-dev-work.mjs";
import { readGameStyles } from "./vite-game-styles";

function fixture(manifest: string) {
  const root = mkdtempSync(join(tmpdir(), "wildstat-styles-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "styles"));
  writeFileSync(join(root, "game.css"), manifest);
  return root;
}

it("keeps the cascade in import order and resolves artwork from the bundled stylesheet", () => {
  const root = fixture('@import url("styles/window.css"); /* last wins */ @import url("styles/compact.css");');
  writeFileSync(join(root, "styles/window.css"), '.icon { background: url("../ui/star.svg"); }\n');
  writeFileSync(join(root, "styles/compact.css"), '.icon { background: url("data:image/png;base64,AA=="); }\n');
  expect(readGameStyles(root).css).toBe(
    '.icon { background: url("ui/star.svg"); }\n.icon { background: url("data:image/png;base64,AA=="); }\n',
  );
});

it("rejects duplicate imports and rules that would be lost from the entry sheet", () => {
  const entry = '@import url("styles/hud.css");';
  expect(() => readGameStyles(fixture(entry + entry))).toThrow(/duplicate/);
  expect(() => readGameStyles(fixture(entry + ".hud {}"))).toThrow(/Only screen imports/);
});

it("includes every screen once, with no extra requests for nested stylesheets", () => {
  const { css, files } = readGameStyles();
  const screens = readdirSync("public/assets/wildstat/styles").filter(name => name.endsWith(".css"));
  expect(files).toEqual(new Set(screens.map(name => "styles/" + name)));
  expect(parse(css).nodes.some(node => node.type === "atrule" && node.name === "import")).toBe(false);
});

it("keeps hidden controls out of every game layout using one shared rule", () => {
  const { css } = readGameStyles();
  const sheets = ["guild.css", "auto-farm.css", "mailbox.css"];
  const root = parse([css, ...sheets.map(file => readFileSync(join("public/assets/wildstat", file), "utf8"))].join("\n"));
  const visibility: string[] = [];
  root.walkRules(rule => {
    const targetsHidden = rule.selectors.some(selector => selector.endsWith("[hidden]") || selector.startsWith("[hidden]:"));
    if (!targetsHidden) return;
    rule.walkDecls("display", decl => {
      expect(decl.value, rule.selector).toBe("none");
      expect(decl.important, rule.selector).toBe(true);
      visibility.push(rule.selector);
    });
  });
  expect(visibility).toEqual(['[hidden]:not([hidden="until-found" i])']);
});

it("refreshes the page link that owns an edited screen and leaves standalone styles alone", () => {
  expect(stylesheetUrl("public/assets/wildstat/styles/compact-hud.css")).toBe("/assets/wildstat/game.css");
  expect(stylesheetUrl("public/assets/wildstat/game.css")).toBe("/assets/wildstat/game.css");
  expect(stylesheetUrl("public/assets/wildstat/guild.css")).toBe("/assets/wildstat/guild.css");
});
