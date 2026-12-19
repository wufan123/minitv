import { useEffect, useState } from "react";
import { t, type Locale } from "../copy";
import { IconForYou, IconHome, IconMe, IconRewards, IconSearch } from "../icons";
import { HomePage, type HomePreviewData } from "./HomePage";

type Draft = Omit<HomePreviewData, "onTab" | "onBanner" | "onFloor"> & { locale: Locale };

export function HomePreview() {
  const [draft, setDraft] = useState<Draft | null>(null);
  const parentOrigin = document.referrer ? new URL(document.referrer).origin : window.location.origin;
  const send = (type: string, value?: string | number) => window.parent.postMessage({ type, value }, parentOrigin);
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (event.source !== window.parent || event.origin !== parentOrigin || event.data?.type !== "minitv-home-draft") return;
      const data = event.data.draft;
      if (data && Array.isArray(data.tabs) && Array.isArray(data.banners) && Array.isArray(data.groups)
          && (data.locale === "en" || data.locale === "zh")) setDraft(data);
    };
    window.addEventListener("message", receive);
    send("minitv-home-ready");
    return () => window.removeEventListener("message", receive);
  }, [parentOrigin]);
  if (!draft) return <div className="center">…</div>;
  const locale = draft.locale;
  const nav = [
    { key: "home", icon: <IconHome active /> },
    { key: "foryou", icon: <IconForYou active={false} /> },
    { key: "rewards", icon: <IconRewards active={false} /> },
    { key: "me", icon: <IconMe active={false} /> },
  ];
  return <div className="app">
    {import.meta.env.VITE_DEMO_MODE === "1" && <div style={{ textAlign: "center", background: "#33220e", color: "#ffd99a", padding: "6px 12px", fontSize: 12 }}>
      {locale === "zh" ? "功能演示 · 测试样片与测试金币 · 不产生真实付款" : "Demo · Sample videos and test coins · No real payments"}
    </div>}
    <header className="topbar">
      <div className="brand" role="heading" aria-level={1}>
        <img className="brand-logo" src="/brand-logo.png" alt="" aria-hidden="true" />
        <span className="brand-name">18banana.tv</span>
      </div>
      <span style={{ flex: 1 }} />
      <button className="icon-btn" onClick={() => send("minitv-home-locale", locale === "zh" ? "en" : "zh")}>{locale === "zh" ? "EN" : "中"}</button>
      <button className="icon-btn search-btn" aria-label={t(locale, "search")}><IconSearch /></button>
    </header>
    <main className="stage"><HomePage locale={locale} onOpen={() => undefined} preview={{ ...draft,
      onTab: (code) => send("minitv-home-tab", code), onBanner: (index) => send("minitv-home-banner", index), onFloor: (id) => send("minitv-home-floor", id) }} /></main>
    <nav className="tabs" role="tablist">{nav.map(({ key, icon }) => <button key={key} type="button" role="tab" data-tab={key}
      aria-selected={key === "home"} className={key === "home" ? "tab-item on" : "tab-item"}>
      <span className="tab-icon">{icon}</span><span className="tab-label">{t(locale, `nav.${key}`)}</span>
    </button>)}</nav>
  </div>;
}
