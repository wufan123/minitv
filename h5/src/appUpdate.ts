import { App as NativeApp } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { getJson } from "./api";

export interface AndroidReleaseInfo {
  filename: string;
  build: number;
  version: string;
  url?: string;
  size?: number;
}

export interface CurrentAppInfo {
  version: string;
  build: number;
}

export interface AppUpdateInfo {
  currentVersion: string;
  currentBuild: number;
  latestVersion: string;
  latestBuild: number;
  downloadUrl: string;
  filename: string;
  size?: number;
}

const APK_FILENAME_RE = /^MiniTV-\d+-[a-f0-9]{12}\.apk$/;

export function isAndroidApp(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
}

export async function getCurrentAppInfo(): Promise<CurrentAppInfo | null> {
  if (!isAndroidApp()) return null;
  const info = await NativeApp.getInfo();
  return {
    version: info.version || "0.1.0",
    build: Number.parseInt(info.build, 10) || 0,
  };
}

export async function checkAppUpdate(): Promise<AppUpdateInfo | null> {
  if (!isAndroidApp()) return null;
  const [current, latest] = await Promise.all([
    getCurrentAppInfo(),
    getJson<AndroidReleaseInfo | null>("/v1/downloads/android"),
  ]);
  if (!current || !latest) return null;
  if (
    typeof latest.build !== "number" ||
    !Number.isFinite(latest.build) ||
    latest.build <= current.build ||
    !APK_FILENAME_RE.test(latest.filename)
  ) {
    return null;
  }
  const base = (import.meta.env.VITE_API_BASE || "").replace(/\/$/, "");
  const path =
    typeof latest.url === "string" && latest.url.startsWith("/")
      ? latest.url
      : `/v1/downloads/android/${latest.filename}`;
  return {
    currentVersion: current.version,
    currentBuild: current.build,
    latestVersion: latest.version || `0.1.${latest.build}`,
    latestBuild: latest.build,
    downloadUrl: base ? `${base}${path}` : path,
    filename: latest.filename,
    size: typeof latest.size === "number" && latest.size > 0 ? latest.size : undefined,
  };
}

export function openUpdateDownload(url: string): void {
  const opened = window.open(url, "_blank", "noopener,noreferrer");
  if (!opened) {
    window.location.href = url;
  }
}
