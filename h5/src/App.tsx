import { useEffect, useState, type ReactNode } from "react";
import { Capacitor } from "@capacitor/core";
import { App as NativeApp } from "@capacitor/app";
import { checkAppUpdate, isAndroidApp, type AppUpdateInfo } from "./appUpdate";
import { AuthProvider, useAuth } from "./auth/AuthProvider";
import { LoginSheet } from "./auth/LoginSheet";
import { isLocale, LOCALES, loadLocale, saveLocale, t, type Locale } from "./copy";
import { getJson } from "./api";
import type { ConfigPayload } from "./types";
import { IconForYou, IconHome, IconMe, IconRewards, IconSearch } from "./icons";
import { ForYouPage } from "./pages/ForYouPage";
import { HomePage } from "./pages/HomePage";
import { HomePreview } from "./pages/HomePreview";
import { MePage } from "./pages/MePage";
import { PlayPage } from "./pages/PlayPage";
import { RewardsPage } from "./pages/RewardsPage";
import { SearchPage } from "./pages/SearchPage";
import { UpdateSheet } from "./ui/UpdateSheet";
import { LocaleMenu } from "./ui/LocaleMenu";
import { toast, ToastHost } from "./ui/toast";

const UPDATE_DISMISSED_KEY = "minitv.update_dismissed_build";

type Tab = "home" | "foryou" | "rewards" | "me";

interface TabItem {
  id: Tab;
  key: string;
  renderIcon: (active: boolean) => ReactNode;
}

const TABS: TabItem[] = [
  { id: "home", key: "nav.home", renderIcon: (active) => <IconHome active={active} /> },
  { id: "foryou", key: "nav.foryou", renderIcon: (active) => <IconForYou active={active} /> },
  { id: "rewards", key: "nav.rewards", renderIcon: (active) => <IconRewards active={active} /> },
  { id: "me", key: "nav.me", renderIcon: (active) => <IconMe active={active} /> },
];

export function App() {
  if (new URLSearchParams(window.location.search).get("ops-preview") === "1") return <HomePreview />;
  return (
    <AuthProvider>
      <AppShell />
    </AuthProvider>
  );
}

function AppShell() {
  const { loginOpen, closeLogin, refresh } = useAuth();
  const [locale, setLocale] = useState<Locale>(loadLocale);
  const [enabledLocales, setEnabledLocales] = useState<Locale[]>(() => LOCALES.map((item) => item.code));
  const [tab, setTab] = useState<Tab>("home");
  const [dramaId, setDramaId] = useState<number | null>(null);
  const [searching, setSearching] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<AppUpdateInfo | null>(null);

  const dismissUpdate = () => {
    if (updateInfo) {
      try { sessionStorage.setItem(UPDATE_DISMISSED_KEY, String(updateInfo.latestBuild)); } catch {}
    }
    setUpdateInfo(null);
  };

  useEffect(() => {
    let active = true;
    getJson<ConfigPayload>("/v1/config")
      .then((cfg) => {
        if (!active || !Array.isArray(cfg?.enabled_locales)) return;
        const allowed = cfg.enabled_locales.filter(isLocale);
        if (allowed.length === 0) return;
        setEnabledLocales(allowed);
        setLocale((current) => {
          if (allowed.includes(current)) return current;
          const fallback: Locale = allowed.includes("en") ? "en" : allowed[0];
          saveLocale(fallback);
          return fallback;
        });
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!isAndroidApp()) return;
    let active = true;
    checkAppUpdate()
      .then((info) => {
        if (!active || !info) return;
        let dismissed = "";
        try { dismissed = sessionStorage.getItem(UPDATE_DISMISSED_KEY) || ""; } catch {}
        if (dismissed !== String(info.latestBuild)) setUpdateInfo(info);
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const listener = NativeApp.addListener("backButton", () => {
      if (updateInfo) dismissUpdate();
      else if (loginOpen) closeLogin();
      else if (dramaId != null) setDramaId(null);
      else if (searching) setSearching(false);
      else if (tab !== "home") setTab("home");
      else void NativeApp.exitApp();
    });
    return () => { void listener.then((handle) => handle.remove()); };
  }, [updateInfo, loginOpen, closeLogin, dramaId, searching, tab]);

  // Stripe sends the browser back here after Checkout. Clean the flag out of the
  // URL and re-read /v1/me so the "Premium active" strip appears immediately.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const result = params.get("checkout");
    if (!result) return;
    params.delete("checkout");
    const query = params.toString();
    window.history.replaceState({}, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
    if (result === "success") {
      setTab("me");
      void refresh();
      toast(t(locale, "premium_paid"));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const changeLocale = (next: Locale) => {
    saveLocale(next);
    setLocale(next);
  };

  const playing = dramaId != null;

  return (
    <div className="app" id="app">
      {import.meta.env.VITE_DEMO_MODE === "1" && !playing && (
        <div style={{ textAlign: "center", background: "#33220e", color: "#ffd99a", padding: "6px 12px", fontSize: 12 }}>
          {t(locale, "demo_banner")}
        </div>
      )}
      <header className="desktop-header">
        <button
          className="desktop-brand"
          type="button"
          onClick={() => { setDramaId(null); setSearching(false); setTab("home"); }}
          aria-label="18banana.tv Home"
        >
          <img className="brand-logo" src="/brand-logo.png" alt="" aria-hidden="true" />
          <span className="brand-name">18banana.tv</span>
        </button>
        <nav className="desktop-nav" aria-label="Primary navigation">
          {TABS.map((item) => {
            const active = item.id === tab && !searching && !playing;
            return (
              <button
                key={item.id}
                type="button"
                className={active ? "desktop-nav-item on" : "desktop-nav-item"}
                aria-current={active ? "page" : undefined}
                onClick={() => { setDramaId(null); setSearching(false); setTab(item.id); }}
              >
                {t(locale, item.key)}
              </button>
            );
          })}
        </nav>
        <div className="desktop-tools">
          <button className="desktop-search" type="button" onClick={() => setSearching(true)}>
            <IconSearch />
            <span>{t(locale, "search")}</span>
          </button>
          <LocaleMenu locale={locale} onChange={changeLocale} variant="desktop" enabledLocales={enabledLocales} />
        </div>
      </header>
      {!playing && tab !== "me" && (
        <header className="topbar">
          {searching ? null : tab === "home" ? (
            <div className="brand" role="heading" aria-level={1}>
              <img className="brand-logo" src="/brand-logo.png" alt="" aria-hidden="true" />
              <span className="brand-name">18banana.tv</span>
            </div>
          ) : (
            <h1>{t(locale, TABS.find((item) => item.id === tab)!.key)}</h1>
          )}
          <span style={{ flex: 1 }} />
          <LocaleMenu locale={locale} onChange={changeLocale} variant="mobile" enabledLocales={enabledLocales} />
          {!searching && (
            <button className="icon-btn search-btn" onClick={() => setSearching(true)} aria-label={t(locale, "search")}>
              <IconSearch />
            </button>
          )}
        </header>
      )}
      <main className={playing || tab === "foryou" ? "stage bleed" : "stage"}>
        {playing ? (
          <PlayPage
            dramaId={dramaId}
            locale={locale}
            onBack={() => setDramaId(null)}
            onOpenRewards={() => { setDramaId(null); setTab("rewards"); }}
          />
        ) : searching ? (
          <SearchPage locale={locale} onBack={() => setSearching(false)} onOpen={(id) => { setSearching(false); setDramaId(id); }} />
        ) : tab === "home" ? (
          <HomePage locale={locale} onOpen={setDramaId} />
        ) : tab === "foryou" ? (
          <ForYouPage locale={locale} onOpenDrama={setDramaId} />
        ) : tab === "me" ? (
          <MePage locale={locale} enabledLocales={enabledLocales} onLocale={changeLocale} onOpen={setDramaId} />
        ) : (
          <RewardsPage locale={locale} onExplore={(target) => setTab(target)} />
        )}
      </main>
      {!playing && !searching && !loginOpen && (
        <nav className="tabs" role="tablist">
          {TABS.map((item) => {
            const active = item.id === tab;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                data-tab={item.id}
                aria-selected={active}
                className={active ? "tab-item on" : "tab-item"}
                onClick={() => setTab(item.id)}
              >
                <span className="tab-icon">{item.renderIcon(active)}</span>
                <span className="tab-label">{t(locale, item.key)}</span>
              </button>
            );
          })}
        </nav>
      )}
      <LoginSheet locale={locale} />
      {updateInfo && (
        <UpdateSheet locale={locale} update={updateInfo} onClose={dismissUpdate} />
      )}
      <ToastHost />
    </div>
  );
}
