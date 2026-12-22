import { useEffect, useState } from "react";
import { Button, Card, Empty, Input, Popconfirm, Space, Switch, Typography, Upload, message } from "antd";
import { ArrowDownOutlined, ArrowUpOutlined, DeleteOutlined, PlusOutlined, UploadOutlined } from "@ant-design/icons";
import { api, errorText } from "../api";
import { reorder } from "./dragSort";

type Ad = {
  title: string;
  title_zh?: string;
  title_hi?: string;
  title_bn?: string;
  icon_url: string;
  target_url: string;
  enabled: boolean;
};
export type AdConfig = { enabled: boolean; items: Ad[] };
const endpoint = "/admin/v1/home-ads";
const iconUploadEndpoint = "/admin/v1/home-ads/icon";

function validUrl(value: string) {
  try { return /^https?:\/\//i.test(value) && !!new URL(value).hostname; }
  catch { return false; }
}

export function HomeAdsEditor({ draft, onChange }: {
  draft: AdConfig | null; onChange: (value: AdConfig) => void;
}) {
  const [saved, setSaved] = useState<AdConfig | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadingIndex, setUploadingIndex] = useState<number | null>(null);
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
  const uploadIcon = async (index: number, file: File) => {
    if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) {
      message.error("图标只支持 JPG、PNG、WebP");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      message.error("图标大小不能超过 5MB");
      return;
    }
    setUploadingIndex(index);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await api<{ icon_url: string }>(iconUploadEndpoint, { method: "POST", body: fd });
      update(index, { icon_url: res.icon_url });
      message.success("图标已上传，右侧预览已同步，请记得点击保存广告");
    } catch (err) {
      message.error(errorText(err));
    } finally {
      setUploadingIndex(null);
    }
  };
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
    <Typography.Text type="secondary">展示在发现页轮播下方，超出一行时自动滚动。支持本地上传正方形图标，修改后右侧手机实时预览。</Typography.Text>
    {!items.length && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无广告" />}
    {items.map((ad, i) => <div key={i} style={{ borderBottom: "1px solid #eee", padding: "12px 0", display: "grid", gap: 8 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <Upload
          accept="image/jpeg,image/png,image/webp"
          showUploadList={false}
          disabled={saving || uploadingIndex !== null}
          beforeUpload={(file) => { void uploadIcon(i, file as unknown as File); return Upload.LIST_IGNORE; }}
        >
          <div
            title="点击上传或替换图标"
            style={{
              width: 40,
              height: 40,
              borderRadius: 10,
              overflow: "hidden",
              border: "1px dashed #d9d9d9",
              background: "#141414",
              display: "grid",
              placeItems: "center",
              cursor: saving || uploadingIndex !== null ? "wait" : "pointer",
              flex: "none",
            }}
          >
            {validUrl(ad.icon_url) ? (
              <img src={ad.icon_url} alt="" referrerPolicy="no-referrer"
                style={{ width: "100%", height: "100%", objectFit: "cover" }} />
            ) : (
              <UploadOutlined style={{ color: "#facc15" }} />
            )}
          </div>
        </Upload>
        <Input placeholder="广告名称" maxLength={24} value={ad.title} disabled={saving}
          onChange={e => update(i, { title: e.target.value })} />
        <Upload
          accept="image/jpeg,image/png,image/webp"
          showUploadList={false}
          disabled={saving || uploadingIndex !== null}
          beforeUpload={(file) => { void uploadIcon(i, file as unknown as File); return Upload.LIST_IGNORE; }}
        >
          <Button size="small" icon={<UploadOutlined />} loading={uploadingIndex === i} disabled={saving || (uploadingIndex !== null && uploadingIndex !== i)}>
            {validUrl(ad.icon_url) ? "替换图标" : "上传图标"}
          </Button>
        </Upload>
        <Switch checked={ad.enabled} disabled={saving} checkedChildren="显示" unCheckedChildren="隐藏"
          onChange={enabled => update(i, { enabled })} />
        <Button size="small" aria-label="上移广告" icon={<ArrowUpOutlined />} disabled={saving || !i} onClick={() => change(reorder(items, i, i - 1))} />
        <Button size="small" aria-label="下移广告" icon={<ArrowDownOutlined />} disabled={saving || i === items.length - 1} onClick={() => change(reorder(items, i, i + 1))} />
        <Popconfirm title="移除这条广告？保存后生效" onConfirm={() => change(items.filter((_, j) => j !== i))}>
          <Button size="small" aria-label="删除广告" danger disabled={saving} icon={<DeleteOutlined />} />
        </Popconfirm>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 6 }}>
        <Input size="small" addonBefore="中" placeholder="留空显示英文" maxLength={24} disabled={saving}
          value={ad.title_zh ?? ""} onChange={e => update(i, { title_zh: e.target.value })} />
        <Input size="small" addonBefore="हि" placeholder="印地语（留空显示英文）" maxLength={24} disabled={saving}
          value={ad.title_hi ?? ""} onChange={e => update(i, { title_hi: e.target.value })} />
        <Input size="small" addonBefore="বা" placeholder="孟加拉语（留空显示英文）" maxLength={24} disabled={saving}
          value={ad.title_bn ?? ""} onChange={e => update(i, { title_bn: e.target.value })} />
      </div>
      <Input addonBefore="图标地址" placeholder="点击上方上传图标，或粘贴 https://…/icon.png" maxLength={2083} disabled={saving}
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
