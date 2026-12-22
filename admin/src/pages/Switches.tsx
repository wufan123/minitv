import { useCallback, useEffect, useState } from "react";
import { Button, Card, List, Space, Switch, Tag, Typography, message } from "antd";
import { ReloadOutlined, SaveOutlined } from "@ant-design/icons";
import { api, errorText } from "../api";

type SwitchesData = {
  languages: Record<string, boolean>;
  updated_at?: string | null;
};

const LANGUAGE_META: Array<{ code: string; name: string; native: string; desc: string }> = [
  { code: "en", name: "英语", native: "English", desc: "默认兜底语言" },
  { code: "zh", name: "中文", native: "中文", desc: "简体中文界面与内容" },
  { code: "hi", name: "印地语", native: "हिन्दी", desc: "印度语界面与内容" },
  { code: "bn", name: "孟加拉语", native: "বাংলা", desc: "孟加拉语界面与内容" },
];

export default function Switches() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<SwitchesData | null>(null);
  const [languages, setLanguages] = useState<Record<string, boolean>>({
    en: true,
    zh: true,
    hi: true,
    bn: true,
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api<SwitchesData>("/admin/v1/switches");
      setSaved(data);
      setLanguages({
        en: data.languages?.en ?? true,
        zh: data.languages?.zh ?? true,
        hi: data.languages?.hi ?? true,
        bn: data.languages?.bn ?? true,
      });
    } catch (err) {
      message.error(`加载开关配置失败：${errorText(err)}`);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const enabledCount = Object.values(languages).filter(Boolean).length;
  const dirty = Boolean(
    saved &&
      LANGUAGE_META.some((item) => Boolean(languages[item.code]) !== Boolean(saved.languages?.[item.code] ?? true))
  );

  const toggleLanguage = (code: string, checked: boolean) => {
    if (!checked && enabledCount <= 1) {
      message.warning("至少需要保留一种语言开启");
      return;
    }
    setLanguages((prev) => ({ ...prev, [code]: checked }));
  };

  const onSave = async () => {
    if (enabledCount < 1) {
      message.warning("至少需要保留一种语言开启");
      return;
    }
    setSaving(true);
    try {
      const res = await api<SwitchesData>("/admin/v1/switches", {
        method: "PUT",
        body: JSON.stringify({ languages }),
      });
      setSaved(res);
      setLanguages(res.languages);
      message.success("开关配置已保存，前端刷新后生效");
    } catch (err) {
      message.error(`保存失败：${errorText(err)}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Space direction="vertical" size={16} style={{ width: "100%", maxWidth: 820 }}>
      <Card
        title="开关配置"
        loading={loading}
        extra={
          <Space>
            <Button icon={<ReloadOutlined />} onClick={() => void load()} disabled={saving}>
              刷新
            </Button>
            <Button
              type="primary"
              icon={<SaveOutlined />}
              loading={saving}
              disabled={!dirty}
              onClick={() => void onSave()}
            >
              保存配置
            </Button>
          </Space>
        }
      >
        <Typography.Title level={5} style={{ marginTop: 0 }}>
          平台语言开关
        </Typography.Title>
        <Typography.Paragraph type="secondary" style={{ marginBottom: 16 }}>
          关闭某种语言后，前端语言下拉菜单与设置页将不再显示该语言，已选该语言的用户会自动切换为已开启的默认语言。至少保留一种语言开启。
        </Typography.Paragraph>
        <List
          bordered
          dataSource={LANGUAGE_META}
          renderItem={(item) => {
            const on = Boolean(languages[item.code]);
            return (
              <List.Item
                actions={[
                  <Switch
                    key="switch"
                    checked={on}
                    disabled={saving}
                    checkedChildren="开启"
                    unCheckedChildren="关闭"
                    onChange={(checked) => toggleLanguage(item.code, checked)}
                  />,
                ]}
              >
                <List.Item.Meta
                  title={
                    <Space size={8}>
                      <span>{item.name}</span>
                      <Tag>{item.native}</Tag>
                      <Typography.Text type="secondary" code>
                        {item.code}
                      </Typography.Text>
                    </Space>
                  }
                  description={item.desc}
                />
              </List.Item>
            );
          }}
        />
        {saved?.updated_at && (
          <Typography.Text type="secondary" style={{ display: "block", marginTop: 12, fontSize: 12 }}>
            上次保存：{new Date(saved.updated_at).toLocaleString()}
          </Typography.Text>
        )}
      </Card>
    </Space>
  );
}
