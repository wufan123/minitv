import { useEffect, useRef, useState } from "react";
import { HomeAds, AppDownload } from "./HomePromotions";
import { getJson } from "../api";
import type { Locale } from "../copy";
import { t, floorName } from "../copy";
import { formatCount } from "../format";
import { IMG, thumb } from "../img";
import {
  IconChevronRight,
  IconCrown,
  IconFire,
  IconPlaySmall,
  IconSparkle,
} from "../icons";
import type { Banner, ChannelTab, ConfigPayload, DramaCard, HomeAd, HomeGroup, HomePayload } from "../types";

interface Props {
  locale: Locale;
  onOpen: (dramaId: number) => void;
  preview?: HomePreviewData;
}

/** Operations drafts use the same rendering and limits as the live homepage. */
export interface HomePreviewData extends HomePayload {
  tabs: ChannelTab[];
  activeCode?: string;
  bannerIndex?: number;
  loading?: boolean;
  onTab?: (code: string) => void;
  onBanner?: (index: number) => void;
  onFloor?: (id: number) => void;
}

/**
 * The ops backend can be empty on a fresh environment (no ChannelTab rows).
 * Discover is the one pinned tab, so render it anyway instead of a blank page.
 */
const DEFAULT_TAB: ChannelTab = {
  code: "discover",
  title_en: "Discover",
  title_zh: "发现",
  position: 0,
  locked: true,
  group_id: null,
};

/** No banner configured: promote the first drama of the first floor instead. */
function heroFromGroups(groups: HomeGroup[], locale: Locale): Banner[] {
  for (const group of groups) {
    const [first] = group.dramas;
    if (first?.cover_url) {
      return [{
        id: -first.id,
        drama_id: first.id,
        slot: "hero",
        title: first.title,
        cover_url: first.cover_url,
        kicker: floorName(group.name, locale),
        headline: first.title,
      }];
    }
  }
  return [];
}

export function HomePage({ locale, onOpen, preview }: Props) {
  const [loadedAds, setAds] = useState<HomeAd[]>([]);
  const [loadedTabs, setTabs] = useState<ChannelTab[]>([]);
  const [loadedBanners, setBanners] = useState<Banner[]>([]);
  const [loadedGroups, setGroups] = useState<HomeGroup[]>([]);
  const [tabIndex, setTabIndex] = useState(0);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [group, setGroup] = useState<HomeGroup | null>(null);

  const load = () => {
    setLoading(true);
    setError(false);
    Promise.all([
      getJson<ConfigPayload>(`/v1/config?locale=${locale}`),
      getJson<HomePayload>("/v1/home/groups"),
    ])
      .then(([config, home]) => {
        setTabs(config.tabs);
        setBanners(home.banners);
        setGroups(home.groups);
        setAds(home.ads ?? []);
        setTabIndex((i) => (i >= config.tabs.length ? 0 : i));
      })
      .catch(() => setError(true))
      .finally(() => setLoading(false));
  };

  const isPreview = Boolean(preview);
  useEffect(() => { if (!isPreview) load(); }, [locale, isPreview]);
  const tabs = preview?.tabs ?? loadedTabs;
  const banners = preview?.banners ?? loadedBanners;
  const ads = preview?.ads ?? loadedAds;
  const groups = preview?.groups ?? loadedGroups;

  if (group) {
    return (
      <div className="group-page">
        <div className="group-bar">
          <button className="icon-btn" onClick={() => setGroup(null)}>←</button>
          <h1>{floorName(group.name, locale)}</h1>
        </div>
        <PosterGrid dramas={group.dramas} onOpen={onOpen} />
      </div>
    );
  }

  if (preview ? preview.loading : loading) return <HomeSkeleton />;
  if (!preview && error) return <div className="center"><button className="retry" onClick={load}>{t(locale, "retry")}</button></div>;

  const shown = tabs.length > 0 ? tabs : [DEFAULT_TAB];
  const selectedIndex = preview ? Math.max(0, shown.findIndex((item) => item.code === preview.activeCode)) : tabIndex;
  const tab = shown[selectedIndex] ?? DEFAULT_TAB;
  const discover = tab.locked || selectedIndex === 0;
  const bound = groups.find((item) => item.id === tab.group_id) ?? null;
  const hasContent = ads.length > 0 || banners.length > 0 || groups.some((group) => group.dramas.length > 0);
  const hero = banners.length > 0 ? banners : heroFromGroups(groups, locale);

  return (
    <div className="home-page">
      <AppDownload locale={locale} preview={isPreview} />
      <div className="channel-wrap">
        <div className="channel" role="tablist">
          {shown.map((item, index) => {
            const active = index === selectedIndex;
            return (
              <button
                key={item.code}
                role="tab"
                aria-selected={active}
                className={active ? "channel-tab on" : "channel-tab"}
                onClick={() => preview ? preview.onTab?.(item.code) : setTabIndex(index)}
              >
                <span>{item.title || (locale === "zh" ? item.title_zh : locale === "hi" ? item.title_hi : locale === "bn" ? item.title_bn : "") || item.title_en}</span>
                {active && <span className="channel-indicator" />}
              </button>
            );
          })}
        </div>
      </div>
      {!hasContent ? (
        <div className="center" style={{ height: "60vh" }}>{t(locale, "empty")}</div>
      ) : discover ? (
        <Discover ads={ads} preview={isPreview} banners={hero} groups={groups} locale={locale} onOpen={onOpen}
          onMore={preview ? (group) => preview.onFloor?.(group.id) : setGroup}
          bannerIndex={preview?.bannerIndex} onBanner={preview?.onBanner} onFloor={preview?.onFloor} />
      ) : bound ? (
        <PosterGrid dramas={bound.dramas} onOpen={onOpen} />
      ) : (
        <div className="center" style={{ height: "50vh" }}>{t(locale, "empty")}</div>
      )}
    </div>
  );
}

function HomeSkeleton() {
  return (
    <div className="home-skeleton" aria-hidden>
      <div className="sk-hero" />
      <div className="sk-floor" />
      <div className="grid3">
        {Array.from({ length: 6 }, (_, index) => <div key={index} className="sk-card" />)}
      </div>
    </div>
  );
}

function Discover({
  ads, preview, banners, groups, locale, onOpen, onMore, bannerIndex, onBanner, onFloor,
}: {
  ads: HomeAd[];
  preview: boolean;
  banners: Banner[];
  groups: HomeGroup[];
  locale: Locale;
  onOpen: (id: number) => void;
  onMore: (group: HomeGroup) => void;
  bannerIndex?: number;
  onBanner?: (index: number) => void;
  onFloor?: (id: number) => void;
}) {
  const visible = groups.filter((group) => group.dramas.length > 0);

  return (
    <>
      {banners.length > 0 && <BannerCarousel banners={banners} locale={locale} onOpen={onOpen} selectedIndex={bannerIndex} onIndex={onBanner} />}
      <HomeAds items={ads} preview={preview} locale={locale} />
      {visible.map((group) => (
        <Floor key={group.id} group={group} locale={locale} onOpen={onOpen} onMore={() => onMore(group)} onSelect={onFloor} />
      ))}
    </>
  );
}

function BannerCarousel({ banners, locale, onOpen, selectedIndex, onIndex }: {
  banners: Banner[]; locale: Locale; onOpen: (id: number) => void;
  selectedIndex?: number; onIndex?: (index: number) => void;
}) {
  const [page, setPage] = useState(0);
  const trackRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const track = trackRef.current;
    if (track && selectedIndex != null) track.scrollTo({ left: track.clientWidth * Math.min(selectedIndex, banners.length - 1) });
  }, [selectedIndex, banners.length]);
  return (
    <div className="banner">
      <div
        ref={trackRef}
        className="banner-track"
        onScroll={(event) => {
          const el = event.currentTarget;
          const index = Math.round(el.scrollLeft / el.clientWidth);
          setPage(index);
          onIndex?.(index);
        }}
      >
        {banners.map((banner, index) => (
          <div
            key={banner.id}
            className="banner-slide"
            role="button"
            tabIndex={0}
            onClick={() => banner.drama_id != null && onOpen(banner.drama_id)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                if (banner.drama_id != null) onOpen(banner.drama_id);
              }
            }}
          >
            <span className="banner-media">
              {banner.cover_url && (
                <img
                  src={thumb(banner.cover_url, IMG.banner, 80)}
                  alt=""
                  loading={index === 0 ? "eager" : "lazy"}
                  decoding="async"
                />
              )}
            </span>
            <div className="banner-copy">
              <div className="banner-badge-row">
                <span className="chip">
                  <IconSparkle size={10} />
                  <span>{t(locale, "exclusive")}</span>
                </span>
              </div>
              {banner.kicker && <p className="kicker">{banner.kicker}</p>}
              <div className="banner-title-row">
                <h2 className="headline">{banner.headline || banner.title || ""}</h2>
                <span className="banner-play-btn" aria-hidden="true">
                  <IconPlaySmall size={14} />
                  <span>{t(locale, "watch_now")}</span>
                </span>
              </div>
            </div>
          </div>
        ))}
      </div>
      {banners.length > 1 && (
        <div className="dots" aria-hidden="true">
          {banners.map((banner, index) => <i key={banner.id} className={index === page ? "on" : ""} />)}
        </div>
      )}
      {banners.length > 1 && (
        <div className="banner-thumbnails" aria-label={t(locale, "choose_featured")}>
          {banners.map((banner, index) => (
            <button
              key={banner.id}
              type="button"
              className={index === page ? "banner-thumbnail on" : "banner-thumbnail"}
              aria-label={banner.title || banner.headline || `Slide ${index + 1}`}
              aria-pressed={index === page}
              onClick={() => {
                const track = trackRef.current;
                if (track) track.scrollTo({ left: track.clientWidth * index, behavior: "smooth" });
              }}
            >
              <img src={thumb(banner.cover_url, IMG.card)} alt="" loading="lazy" decoding="async" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Floor({
  group, locale, onOpen, onMore, onSelect,
}: {
  group: HomeGroup;
  locale: Locale;
  onOpen: (id: number) => void;
  onMore: () => void;
  onSelect?: (id: number) => void;
}) {
  const style = group.style || "poster3";
  const limit = style === "rank" ? 3 : style === "grid2" ? 4 : 6;
  const isHot = group.name.toLowerCase().includes("hot") || group.name.includes("热");
  return (
    <section className="floor-section" data-floor-id={group.id} onClickCapture={() => onSelect?.(group.id)}>
      <div className="floor-head">
        <span className="floor-bar" />
        <h3 className="floor-title">
          <span>{floorName(group.name, locale)}</span>
          {isHot && (
            <span className="floor-fire-badge">
              <IconFire size={12} />
              <span>HOT</span>
            </span>
          )}
        </h3>
        {group.dramas.length > limit && (
          <button className="floor-more-btn" onClick={onMore} aria-label={t(locale, "more")}>
            <span>{t(locale, "more")}</span>
            <IconChevronRight size={12} />
          </button>
        )}
      </div>
      {style === "rank" ? (
        <RankList dramas={group.dramas.slice(0, limit)} onOpen={onOpen} locale={locale} />
      ) : style === "grid2" ? (
        <LandscapeGrid dramas={group.dramas.slice(0, limit)} badge={group.badge} locale={locale} onOpen={onOpen} />
      ) : (
        <PosterGrid dramas={group.dramas.slice(0, limit)} badge={group.badge} onOpen={onOpen} />
      )}
    </section>
  );
}

function PosterGrid({ dramas, onOpen, badge }: { dramas: DramaCard[]; onOpen: (id: number) => void; badge?: string }) {
  if (dramas.length === 0) return null;
  return (
    <div className="grid3">
      {dramas.map((drama, index) => (
        <button key={drama.id} className="card" onClick={() => onOpen(drama.id)} type="button">
          <div className="poster">
            <span className="poster-media">
              {drama.cover_url && (
                <img
                  className="cover"
                  src={thumb(drama.cover_url, IMG.card)}
                  alt=""
                  loading="lazy"
                  decoding="async"
                />
              )}
            </span>
            {badge === "rank" && (
              <span className={`poster-rank-badge rank-${index + 1}`}>
                {index === 0 && <IconCrown size={10} />}
                <span>{index + 1}</span>
              </span>
            )}
            <div className="poster-gradient" />
          </div>
          <p className="card-title">{drama.title}</p>
        </button>
      ))}
    </div>
  );
}

function LandscapeGrid({
  dramas, badge, locale, onOpen,
}: {
  dramas: DramaCard[];
  badge: string;
  locale: Locale;
  onOpen: (id: number) => void;
}) {
  return (
    <div className="grid2">
      {dramas.map((drama) => (
        <button key={drama.id} className="card" onClick={() => onOpen(drama.id)} type="button">
          <div className="land">
            <span className="land-media">
              {drama.cover_url && (
                <img
                  className="cover"
                  src={thumb(drama.cover_url, IMG.landscape)}
                  alt=""
                  loading="lazy"
                  decoding="async"
                />
              )}
            </span>
            {badge === "label" && (
              <span className="hot-pill">
                <IconFire size={10} />
                <span>{t(locale, "hot")}</span>
              </span>
            )}
            <div className="land-gradient" />
          </div>
          <p className="card-title">{drama.title}</p>
        </button>
      ))}
    </div>
  );
}

function RankList({
  dramas, onOpen, locale,
}: {
  dramas: DramaCard[];
  onOpen: (id: number) => void;
  locale: Locale;
}) {
  return (
    <div className="rank-list">
      {dramas.map((drama, index) => {
        const isTop1 = index === 0;
        const isTop2 = index === 1;
        const isTop3 = index === 2;
        const rankClass = isTop1 ? "rank-item rank-1" : isTop2 ? "rank-item rank-2" : isTop3 ? "rank-item rank-3" : "rank-item";

        return (
          <button
            key={drama.id}
            className={rankClass}
            onClick={() => onOpen(drama.id)}
            type="button"
          >
            <div className="rank-num-box">
              {isTop1 && <span className="rank-crown"><IconCrown size={14} /></span>}
              <span className="rank-num">{index + 1}</span>
            </div>

            <div className="rank-thumb-box">
              {drama.cover_url && (
                <img
                  className="cover"
                  src={thumb(drama.cover_url, IMG.rank)}
                  alt=""
                  loading="lazy"
                  decoding="async"
                />
              )}
            </div>

            <div className="rank-info-col">
              <strong className="rank-title">{drama.title}</strong>
              <div className="rank-meta-row">
                <span className="rank-tag">
                  {isTop1 ? "TOP 1" : isTop2 ? "TOP 2" : isTop3 ? "TOP 3" : `NO.${index + 1}`}
                </span>
                <span className="rank-trend">
                  <IconFire size={11} />
                  <span>{formatCount(drama.play_count ?? 0, locale)}</span>
                </span>
              </div>
            </div>

            <span className="rank-play-btn" aria-hidden="true">
              <IconPlaySmall size={14} />
            </span>
          </button>
        );
      })}
    </div>
  );
}
