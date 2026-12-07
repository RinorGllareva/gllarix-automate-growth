import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Plugin } from "vite";

/**
 * `POST /__leadgen/start`: starts Gllarix Lead Gen (leadgen/run_server.py) when the Get leads button finds it offline.
 *
 * Only in `vite dev` (apply: "serve"): a browser page can't start programs, but the local dev server can. Vercel builds
 * never contain it. Only Atlas's own pages may call it (Origin check), and it only ever starts that one script.
 */
const ALLOWED_ORIGINS = ["http://atlas.localhost:8081", "http://localhost:8081"];

export const leadGenPlugin = (dir: string): Plugin => ({
  name: "atlas-leadgen-start",
  apply: "serve",
  configureServer(server) {
    let startedAt = 0;
    server.middlewares.use("/__leadgen/start", (req, res) => {
      const send = (status: number, body: object) => {
        res.statusCode = status;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(body));
      };
      if (req.method !== "POST") return send(405, { error: "POST only" });
      if (!ALLOWED_ORIGINS.includes(req.headers.origin ?? "")) return send(403, { error: "not from Atlas" });
      const python = join(dir, ".venv", "Scripts", "python.exe");
      if (!existsSync(python)) return send(500, { error: `Lead Gen isn't installed yet: double-click "Start Lead Gen.cmd" in ${dir} once.` });
      // A second click while it is still booting doesn't start a second copy (the port would clash anyway).
      if (Date.now() - startedAt < 20_000) return send(202, { started: false, reason: "already starting" });
      startedAt = Date.now();
      const child = spawn(python, ["run_server.py"], { cwd: dir, detached: true, stdio: "ignore", windowsHide: true });
      child.unref(); // keeps running when the dev server stops, like starting it by hand
      server.config.logger.info("[leadgen] started Lead Gen (run_server.py)");
      send(202, { started: true });
    });
  },
});
