import { Capacitor } from "@capacitor/core";
import { useEffect, useRef, useState } from "react";
import { getJson } from "../api";
import type { Locale } from "../copy";
import type { HomeAd } from "../types";
import "./home-promotions.css";

type Props = { locale: Locale; preview: boolean };

const DISMISS_KEY = "minitv.app_download_dismissed";

export function AppDownload({ locale, preview }: Props) {
  const [file, setFile] = useState("");
  const [dismissed, setDismissed] = useState(() => {
    try { return sessionStorage.getItem(DISMISS_KEY) === "1"; } catch { return false; }
  });
  useEffect(() => {
    if (Capacitor.isNativePlatform()) return;
    let active = true;
    getJson<{ filename: string } | null>("/v1/downloads/android")
      .then(info => {
        if (active && info && /^MiniTV-\d+-[a-f0-9]{12}\.apk$/.test(info.filename)) setFile(info.filename);
      }).catch(() => {});
    return () => { active = false; };
  }, []);
  if (!file || dismissed) return null;
  const href = preview ? undefined : (import.meta.env.VITE_API_BASE || "") + "/v1/downloads/android/" + file;
  const close = () => {
    setDismissed(true);
    try { sessionStorage.setItem(DISMISS_KEY, "1"); } catch {}
  };
  return (
    <div className="app-download" role="region" aria-label={locale === "zh" ? "下载 APP" : "Download APP"}>
      <img className="app-download-icon" src="/brand-logo.png" alt="" aria-hidden="true" />
      <span className="app-download-divider" aria-hidden="true" />
      <div className="app-download-copy">
        <strong className="app-download-title">
          {locale === "zh" ? "下载 18banana.tv APP" : "Download 18banana.tv APP"}
        </strong>
        <span className="app-download-sub">
          {locale === "zh" ? "更流畅观看 · 随时追剧" : "Smoother playback · Watch anytime"}
        </span>
      </div>
      <a
        className="app-download-cta"
        download={file}
        href={href}
        title={locale === "zh" ? "下载 Android 安装包" : "Download Android APK"}
      >
        {locale === "zh" ? "立即下载" : "Download"}
      </a>
      <button
        type="button"
        className="app-download-close"
        onClick={close}
        aria-label={locale === "zh" ? "关闭下载提示" : "Dismiss download banner"}
      >
        ×
      </button>
    </div>
  );
}

export function HomeAds({ items, preview, locale }: Props & { items: HomeAd[] }) {
  const viewport = useRef<HTMLDivElement>(null);
  const group = useRef<HTMLDivElement>(null);
  const [loop, setLoop] = useState(false);
  useEffect(() => {
    const box = viewport.current;
    const row = group.current;
    if (!box || !row) return;
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setLoop(!media.matches && row.scrollWidth > box.clientWidth);
    const observer = new ResizeObserver(sync);
    observer.observe(box);
    observer.observe(row);
    media.addEventListener("change", sync);
    sync();
    return () => { observer.disconnect(); media.removeEventListener("change", sync); };
  }, [items.length]);
  if (!items.length) return null;
  const render = (copy: boolean) => <div className="promo-group" ref={copy ? undefined : group} aria-hidden={copy || undefined}>
    {items.map((ad, i) => <a key={i} href={preview ? undefined : ad.target_url} target="_blank"
      rel="noopener noreferrer sponsored" tabIndex={copy ? -1 : undefined} title={ad.title}>
      <span>{ad.title.slice(0, 1)}<img key={ad.icon_url} src={ad.icon_url} alt="" referrerPolicy="no-referrer"
        onError={e => { e.currentTarget.hidden = true; }} /></span>
      <strong>{ad.title}</strong>
    </a>)}
  </div>;
  return <section className="home-promos" aria-label={locale === "zh" ? "广告" : "Sponsored"}>
    <div className="promo-viewport" ref={viewport}>
      <div className={loop ? "promo-track moving" : "promo-track"}
        style={{ animationDuration: items.length * 3.5 + "s" }}>
        {render(false)}{loop && render(true)}
      </div>
    </div>
  </section>;
}
