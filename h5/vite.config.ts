import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { appendFileSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

// Independent of the marketing site on :5174.
// VITE_PROXY_TARGET lets a dev run read the production API through the proxy
// (same-origin, so no CORS) instead of the local uvicorn.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  const target = process.env.VITE_PROXY_TARGET ?? env.VITE_PROXY_TARGET ?? "http://127.0.0.1:18110";
  return {
  plugins: [react(), {
    name: "local-player-diagnostics",
    apply: "serve",
    configureServer(server) {
      const directory = resolve(process.cwd(), "../work");
      const file = resolve(directory, "player-events.jsonl");
      server.middlewares.use("/__debug/player-events", (req, res) => {
        res.setHeader("Content-Type", "application/json");
        res.setHeader("Cache-Control", "no-store");
        if (req.method === "GET") {
          const rows = existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").slice(-100).map((line) => JSON.parse(line)) : [];
          res.end(JSON.stringify(rows));
          return;
        }
        if (req.method !== "POST") { res.statusCode = 405; res.end(); return; }
        let body = "";
        req.on("data", (chunk) => {
          body += chunk;
          if (body.length > 16000) req.destroy();
        });
        req.on("end", () => {
          try {
            const input = JSON.parse(body);
            // Keep player diagnostics only: never persist media URLs or credentials.
            const fields = ["event", "episodeId", "feed", "sourceProtocol", "paused", "readyState", "currentTime", "inline", "fullscreen", "visibility", "targetTag", "userAgent", "reason"];
            const row: Record<string, unknown> = { receivedAt: new Date().toISOString() };
            for (const key of fields) {
              if (typeof input[key] === "string") row[key] = input[key].slice(0, 600);
              else if (["number", "boolean"].includes(typeof input[key])) row[key] = input[key];
            }
            mkdirSync(directory, { recursive: true });
            appendFileSync(file, JSON.stringify(row) + "\n", "utf8");
            res.end('{"ok":true}');
          } catch { res.statusCode = 400; res.end('{"ok":false}'); }
        });
      });
    },
  }],
  server: {
    // The admin preview uses the same LAN hostname as the development site.
    host: "0.0.0.0",
    port: 5175,
    proxy: {
      "/v1": { target, changeOrigin: true, secure: true },
      // Demo covers and signed media still come from the real API server.
      "/demo": { target, changeOrigin: true, secure: true },
      "/videos": { target, changeOrigin: true, secure: true },
      "/images": { target, changeOrigin: true, secure: true },
    },
  },
  };
});
