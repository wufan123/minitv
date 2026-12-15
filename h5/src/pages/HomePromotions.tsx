import { Capacitor } from "@capacitor/core";
import { useEffect, useRef, useState } from "react";
import { getJson } from "../api";
import type { Locale } from "../copy";
import type { HomeAd } from "../types";
import "./home-promotions.css";

type Props = { locale: Locale; preview: boolean };

export function AppDownload({ locale, preview }: Props) {
  const [file, setFile] = useState("");
  useEffect(() => {
    if (Capacitor.isNativePlatform()) return;
    let active = true;
    getJson<{ filename: string } | null>("/v1/downloads/android")
      .then(info => {
        if (active && info && /^MiniTV-\d+-[a-f0-9]{12}\.apk$/.test(info.filename)) setFile(info.filename);
      }).catch(() => {});
    return () => { active = false; };
  }, []);
  if (!file) return null;
  return <a className="app-download" download={file}
    href={preview ? undefined : (import.meta.env.VITE_API_BASE || "") + "/v1/downloads/android/" + file}
    title={locale === "zh" ? "下载 Android 安装包" : "Download Android APK"}>
    <svg width="17" height="20" viewBox="0 0 20 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
      <rect x="3.5" y="1.5" width="13" height="21" rx="3"/><path d="M8 19h4M10 6v8m-3-3 3 3 3-3"/>
    </svg>
    {locale === "zh" ? "下载 APP" : "Get the app"}
  </a>;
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
