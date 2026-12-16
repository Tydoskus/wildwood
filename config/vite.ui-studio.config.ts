import { dirname, resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";

/**
 * Refresh game.css and its screen styles without losing the iframe's state.
 */
function livePublicCss(): Plugin {
  const cssPath = resolve(import.meta.dirname, "../public/assets/wildstat/game.css");
  const styles = resolve(dirname(cssPath), "styles");
  return {
    name: "wildstat-live-public-css",
    configureServer(server) {
      server.watcher.add([cssPath, styles]);
      server.watcher.on("change", changed => {
        if (resolve(changed) === cssPath || (dirname(resolve(changed)) === styles && changed.endsWith(".css"))) {
          server.ws.send({ type: "custom", event: "wildstat:css-update", data: { at: Date.now() } });
        }
      });
    },
  };
}

export default defineConfig({
  root: resolve(import.meta.dirname, "../tools"),
  publicDir: resolve(import.meta.dirname, "../public"),
  base: "./",
  plugins: [livePublicCss()],
  server: {
    fs: {
      allow: [resolve(import.meta.dirname, "..")],
    },
  },
  build: {
    rollupOptions: {
      input: {
        studio: resolve(import.meta.dirname, "../tools/ui-studio.html"),
        frame: resolve(import.meta.dirname, "../tools/ui-studio-frame.html"),
      },
    },
  },
});
