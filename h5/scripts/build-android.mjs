import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
const api = process.env.VITE_API_BASE || "http://8.220.191.169:3001";
const env = { ...process.env, VITE_API_BASE: api, VITE_DEMO_MODE: "1" };
const run = (command, args, cwd = root) => {
  const result = spawnSync(command, args, { cwd, env, stdio: "inherit", shell: process.platform === "win32" });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status || 1);
};
run("npm", ["run", "build"]);
run("npx", ["cap", "sync", "android"]);
run(process.platform === "win32" ? "gradlew.bat" : "./gradlew", ["assembleDebug", "--no-daemon"], resolve(root, "android"));
