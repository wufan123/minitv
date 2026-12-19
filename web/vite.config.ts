import { fileURLToPath } from "node:url";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

const page = (name: string) => fileURLToPath(new URL(`./${name}`, import.meta.url));

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  const target = process.env.VITE_PROXY_TARGET ?? env.VITE_PROXY_TARGET ?? "http://127.0.0.1:18110";
  return {
    plugins: [react()],
    build: {
      rollupOptions: {
        // Two pages: the React site plus a standalone legal page served at /privacy.html.
        // R2 custom domains serve exact keys, so a flat .html file is what makes the
        // privacy policy reachable without adding a URL rewrite rule.
        input: {
          main: page("index.html"),
          privacy: page("privacy.html"),
        },
      },
    },
    server: {
      port: 5174,
      proxy: { "/v1": { target, changeOrigin: true, secure: false } },
    },
  };
});
