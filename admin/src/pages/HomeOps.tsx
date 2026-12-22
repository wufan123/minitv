import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  Button,
  Card,
  Empty,
  Input,
  Modal,
  Popconfirm,
  Select,
  Space,
  Switch,
  Tag,
  Tooltip,
  Typography,
  message,
} from "antd";
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  DeleteOutlined,
  PlusOutlined,
  SearchOutlined,
} from "@ant-design/icons";
import { api, errorText } from "../api";
import { DragRow, GRAY, Handle, LINE, RED, RED_SOFT, reorder, type DragVisual } from "./dragSort";

import { HomeAdsEditor, type AdConfig } from "./HomeAdsEditor";

type FloorStyle = "poster3" | "rank" | "grid2";
type FloorBadge = "rank" | "label";

type TabRow = {
  id: number;
  code: string;
  title_en: string;
  title_zh: string;
  title_hi?: string;
  title_bn?: string;
  position: number;
  enabled: boolean;
  locked: boolean;
  group_id: number | null;
};

type GroupRow = {
  id: number;
  name: string;
  name_zh?: string;
  name_hi?: string;
  name_bn?: string;
  position: number;
  status: string;
  style: FloorStyle;
  badge: FloorBadge;
  drama_count: number;
};

type DramaHit = { id: number; title: string; status: string; cover_url: string };

type BannerRow = {
  id: number;
  drama_id: number | null;
  title: string | null;
  cover_url: string | null;
  kicker: string;
  kicker_zh?: string;
  kicker_hi?: string;
  kicker_bn?: string;
  headline: string;
  headline_zh?: string;
  headline_hi?: string;
  headline_bn?: string;
  status: string;
  position: number;
};

type FloorDrama = { id: number; title: string; cover_url: string; position: number; position_in_group?: number; status?: string; play_count?: number };

const STYLES: { value: FloorStyle; label: string; hint: string }[] = [
  { value: "poster3", label: "三列海报卡", hint: "竖版海报加角标，最强曝光位" },
  { value: "rank", label: "横滑榜单卡", hint: "编号横排，适合榜单类分组" },
  { value: "grid2", label: "双列网格卡", hint: "宽幅封面，适合专题合辑" },
];

const BADGES: { value: FloorBadge; label: string }[] = [
  { value: "rank", label: "自动排名" },
  { value: "label", label: "营销标签" },
];

const BANNER_LIMIT = 3;

const GOLD = "#e8b04b";

const TAB_COLS = "20px minmax(0, 1fr) 148px 46px 24px";
const FLOOR_COLS = "20px minmax(0, 1fr) 118px 100px 46px 40px";

const ICON_BTN: React.CSSProperties = {
  width: 18,
  height: 18,
  padding: 0,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
};

function MoveButtons({
  canUp,
  canDown,
  onUp,
  onDown,
}: {
  canUp: boolean;
  canDown: boolean;
  onUp: () => void;
  onDown: () => void;
}) {
  return (
    <Space size={0}>
      <Tooltip title="上移">
        <Button
          size="small"
          type="text"
          disabled={!canUp}
          icon={<ArrowUpOutlined style={{ fontSize: 10 }} />}
          onClick={(event) => {
            event.stopPropagation();
            onUp();
          }}
          style={{ ...ICON_BTN, color: canUp ? "#595550" : "#d9d9d9" }}
        />
      </Tooltip>
      <Tooltip title="下移">
        <Button
          size="small"
          type="text"
          disabled={!canDown}
          icon={<ArrowDownOutlined style={{ fontSize: 10 }} />}
          onClick={(event) => {
            event.stopPropagation();
            onDown();
          }}
          style={{ ...ICON_BTN, color: canDown ? "#595550" : "#d9d9d9" }}
        />
      </Tooltip>
    </Space>
  );
}

type DragKey = { kind: "tab" | "banner" | "floor"; id: number };

export function HomeOpsPage() {
  const [ads, setAds] = useState<AdConfig | null>(null);
  const [tabs, setTabs] = useState<TabRow[]>([]);
  const [groups, setGroups] = useState<GroupRow[]>([]);
  const [banners, setBanners] = useState<BannerRow[]>([]);
  const [floors, setFloors] = useState<Record<number, FloorDrama[]>>({});
  const [dramas, setDramas] = useState<DramaHit[]>([]);
  const [activeTab, setActiveTab] = useState<number | null>(null);
  const [activeFloor, setActiveFloor] = useState<number | null>(null);
  const [bannerIndex, setBannerIndex] = useState(0);
  const [drag, setDrag] = useState<DragKey | null>(null);
  const [over, setOver] = useState<DragKey | null>(null);
  const [picking, setPicking] = useState(false);
  const [bannerSearch, setBannerSearch] = useState("");
  const [addingTab, setAddingTab] = useState(false);
  const [addingFloor, setAddingFloor] = useState(false);
  const [editingTab, setEditingTab] = useState<TabRow | null>(null);
  const [editingFloor, setEditingFloor] = useState<GroupRow | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [tabRes, groupRes, bannerRes, dramaRes, homeRes] = await Promise.all([
        api<{ items: TabRow[] }>("/admin/v1/tabs"),
        api<{ items: GroupRow[] }>("/admin/v1/groups"),
        api<{ items: BannerRow[] }>("/admin/v1/banners"),
        api<{ items: DramaHit[] }>("/admin/v1/dramas?status=published&page_size=100"),
        api<{ groups: { dramas: { id: number; play_count?: number }[] }[] }>("/v1/home/groups"),
      ]);
      setTabs(tabRes.items);
      setGroups(groupRes.items.slice().sort((a, b) => a.position - b.position || a.id - b.id));
      setBanners(bannerRes.items);
      setDramas(dramaRes.items);
      setActiveTab((current) => current ?? tabRes.items[0]?.id ?? null);
      setActiveFloor((current) =>
        current != null && groupRes.items.some((group) => group.id === current && group.status === "active")
          ? current
          : (groupRes.items.find((group) => group.status === "active")?.id ?? null)
      );
      const plays = new Map(homeRes.groups.flatMap((group) => group.dramas.map((drama) => [drama.id, drama.play_count ?? 0] as const)));
      const members = await Promise.all(
        groupRes.items.map(async (group) => {
          const res = await api<{ items: FloorDrama[] }>(`/admin/v1/groups/${group.id}/dramas`);
          return [group.id, res.items.filter((drama) => drama.status === "published").map((drama, index) => ({
            ...drama, position: drama.position_in_group ?? drama.position ?? index, play_count: plays.get(drama.id) ?? 0,
          }))] as const;
        })
      );
      setFloors(Object.fromEntries(members.map(([id, items]) => [id, items])));
    } catch (error) {
      message.error(errorText(error));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const discover = tabs.find((tab) => tab.locked) ?? tabs[0];
  const previewTab = tabs.find((tab) => tab.id === activeTab) ?? discover;
  const discoverFloors = useMemo(() => groups.filter((group) => group.status === "active"), [groups]);

  const saveTabOrder = async (next: TabRow[]) => {
    setTabs(next);
    try {
      await Promise.all(
        next.map((tab, index) =>
          tab.locked
            ? Promise.resolve()
            : api(`/admin/v1/tabs/${tab.id}`, { method: "PATCH", body: JSON.stringify({ position: index }) })
        )
      );
    } catch (error) {
      message.error(errorText(error));
      load();
    }
  };

  const saveFloorOrder = async (next: GroupRow[]) => {
    setGroups(next);
    try {
      await Promise.all(
        next.map((group, index) =>
          api(`/admin/v1/groups/${group.id}`, { method: "PATCH", body: JSON.stringify({ position: index }) })
        )
      );
    } catch (error) {
      message.error(errorText(error));
      load();
    }
  };

  const saveBannerOrder = async (next: BannerRow[]) => {
    setBanners(next);
    try {
      await Promise.all(
        next.map((banner, index) =>
          api(`/admin/v1/banners/${banner.id}`, { method: "PATCH", body: JSON.stringify({ position: index }) })
        )
      );
    } catch (error) {
      message.error(errorText(error));
      load();
    }
  };

  const patchTab = async (tab: TabRow, body: Record<string, unknown>) => {
    const previous = tabs;
    setTabs(tabs.map((item) => (item.id === tab.id ? { ...item, ...body } : item)));
    try {
      const saved = await api<TabRow>(`/admin/v1/tabs/${tab.id}`, { method: "PATCH", body: JSON.stringify(body) });
      setTabs((current) => current.map((item) => (item.id === tab.id ? saved : item)));
    } catch (error) {
      setTabs(previous);
      message.error(errorText(error));
    }
  };

  const patchGroup = async (group: GroupRow, body: Partial<GroupRow>) => {
    const previous = groups;
    setGroups(groups.map((item) => (item.id === group.id ? { ...item, ...body } : item)));
    try {
      const saved = await api<GroupRow>(`/admin/v1/groups/${group.id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    });
      setGroups((current) => current.map((item) => (item.id === group.id ? { ...item, ...saved } : item)));
    } catch (error) {
      setGroups(previous);
      message.error(errorText(error));
    }
  };

  const usedDramaIds = new Set(banners.map((banner) => banner.drama_id));

  const addBanner = async (drama: DramaHit) => {
    if (usedDramaIds.has(drama.id) || banners.length >= BANNER_LIMIT) return;
    try {
      const created = await api<BannerRow>("/admin/v1/banners", {
        method: "POST",
        body: JSON.stringify({ drama_id: drama.id, position: banners.length, headline: drama.title }),
      });
      setBanners((current) => [...current, created]);
      setPicking(false);
      setBannerSearch("");
      message.success(`《${drama.title}》已加入轮播`);
    } catch (error) {
      message.error(errorText(error));
    }
  };
  const idleGroups = groups.filter((group) => group.status !== "active");

  const endDrag = () => {
    setDrag(null);
    setOver(null);
  };

  const moveTab = (fromId: number, toId: number) => {
    const from = tabs.findIndex((item) => item.id === fromId);
    const to = tabs.findIndex((item) => item.id === toId);
    if (from < 0 || to < 0 || from === to) return;
    if (tabs[from].locked || tabs[to].locked) return;
    saveTabOrder(reorder(tabs, from, to));
  };

  const moveBanner = (fromId: number, toId: number) => {
    const from = banners.findIndex((item) => item.id === fromId);
    const to = banners.findIndex((item) => item.id === toId);
    if (from < 0 || to < 0 || from === to) return;
    saveBannerOrder(reorder(banners, from, to));
  };

  const moveFloor = (fromId: number, toId: number) => {
    const from = discoverFloors.findIndex((item) => item.id === fromId);
    const to = discoverFloors.findIndex((item) => item.id === toId);
    if (from < 0 || to < 0 || from === to) return;
    const rest = groups.filter((item) => item.status !== "active");
    saveFloorOrder([...reorder(discoverFloors, from, to), ...rest]);
  };


  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(460px, 1fr) 300px", gap: 20, alignItems: "start" }}>
      <Space direction="vertical" size={14} style={{ width: "100%" }}>
        <div>
          <Typography.Title level={4} style={{ marginBottom: 2 }}>
            首页运营
          </Typography.Title>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            发现页固定在第一位，其余频道各自绑定一个分组；发现页下方按楼层挑选分组与展示样式，滚动广告需保存后生效。
          </Typography.Text>
        </div>

        <Card
          title="频道 Tab"
          size="small"
          styles={{ body: { paddingTop: 10 } }}
          extra={
            <Button size="small" icon={<PlusOutlined />} onClick={() => setAddingTab(true)}>
              添加频道
            </Button>
          }
        >
          <Space direction="vertical" size={6} style={{ width: "100%" }}>
            {tabs.map((tab) => {
              const visual: DragVisual = {
                active: activeTab === tab.id,
                dragging: drag?.kind === "tab" && drag.id === tab.id,
                dropping: over?.kind === "tab" && over.id === tab.id,
              };
              return (
                <DragRow
                  key={tab.id}
                  columns={TAB_COLS}
                  draggable={!tab.locked}
                  visual={visual}
                  onDragStart={() => setDrag({ kind: "tab", id: tab.id })}
                  onDragEnd={endDrag}
                  onDragOver={() => {
                    if (drag?.kind !== "tab" || tab.locked) return;
                    setOver({ kind: "tab", id: tab.id });
                  }}
                  onDrop={() => {
                    if (drag?.kind !== "tab") return;
                    moveTab(drag.id, tab.id);
                    endDrag();
                  }}
                  onClick={() => setActiveTab(tab.id)}
                >
                  {(onArm) => (
                    <>
                      <Handle locked={tab.locked} onArm={onArm} />
                      <div style={{ minWidth: 0, display: "flex", alignItems: "center", gap: 6 }}>
                        <Typography.Text style={{ fontSize: 13 }}>{tab.title_zh || tab.title_en}</Typography.Text>
                        <Typography.Text type="secondary" style={{ fontSize: 11 }}>
                          {tab.code}
                        </Typography.Text>
                        <Button
                          size="small"
                          type="link"
                          style={{ padding: 0, height: "auto", fontSize: 11 }}
                          onClick={(event) => {
                            event.stopPropagation();
                            setEditingTab(tab);
                          }}
                        >
                          多语言
                        </Button>
                      </div>
                      {tab.locked ? (
                        <Tag color="red" style={{ margin: 0, justifySelf: "start" }}>
                          固定发现页
                        </Tag>
                      ) : (
                        <Select
                          size="small"
                          style={{ width: "100%" }}
                          value={tab.group_id ?? undefined}
                          placeholder="绑定分组"
                          options={groups.map((group) => ({ value: group.id, label: group.name }))}
                          onChange={(groupId) => patchTab(tab, { group_id: groupId })}
                          onClick={(event) => event.stopPropagation()}
                        />
                      )}
                      <Switch
                        size="small"
                        checked={tab.enabled}
                        disabled={tab.locked}
                        onChange={(enabled) => patchTab(tab, { enabled })}
                        onClick={(_, event) => event.stopPropagation()}
                      />
                      {tab.locked ? (
                        <span />
                      ) : (
                        <Popconfirm
                          title="删除这个频道？"
                          okText="删除"
                          cancelText="取消"
                          okButtonProps={{ danger: true }}
                          onConfirm={async (event) => {
                            event?.stopPropagation();
                            try {
                              await api(`/admin/v1/tabs/${tab.id}`, { method: "DELETE" });
                              if (activeTab === tab.id) setActiveTab(null);
                              setTabs((current) => current.filter((item) => item.id !== tab.id));
                            } catch (error) {
                              message.error(errorText(error));
                            }
                          }}
                          onCancel={(event) => event?.stopPropagation()}
                        >
                          <Tooltip title="删除频道">
                            <Button
                              size="small"
                              type="text"
                              danger
                              icon={<DeleteOutlined style={{ fontSize: 12 }} />}
                              style={ICON_BTN}
                              onClick={(event) => event.stopPropagation()}
                            />
                          </Tooltip>
                        </Popconfirm>
                      )}
                    </>
                  )}
                </DragRow>
              );
            })}
            {tabs.length === 0 ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有频道" /> : null}
          </Space>
        </Card>

        <Card
          title="Banner 轮播"
          size="small"
          styles={{ body: { paddingTop: 10 } }}
          extra={
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {banners.length}/{BANNER_LIMIT} 部
            </Typography.Text>
          }
        >
          <div style={{ display: "flex", gap: 10, overflowX: "auto", paddingBottom: 4 }}>
            {banners.map((banner, index) => (
              <BannerCard
                key={banner.id}
                banner={banner}
                index={index}
                dragging={drag?.kind === "banner" && drag.id === banner.id}
                dropping={over?.kind === "banner" && over.id === banner.id}
                canUp={index > 0}
                canDown={index < banners.length - 1}
                onDragStart={() => setDrag({ kind: "banner", id: banner.id })}
                onDragEnd={endDrag}
                onDragOver={() => {
                  if (drag?.kind !== "banner") return;
                  setOver({ kind: "banner", id: banner.id });
                }}
                onDrop={() => {
                  if (drag?.kind !== "banner") return;
                  moveBanner(drag.id, banner.id);
                  endDrag();
                }}
                onMove={(direction) => {
                  const target = banners[index + direction];
                  if (target) moveBanner(banner.id, target.id);
                }}
                onChange={(field, value) =>
                  setBanners((current) =>
                    current.map((item) => (item.id === banner.id ? { ...item, [field]: value } : item))
                  )
                }
                onCommit={(field, value) =>
                  api(`/admin/v1/banners/${banner.id}`, {
                    method: "PATCH",
                    body: JSON.stringify({ [field]: value }),
                  }).catch((error) => message.error(errorText(error)))
                }
                onRemove={async () => {
                  try {
                    await api(`/admin/v1/banners/${banner.id}`, { method: "DELETE" });
                    setBanners((current) => current.filter((item) => item.id !== banner.id));
                    setBannerIndex(0);
                  } catch (error) {
                    message.error(errorText(error));
                  }
                }}
              />
            ))}
            {banners.length < BANNER_LIMIT ? (
              <button
                type="button"
                onClick={() => setPicking(true)}
                style={{
                  width: 176,
                  alignSelf: "stretch",
                  minHeight: 200,
                  border: "1px dashed #d9d9d9",
                  borderRadius: 10,
                  background: "transparent",
                  color: GRAY,
                  cursor: "pointer",
                  fontSize: 12,
                }}
              >
                + 添加剧
              </button>
            ) : null}
          </div>
        </Card>

        <HomeAdsEditor draft={ads} onChange={setAds} />

        <Card
          title="发现页楼层"
          size="small"
          styles={{ body: { paddingTop: 10 } }}
          extra={
            <Space size={12}>
              <Link to="/groups">管理分组内容</Link>
              <Button
                size="small"
                icon={<PlusOutlined />}
                disabled={idleGroups.length === 0}
                onClick={() => setAddingFloor(true)}
              >
                添加楼层
              </Button>
            </Space>
          }
        >
          <Space direction="vertical" size={6} style={{ width: "100%" }}>
            {discoverFloors.map((group, index) => {
            const visual: DragVisual = {
              active: activeFloor === group.id,
              dragging: drag?.kind === "floor" && drag.id === group.id,
              dropping: over?.kind === "floor" && over.id === group.id,
            };
            return (
              <DragRow
                key={group.id}
                columns={FLOOR_COLS}
                draggable
                visual={visual}
                onDragStart={() => setDrag({ kind: "floor", id: group.id })}
                onDragEnd={endDrag}
                onDragOver={() => {
                  if (drag?.kind !== "floor") return;
                  setOver({ kind: "floor", id: group.id });
                }}
                onDrop={() => {
                  if (drag?.kind !== "floor") return;
                  moveFloor(drag.id, group.id);
                  endDrag();
                }}
                onClick={() => setActiveFloor(group.id)}
              >
                {(onArm) => (
                  <>
                    <Handle onArm={onArm} title="按住拖动排序，也可用右侧箭头微调" />
                    <div style={{ minWidth: 0, display: "flex", alignItems: "center", gap: 6 }}>
                      <Typography.Text style={{ fontSize: 13 }}>{group.name}</Typography.Text>
                      <Typography.Text type="secondary" style={{ fontSize: 11 }}>
                        {group.drama_count} 部
                      </Typography.Text>
                      <Button
                        size="small"
                        type="link"
                        style={{ padding: 0, height: "auto", fontSize: 11 }}
                        onClick={(event) => {
                          event.stopPropagation();
                          setEditingFloor(group);
                        }}
                      >
                        多语言
                      </Button>
                    </div>
                    <Select
                      size="small"
                      style={{ width: "100%" }}
                      value={group.style}
                      options={STYLES.map((item) => ({ value: item.value, label: item.label }))}
                      onChange={(style) => patchGroup(group, { style })}
                      onClick={(event) => event.stopPropagation()}
                    />
                    <Select
                      size="small"
                      style={{ width: "100%" }}
                      value={group.badge}
                      options={BADGES}
                      onChange={(badge) => patchGroup(group, { badge })}
                      onClick={(event) => event.stopPropagation()}
                    />
                    <Switch
                      size="small"
                      checked={group.status === "active"}
                      onChange={(active) => patchGroup(group, { status: active ? "active" : "inactive" })}
                      onClick={(_, event) => event.stopPropagation()}
                    />
                    <MoveButtons
                      canUp={index > 0}
                      canDown={index < discoverFloors.length - 1}
                      onUp={() => {
                        const target = discoverFloors[index - 1];
                        if (target) moveFloor(group.id, target.id);
                      }}
                      onDown={() => {
                        const target = discoverFloors[index + 1];
                        if (target) moveFloor(group.id, target.id);
                      }}
                    />
                  </>
                )}
              </DragRow>
            );
          })}
            {discoverFloors.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有启用的分组" />
            ) : null}
          </Space>
        </Card>
      </Space>

      <PhonePreview
        ads={ads}
        tabs={tabs}
        activeCode={previewTab?.code}
        onTab={(code) => {
          const next = tabs.find((tab) => tab.code === code);
          if (next) setActiveTab(next.id);
        }}
        banners={banners}
        bannerIndex={bannerIndex}
        onBanner={setBannerIndex}
        floors={discoverFloors.map((group) => ({ ...group, dramas: floors[group.id] ?? [] }))}
        activeFloor={activeFloor}
        onFloor={setActiveFloor}
        loading={loading}
      />

      <Modal
        title={
          <Space size={8}>
            <span>添加剧到 Banner</span>
            <Typography.Text type="secondary" style={{ fontSize: 12, fontWeight: 400 }}>
              已选 {banners.length}/{BANNER_LIMIT}，最多 3 部轮播
            </Typography.Text>
          </Space>
        }
        open={picking}
        onCancel={() => {
          setPicking(false);
          setBannerSearch("");
        }}
        footer={null}
        width={620}
      >
        <style>{".bp-card:hover{border-color:#e24b4a;box-shadow:0 2px 10px rgba(226,75,74,.16)}.bp-card:active{transform:scale(.97)}"}</style>
        <Input
          allowClear
          prefix={<SearchOutlined style={{ color: GRAY }} />}
          placeholder="搜索剧名"
          value={bannerSearch}
          onChange={(event) => setBannerSearch(event.target.value)}
          style={{ marginBottom: 12 }}
        />
        {(() => {
          const keyword = bannerSearch.trim().toLowerCase();
          const pool = dramas
            .map((drama) => ({ ...drama, inBanner: usedDramaIds.has(drama.id) }))
            .filter((drama) => !keyword || drama.title.toLowerCase().includes(keyword))
            .sort((a, b) => Number(a.inBanner) - Number(b.inBanner));
          if (dramas.length === 0) {
            return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有已上架的剧" />;
          }
          if (pool.length === 0) {
            return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={`没有匹配「${bannerSearch}」的剧`} />;
          }
          return (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
                gap: 10,
                maxHeight: 400,
                overflowY: "auto",
                paddingRight: 2,
              }}
            >
              {pool.map((drama) => (
                <button
                  key={drama.id}
                  type="button"
                  disabled={drama.inBanner}
                  onClick={() => addBanner(drama)}
                  className="bp-card"
                  style={{
                    border: `1px solid ${LINE}`,
                    borderRadius: 10,
                    padding: 6,
                    background: "#fff",
                    cursor: drama.inBanner ? "default" : "pointer",
                    textAlign: "left",
                    opacity: drama.inBanner ? 0.55 : 1,
                    transition: "border-color .15s ease, box-shadow .15s ease, transform .1s ease",
                  }}
                >
                  <div style={{ position: "relative" }}>
                    <Thumb url={drama.cover_url} width="100%" ratio="2 / 3" radius={6} />
                    {drama.inBanner ? (
                      <span
                        style={{
                          position: "absolute",
                          inset: 0,
                          borderRadius: 6,
                          background: "rgba(16,15,14,0.45)",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <span
                          style={{
                            color: "#fff",
                            fontSize: 11,
                            background: "rgba(0,0,0,0.65)",
                            padding: "2px 8px",
                            borderRadius: 10,
                          }}
                        >
                          已在轮播
                        </span>
                      </span>
                    ) : null}
                  </div>
                  <div
                    title={drama.title}
                    style={{
                      fontSize: 12,
                      lineHeight: 1.35,
                      marginTop: 6,
                      height: 32,
                      color: "#333",
                      display: "-webkit-box",
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: "vertical",
                      overflow: "hidden",
                    }}
                  >
                    {drama.title}
                  </div>
                </button>
              ))}
            </div>
          );
        })()}
      </Modal>

      <AddTabModal
        open={addingTab}
        groups={groups}
        onCancel={() => setAddingTab(false)}
        onCreate={async (body) => {
          try {
            const created = await api<TabRow>("/admin/v1/tabs", {
            method: "POST",
            body: JSON.stringify({ ...body, position: tabs.length }),
          });
            setTabs([...tabs, created]);
            setAddingTab(false);
          } catch (error) {
            message.error(errorText(error));
          }
        }}
      />

      <AddFloorModal
        open={addingFloor}
        groups={idleGroups}
        onCancel={() => setAddingFloor(false)}
        onPick={async (groupId) => {
          const group = groups.find((item) => item.id === groupId);
          if (!group) return;
          await patchGroup(group, { status: "active", position: discoverFloors.length });
          setAddingFloor(false);
        }}
      />
      <EditTabLocaleModal
        tab={editingTab}
        onCancel={() => setEditingTab(null)}
        onSave={async (body) => {
          if (!editingTab) return;
          await patchTab(editingTab, body);
          setEditingTab(null);
        }}
      />
      <EditFloorLocaleModal
        group={editingFloor}
        onCancel={() => setEditingFloor(null)}
        onSave={async (body) => {
          if (!editingFloor) return;
          await patchGroup(editingFloor, body);
          setEditingFloor(null);
        }}
      />
    </div>
  );
}

function BannerCard({
  banner,
  index,
  dragging,
  dropping,
  canUp,
  canDown,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDrop,
  onMove,
  onChange,
  onCommit,
  onRemove,
}: {
  banner: BannerRow;
  index: number;
  dragging: boolean;
  dropping: boolean;
  canUp: boolean;
  canDown: boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
  onDragOver: () => void;
  onDrop: () => void;
  onMove: (direction: -1 | 1) => void;
  onChange: (
    field: "kicker" | "headline" | "kicker_zh" | "kicker_hi" | "kicker_bn" | "headline_zh" | "headline_hi" | "headline_bn",
    value: string,
  ) => void;
  onCommit: (
    field: "kicker" | "headline" | "kicker_zh" | "kicker_hi" | "kicker_bn" | "headline_zh" | "headline_hi" | "headline_bn",
    value: string,
  ) => void;
  onRemove: () => Promise<void>;
}) {
  const [armed, setArmed] = useState(false);
  const [showI18n, setShowI18n] = useState(false);
  return (
    <div
      draggable={armed}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = "move";
        onDragStart();
      }}
      onDragEnd={() => {
        setArmed(false);
        onDragEnd();
      }}
      onMouseUp={() => setArmed(false)}
      onDragOver={(event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        onDragOver();
      }}
      onDrop={(event) => {
        event.preventDefault();
        setArmed(false);
        onDrop();
      }}
      style={{
        width: 176,
        flex: "0 0 auto",
        border: `1px solid ${dropping ? RED : dragging ? "#f0b3b1" : LINE}`,
        borderRadius: 10,
        overflow: "hidden",
        background: "#fff",
        opacity: dragging ? 0.4 : 1,
        boxShadow: dragging ? "0 6px 16px rgba(0,0,0,0.12)" : "none",
        transition: "border-color .15s ease, box-shadow .15s ease",
      }}
    >
      <div style={{ position: "relative" }}>
        <BannerArt banner={banner} height={96} />
        <span style={{ position: "absolute", left: 6, top: 6 }}>
          <Handle onArm={() => setArmed(true)} title="按住拖动调整轮播顺序" />
        </span>
        <span
          style={{
            position: "absolute",
            right: 6,
            top: 6,
            fontSize: 10,
            lineHeight: "16px",
            minWidth: 16,
            textAlign: "center",
            color: "#fff",
            background: "rgba(0,0,0,0.45)",
            borderRadius: 8,
          }}
        >
          {index + 1}
        </span>
      </div>
      <div style={{ padding: 8 }}>
        <Field label="钩子文案">
          <Input
            size="small"
            value={banner.kicker}
            placeholder="如 独家首发"
            maxLength={80}
            onChange={(event) => onChange("kicker", event.target.value)}
            onBlur={() => onCommit("kicker", banner.kicker)}
          />
        </Field>
        <Field label="大标题">
          <Input
            size="small"
            value={banner.headline}
            placeholder={banner.title ?? "剧名"}
            maxLength={80}
            onChange={(event) => onChange("headline", event.target.value)}
            onBlur={() => onCommit("headline", banner.headline)}
          />
        </Field>
        <Button
          size="small"
          type="link"
          style={{ padding: 0, height: "auto", fontSize: 11, marginBottom: showI18n ? 6 : 0 }}
          onClick={() => setShowI18n((v) => !v)}
        >
          {showI18n ? "收起多语言" : "多语言译文"}
        </Button>
        {showI18n && (
          <div style={{ display: "grid", gap: 4, marginBottom: 4 }}>
            {(["zh", "hi", "bn"] as const).map((loc) => {
              const label = loc === "zh" ? "中" : loc === "hi" ? "हि" : "বা";
              const kf = `kicker_${loc}` as const;
              const hf = `headline_${loc}` as const;
              return (
                <div key={loc} style={{ display: "grid", gap: 3 }}>
                  <Input
                    size="small"
                    addonBefore={`${label} 钩子`}
                    value={banner[kf] ?? ""}
                    placeholder="留空显示英文"
                    maxLength={80}
                    onChange={(event) => onChange(kf, event.target.value)}
                    onBlur={() => onCommit(kf, banner[kf] ?? "")}
                  />
                  <Input
                    size="small"
                    addonBefore={`${label} 标题`}
                    value={banner[hf] ?? ""}
                    placeholder="留空显示英文"
                    maxLength={80}
                    onChange={(event) => onChange(hf, event.target.value)}
                    onBlur={() => onCommit(hf, banner[hf] ?? "")}
                  />
                </div>
              );
            })}
          </div>
        )}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 4, gap: 6 }}>
          <Typography.Text
            type="secondary"
            style={{ fontSize: 11, minWidth: 0, flex: 1 }}
            ellipsis={{ tooltip: banner.title }}
          >
            {banner.title ?? "未选择剧"}
          </Typography.Text>
          <Space size={0} style={{ flex: "0 0 auto" }}>
            <Tooltip title="前移">
              <Button
                size="small"
                type="text"
                disabled={!canUp}
                icon={<ArrowUpOutlined style={{ fontSize: 10 }} />}
                onClick={() => onMove(-1)}
                style={{ ...ICON_BTN, color: canUp ? "#595550" : "#d9d9d9" }}
              />
            </Tooltip>
            <Tooltip title="后移">
              <Button
                size="small"
                type="text"
                disabled={!canDown}
                icon={<ArrowDownOutlined style={{ fontSize: 10 }} />}
                onClick={() => onMove(1)}
                style={{ ...ICON_BTN, color: canDown ? "#595550" : "#d9d9d9" }}
              />
            </Tooltip>
            <Popconfirm title="从轮播移除？" okText="移除" cancelText="取消" okButtonProps={{ danger: true }} onConfirm={onRemove}>
              <Tooltip title="移除">
                <Button
                  size="small"
                  type="text"
                  danger
                  icon={<DeleteOutlined style={{ fontSize: 12 }} />}
                  style={ICON_BTN}
                />
              </Tooltip>
            </Popconfirm>
          </Space>
        </div>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ marginBottom: 6 }}>
      <div style={{ fontSize: 11, color: GRAY, marginBottom: 3 }}>{label}</div>
      {children}
    </div>
  );
}

/** Banner 视觉：模糊底图 + 清晰竖版海报 + 文案，避免竖海报被横向拉扯变形。 */
function BannerArt({ banner, height }: { banner: BannerRow; height: number }) {
  const [broken, setBroken] = useState(false);
  const cover = broken ? undefined : (banner.cover_url ?? undefined);
  return (
    <div
      style={{
        position: "relative",
        height,
        borderRadius: 8,
        overflow: "hidden",
        background: "#2a1412",
        isolation: "isolate",
      }}
    >
      {cover ? (
        <>
          <div
            style={{
              position: "absolute",
              inset: -24,
              background: `url("${cover}") center / cover no-repeat`,
              filter: "blur(16px) saturate(1.15)",
              opacity: 0.85,
            }}
          />
          <div
            style={{
              position: "absolute",
              inset: 0,
              background:
                "linear-gradient(96deg, rgba(16,15,14,0.94) 0%, rgba(16,15,14,0.72) 54%, rgba(16,15,14,0.30) 100%)",
            }}
          />
        </>
      ) : null}
      <div
        style={{
          position: "relative",
          height: "100%",
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "0 10px",
          textAlign: "left",
        }}
      >
        <Thumb
          url={cover}
          width={Math.round(height * 0.45)}
          height={Math.round(height * 0.75)}
          radius={6}
          onBroken={() => setBroken(true)}
          shadow
        />
        <div style={{ minWidth: 0, flex: 1 }}>
          {banner.kicker ? (
            <div style={{ fontSize: 9, letterSpacing: 0.6, color: GOLD, marginBottom: 3 }}>{banner.kicker}</div>
          ) : null}
          <div
            style={{
              fontSize: Math.max(12, Math.round(height * 0.14)),
              fontWeight: 600,
              lineHeight: 1.25,
              color: "#fff",
              display: "-webkit-box",
              WebkitLineClamp: 2,
              WebkitBoxOrient: "vertical",
              overflow: "hidden",
            }}
          >
            {banner.headline || banner.title || "大标题"}
          </div>
        </div>
      </div>
    </div>
  );
}

function PhonePreview({ ads, tabs, activeCode, onTab, banners, bannerIndex, onBanner, floors, onFloor, loading }: {
  ads: AdConfig | null;
  tabs: TabRow[];
  activeCode?: string;
  onTab: (code: string) => void;
  banners: BannerRow[];
  bannerIndex: number;
  onBanner: (index: number) => void;
  floors: (GroupRow & { dramas: FloorDrama[] })[];
  activeFloor: number | null;
  onFloor: (id: number) => void;
  loading: boolean;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [locale, setLocale] = useState<"en" | "zh" | "hi" | "bn">("en");
  const h5Url = useMemo(() => {
    const parse = (value?: string) => {
      if (!value) return null;
      try { return new URL(value, window.location.origin); } catch { return null; }
    };
    const configured = parse(import.meta.env.VITE_H5_PREVIEW_URL);
    if (configured) return configured;
    if (import.meta.env.DEV) {
      const url = new URL(window.location.origin);
      url.port = "5175";
      return url;
    }
    if (window.location.hostname.startsWith("admin.")) {
      const mapped = parse(window.location.origin.replace("://admin.", "://h5."));
      if (mapped) return mapped;
    }
    const apiBase = parse(import.meta.env.VITE_API_BASE);
    if (apiBase && apiBase.origin !== window.location.origin) return new URL("/", apiBase.origin);
    return new URL("/", window.location.origin);
  }, []);
  const frameUrl = new URL(h5Url.href);
  frameUrl.searchParams.set("ops-preview", "1");
  const shown = tabs.filter((tab) => tab.enabled).slice().sort((a, b) => a.position - b.position || a.id - b.id);
  const tab = shown.find((tab) => tab.code === activeCode) ?? shown[0];
  const isDiscover = !tab || tab.locked || tab.id === shown[0]?.id;
  const pick = (row: Record<string, any>, base: string, zhFallback = "") => {
    if (locale === "en") return String(row[base] ?? "");
    const hit = String(row[`${base}_${locale}`] ?? "").trim();
    if (hit) return hit;
    if (locale === "zh" && zhFallback) return zhFallback;
    return String(row[base] ?? "");
  };
  const draft = useMemo(() => ({
    ads: ads?.enabled
      ? ads.items
          .filter((item) => item.enabled && (item.title.trim() || item.icon_url.trim()))
          .map((item) => ({ ...item, title: pick(item as Record<string, any>, "title") }))
      : [],
    locale,
    loading,
    tabs: shown.map((t) => ({
      ...t,
      title: pick(t as Record<string, any>, "title", t.title_zh) || t.title_en,
    })),
    activeCode: tab?.code,
    bannerIndex,
    banners: banners.filter((banner) => banner.status === "online").slice().sort((a, b) => a.position - b.position || a.id - b.id)
      .map((banner) => ({
        ...banner,
        slot: "hero",
        kicker: pick(banner as Record<string, any>, "kicker"),
        headline: pick(banner as Record<string, any>, "headline"),
      })),
    groups: floors.map((floor) => ({
      ...floor,
      name: pick(floor as Record<string, any>, "name"),
      dramas: floor.dramas.slice().sort((a, b) => a.position - b.position),
    })),
  }), [ads, locale, loading, tabs, activeCode, bannerIndex, banners, floors]);
  const sendDraft = useCallback(() => frame.current?.contentWindow?.postMessage({ type: "minitv-home-draft", draft }, frameUrl.origin), [draft, frameUrl.origin]);
  useEffect(sendDraft, [sendDraft]);
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow || event.origin !== frameUrl.origin) return;
      const { type, value } = event.data ?? {};
      if (type === "minitv-home-ready") sendDraft();
      if (type === "minitv-home-tab" && shown.some((tab) => tab.code === value)) onTab(value);
      if (type === "minitv-home-banner" && Number.isInteger(value)) onBanner(value);
      if (type === "minitv-home-floor" && floors.some((floor) => floor.id === value)) onFloor(value);
      if (type === "minitv-home-locale" && (value === "en" || value === "zh" || value === "hi" || value === "bn")) setLocale(value);
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [sendDraft, frameUrl.origin, tabs, floors, onTab, onBanner, onFloor]);
  return <div style={{ position: "sticky", top: 16 }}>
    <Space style={{ display: "flex", justifyContent: "center", marginBottom: 8 }}>
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>实时预览 · {isDiscover ? "发现" : (tab?.title_zh || tab?.title_en || "频道")}</Typography.Text>
      <Select size="small" value={locale} onChange={setLocale} options={[
        { value: "en", label: "English" },
        { value: "zh", label: "中文" },
        { value: "hi", label: "हिन्दी" },
        { value: "bn", label: "বাংলা" },
      ]} />
    </Space>
    <div style={{ width: 268, height: 554, margin: "0 auto", padding: 10, borderRadius: 34,
      background: "#0c0a0b", border: "1px solid rgba(0,0,0,0.16)", boxShadow: "0 6px 20px rgba(0,0,0,0.12)" }}>
      <div style={{ position: "relative", width: 246, height: 532, overflow: "hidden", borderRadius: 24 }}>
        <iframe ref={frame} title="H5 首页实时预览" src={frameUrl.href} onLoad={sendDraft}
          style={{ width: 390, height: 844, border: 0, transform: "scale(0.6307692308)", transformOrigin: "top left" }} />
      </div>
    </div>
    <div style={{ textAlign: "center", marginTop: 8 }}><a href={h5Url.href} target="_blank" rel="noreferrer">打开实际 H5 首页</a></div>
  </div>;
}

function Thumb({
  url,
  width,
  height,
  ratio,
  radius,
  shadow,
  onBroken,
}: {
  url?: string;
  width: number | string;
  height?: number;
  ratio?: string;
  radius?: number;
  shadow?: boolean;
  onBroken?: () => void;
}) {
  const [broken, setBroken] = useState(false);
  const missing = !url || broken;
  const box: React.CSSProperties = {
    width,
    flex: "0 0 auto",
    borderRadius: radius ?? 4,
    boxShadow: shadow ? "0 3px 10px rgba(0,0,0,0.4)" : "none",
    ...(ratio ? { aspectRatio: ratio } : { height }),
  };
  if (missing) {
    return (
      <div
        style={{
          ...box,
          background: "linear-gradient(155deg, #403a36 0%, #2b2724 100%)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "#857c75",
        }}
      >
        <FilmIcon size={18} />
      </div>
    );
  }
  return (
    <img
      src={url}
      alt=""
      onError={() => {
        setBroken(true);
        onBroken?.();
      }}
      style={{ ...box, objectFit: "cover", display: "block", background: "linear-gradient(155deg, #403a36 0%, #2b2724 100%)" }}
    />
  );
}

function AddTabModal({
  open,
  groups,
  onCancel,
  onCreate,
}: {
  open: boolean;
  groups: GroupRow[];
  onCancel: () => void;
  onCreate: (body: {
    code: string;
    title_en: string;
    title_zh: string;
    title_hi?: string;
    title_bn?: string;
    group_id: number;
  }) => Promise<void>;
}) {
  const [code, setCode] = useState("");
  const [titleZh, setTitleZh] = useState("");
  const [titleEn, setTitleEn] = useState("");
  const [titleHi, setTitleHi] = useState("");
  const [titleBn, setTitleBn] = useState("");
  const [groupId, setGroupId] = useState<number | null>(null);
  return (
    <Modal
      title="添加频道"
      open={open}
      onCancel={onCancel}
      destroyOnHidden
      onOk={async () => {
        if (!code.trim() || !titleEn.trim() || groupId == null) {
          message.warning("编码、英文标题和分组都要填");
          return;
        }
        await onCreate({
          code: code.trim(),
          title_en: titleEn.trim(),
          title_zh: titleZh.trim(),
          title_hi: titleHi.trim(),
          title_bn: titleBn.trim(),
          group_id: groupId,
        });
        setCode("");
        setTitleEn("");
        setTitleZh("");
        setTitleHi("");
        setTitleBn("");
        setGroupId(null);
      }}
    >
      <Space direction="vertical" size={8} style={{ width: "100%" }}>
        <Field label="中文名">
          <Input value={titleZh} placeholder="如 榜单" onChange={(event) => setTitleZh(event.target.value)} />
        </Field>
        <Field label="英文名">
          <Input value={titleEn} placeholder="如 Ranking" onChange={(event) => setTitleEn(event.target.value)} />
        </Field>
        <Field label="印地语 (हिन्दी，留空显示英文)">
          <Input value={titleHi} placeholder="留空时显示英文" onChange={(event) => setTitleHi(event.target.value)} />
        </Field>
        <Field label="孟加拉语 (বাংলা，留空显示英文)">
          <Input value={titleBn} placeholder="留空时显示英文" onChange={(event) => setTitleBn(event.target.value)} />
        </Field>
        <Field label="编码">
          <Input value={code} placeholder="如 ranking" onChange={(event) => setCode(event.target.value)} />
        </Field>
        <Field label="绑定分组">
          <Select
            style={{ width: "100%" }}
            placeholder="这个频道打开哪个分组"
            value={groupId ?? undefined}
            options={groups.map((group) => ({ value: group.id, label: group.name }))}
            onChange={setGroupId}
          />
        </Field>
      </Space>
    </Modal>
  );
}

function EditTabLocaleModal({
  tab,
  onCancel,
  onSave,
}: {
  tab: TabRow | null;
  onCancel: () => void;
  onSave: (body: Partial<TabRow>) => Promise<void>;
}) {
  const [titleEn, setTitleEn] = useState("");
  const [titleZh, setTitleZh] = useState("");
  const [titleHi, setTitleHi] = useState("");
  const [titleBn, setTitleBn] = useState("");
  useEffect(() => {
    if (!tab) return;
    setTitleEn(tab.title_en ?? "");
    setTitleZh(tab.title_zh ?? "");
    setTitleHi(tab.title_hi ?? "");
    setTitleBn(tab.title_bn ?? "");
  }, [tab]);
  return (
    <Modal
      title={tab ? `频道多语言 · ${tab.code}` : "频道多语言"}
      open={Boolean(tab)}
      onCancel={onCancel}
      destroyOnHidden
      onOk={async () => {
        if (!titleEn.trim()) {
          message.warning("英文名必填");
          return;
        }
        await onSave({
          title_en: titleEn.trim(),
          title_zh: titleZh.trim(),
          title_hi: titleHi.trim(),
          title_bn: titleBn.trim(),
        });
      }}
    >
      <Space direction="vertical" size={8} style={{ width: "100%" }}>
        <Field label="英文名（必填）">
          <Input value={titleEn} onChange={(e) => setTitleEn(e.target.value)} />
        </Field>
        <Field label="中文名">
          <Input value={titleZh} placeholder="留空时显示英文" onChange={(e) => setTitleZh(e.target.value)} />
        </Field>
        <Field label="印地语 (हिन्दी)">
          <Input value={titleHi} placeholder="留空时显示英文" onChange={(e) => setTitleHi(e.target.value)} />
        </Field>
        <Field label="孟加拉语 (বাংলা)">
          <Input value={titleBn} placeholder="留空时显示英文" onChange={(e) => setTitleBn(e.target.value)} />
        </Field>
      </Space>
    </Modal>
  );
}

function EditFloorLocaleModal({
  group,
  onCancel,
  onSave,
}: {
  group: GroupRow | null;
  onCancel: () => void;
  onSave: (body: Partial<GroupRow>) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [nameZh, setNameZh] = useState("");
  const [nameHi, setNameHi] = useState("");
  const [nameBn, setNameBn] = useState("");
  useEffect(() => {
    if (!group) return;
    setName(group.name ?? "");
    setNameZh(group.name_zh ?? "");
    setNameHi(group.name_hi ?? "");
    setNameBn(group.name_bn ?? "");
  }, [group]);
  return (
    <Modal
      title={group ? `楼层名称多语言 · ${group.name}` : "楼层名称多语言"}
      open={Boolean(group)}
      onCancel={onCancel}
      destroyOnHidden
      onOk={async () => {
        if (!name.trim()) {
          message.warning("默认名称必填");
          return;
        }
        await onSave({
          name: name.trim(),
          name_zh: nameZh.trim(),
          name_hi: nameHi.trim(),
          name_bn: nameBn.trim(),
        });
      }}
    >
      <Space direction="vertical" size={8} style={{ width: "100%" }}>
        <Field label="默认名称（必填）">
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="中文 (留空时显示默认名称)">
          <Input value={nameZh} placeholder="留空时显示默认名称" onChange={(e) => setNameZh(e.target.value)} />
        </Field>
        <Field label="印地语 (हिन्दी)">
          <Input value={nameHi} placeholder="留空时显示默认名称" onChange={(e) => setNameHi(e.target.value)} />
        </Field>
        <Field label="孟加拉语 (বাংলা)">
          <Input value={nameBn} placeholder="留空时显示默认名称" onChange={(e) => setNameBn(e.target.value)} />
        </Field>
      </Space>
    </Modal>
  );
}

function AddFloorModal({
  open,
  groups,
  onCancel,
  onPick,
}: {
  open: boolean;
  groups: GroupRow[];
  onCancel: () => void;
  onPick: (groupId: number) => Promise<void>;
}) {
  const [groupId, setGroupId] = useState<number | null>(null);
  return (
    <Modal
      title="添加楼层"
      open={open}
      onCancel={onCancel}
      destroyOnHidden
      onOk={async () => {
        if (groupId == null) {
          message.warning("先选一个分组");
          return;
        }
        await onPick(groupId);
        setGroupId(null);
      }}
    >
      <Field label="选择分组">
        <Select
          style={{ width: "100%" }}
          placeholder="从已停用或未上首页的分组里挑"
          value={groupId ?? undefined}
          options={groups.map((group) => ({ value: group.id, label: `${group.name}（${group.drama_count} 部）` }))}
          onChange={setGroupId}
        />
      </Field>
    </Modal>
  );
}

function FilmIcon({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="1.8" y="3" width="12.4" height="10" rx="1.6" stroke="currentColor" strokeWidth="1.2" />
      <path d="M5 3v10M11 3v10" stroke="currentColor" strokeWidth="1.2" />
      <path d="M1.8 6.5h12.4M1.8 9.5h12.4" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}
