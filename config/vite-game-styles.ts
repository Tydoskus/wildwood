import { readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "postcss";
import type { Plugin } from "vite";

/**
 * The local game and UI Studio can serve game.css as ordinary CSS. Vite
 * copies public/ verbatim, so inline its ordered imports in the build copy
 * before fingerprinting. Each screen lives one level below the asset root.
 */
export function readGameStyles(directory = "public/assets/wildstat") {
  const read = (file: string) => readFileSync(join(directory, file), "utf8");
  const files = new Set<string>();
  const manifest = parse(read("game.css"), { from: join(directory, "game.css") });
  for (const node of manifest.nodes) {
    if (node.type === "comment") continue;
    if (node.type !== "atrule" || node.name !== "import") throw node.error("Only screen imports belong in game.css");
    const file = /^url\("(styles\/[a-z0-9-]+\.css)"\)$/.exec(node.params)?.[1];
    if (!file || files.has(file)) throw node.error("Invalid or duplicate game.css import: " + node.params);
    files.add(file);
  }
  if (!files.size) throw new Error("game.css has no imports");
  const css = Array.from(files, file => read(file).replace(/url\(\s*(["']?)\.\.\//g, "url($1")).join("");
  return { css, files };
}

export function gameStyles(): Plugin {
  return {
    name: "wildstat-game-styles",
    apply: "build",
    writeBundle({ dir }) {
      if (!dir) return;
      const directory = join(dir, "assets/wildstat");
      const { css, files } = readGameStyles(directory);
      writeFileSync(join(directory, "game.css"), css);
      for (const file of files) unlinkSync(join(directory, file));
    },
  };
}
