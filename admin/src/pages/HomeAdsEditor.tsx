import { useEffect, useState } from "react";
import { Button, Card, Empty, Input, Popconfirm, Space, Switch, Typography, message } from "antd";
import { ArrowDownOutlined, ArrowUpOutlined, DeleteOutlined, PlusOutlined } from "@ant-design/icons";
import { api, errorText } from "../api";
import { reorder } from "./dragSort";

type Ad = { title: string; icon_url: string; target_url: string; enabled: boolean };
export type AdConfig = { enabled: boolean; items: Ad[] };
const endpoint = "/admin/v1/home-ads";

function validUrl(value: string) {
  try { return /^https?:\/\//i.test(value) && !!new URL(value).hostname; }
  catch { return false; }
}

export function HomeAdsEditor({ draft, onChange }: {
  draft: AdConfig | null; onChange: (value: AdConfig) => void;
}) {
  const [saved, setSaved] = useState<AdConfig | null>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    api<AdConfig>(endpoint).then(data => {
      if (active) { setSaved(data); onChange(data); }
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [attempt, onChange]);
  if (!draft) return <Card size="small" title="滚动广告" loading={!failed}>
    <Button onClick={() => { setFailed(false); setAttempt(attempt + 1); }}>加载失败，重试</Button>
  </Card>;

  const { items } = draft;
  const change = (next: Ad[]) => onChange({ ...draft, items: next });
  const update = (index: number, fields: Partial<Ad>) =>
    change(items.map((item, i) => i === index ? { ...item, ...fields } : item));
  const save = async () => {
    const invalid = items.findIndex(ad => !ad.title.trim() || !validUrl(ad.icon_url) || !validUrl(ad.target_url));
    if (invalid >= 0) {
      message.error(`请填写第 ${invalid + 1} 条广告的名称、图标和跳转地址，链接须以 http:// 或 https:// 开头`);
      return;
    }
    setSaving(true);
    try {
      const result = await api<AdConfig>(endpoint, { method: "PUT", body: JSON.stringify(draft) });
      setSaved(result);
      onChange(result);
      message.success("滚动广告已保存");
    } catch (err) { message.error(errorText(err)); }
    finally { setSaving(false); }
  };
  return <Card title="滚动广告" size="small" extra={<Space>
    <Switch checked={draft.enabled} disabled={saving} checkedChildren="已开启" unCheckedChildren="已关闭"
      onChange={enabled => onChange({ ...draft, enabled })} />
    <Button size="small" type="primary" loading={saving} disabled={draft === saved} onClick={save}>保存广告</Button>
  </Space>}>
    <Typography.Text type="secondary">展示在发现页轮播下方，超出一行时自动滚动。建议使用正方形图标。</Typography.Text>
    {!items.length && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无广告" />}
    {items.map((ad, i) => <div key={i} style={{ borderBottom: "1px solid #eee", padding: "12px 0", display: "grid", gap: 8 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        {validUrl(ad.icon_url) && <img src={ad.icon_url} alt="" referrerPolicy="no-referrer"
          style={{ width: 38, height: 38, borderRadius: 9, objectFit: "cover" }} />}
        <Input placeholder="广告名称" maxLength={24} value={ad.title} disabled={saving}
          onChange={e => update(i, { title: e.target.value })} />
        <Switch checked={ad.enabled} disabled={saving} checkedChildren="显示" unCheckedChildren="隐藏"
          onChange={enabled => update(i, { enabled })} />
        <Button size="small" aria-label="上移广告" icon={<ArrowUpOutlined />} disabled={saving || !i} onClick={() => change(reorder(items, i, i - 1))} />
        <Button size="small" aria-label="下移广告" icon={<ArrowDownOutlined />} disabled={saving || i === items.length - 1} onClick={() => change(reorder(items, i, i + 1))} />
        <Popconfirm title="移除这条广告？保存后生效" onConfirm={() => change(items.filter((_, j) => j !== i))}>
          <Button size="small" aria-label="删除广告" danger disabled={saving} icon={<DeleteOutlined />} />
        </Popconfirm>
      </div>
      <Input addonBefore="图标地址" placeholder="https://…/icon.png" maxLength={2083} disabled={saving}
        value={ad.icon_url} onChange={e => update(i, { icon_url: e.target.value.trim() })} />
      <Input addonBefore="跳转地址" placeholder="https://…" maxLength={2083} disabled={saving}
        value={ad.target_url} onChange={e => update(i, { target_url: e.target.value.trim() })} />
    </div>)}
    <Space style={{ marginTop: 12 }}>
      <Button icon={<PlusOutlined />} disabled={saving || items.length >= 40}
        onClick={() => change([...items, { title: "", icon_url: "", target_url: "", enabled: true }])}>添加广告</Button>
      {saved && saved !== draft && <Button type="text" disabled={saving} onClick={() => onChange(saved)}>放弃修改</Button>}
    </Space>
  </Card>;
}
