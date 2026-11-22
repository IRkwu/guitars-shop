import { createServer } from "vite";
import { fileURLToPath } from "node:url";

export async function createSsrLoader() {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const server = await createServer({
    root,
    configFile: fileURLToPath(new URL("../../vite.config.js", import.meta.url)),
    server: { middlewareMode: true, watch: null, hmr: false },
    appType: "custom",
  });

  return {
    load: (path) => server.ssrLoadModule(path),
    close: () => server.close(),
  };
}
