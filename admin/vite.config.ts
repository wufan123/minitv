import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  const target = process.env.VITE_PROXY_TARGET ?? env.VITE_PROXY_TARGET ?? "http://127.0.0.1:18110";
  const proxy = { target, changeOrigin: true };
  return {
    // admin.minitv.us rewrites only "/" to the R2 object /admin/index.html.
    // Built assets must therefore live under /admin/ as well.
    // Dev stays at "/" so http://127.0.0.1:5173/dramas works; Vite otherwise
    // rejects any path outside the public base and prints the error the user hit.
    base: command === "build" ? "/admin/" : "/",
    plugins: [react()],
    server: {
      host: "0.0.0.0",
      port: 5173,
      strictPort: true,
      proxy: {
        "/admin/v1": proxy,
        "/partner/v1": proxy,
        "/v1": proxy,
      },
    },
  };
});
