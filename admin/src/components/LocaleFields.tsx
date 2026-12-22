import { Collapse, Form, Input } from "antd";

type LocaleCode = "zh" | "hi" | "bn";

const LABELS: Record<LocaleCode, string> = {
  zh: "中文",
  hi: "印地语 (हिन्दी)",
  bn: "孟加拉语 (বাংলা)",
};

type Props = {
  prefix: string;
  title: string;
  locales?: LocaleCode[];
  multiline?: boolean;
  rows?: number;
  maxLength?: number;
};

/**
 * Reusable collapsible multi-language Form.Item group.
 * Empty fields fall back to the primary English value on the client.
 */
export function LocaleFields({
  prefix,
  title,
  locales = ["zh", "hi", "bn"],
  multiline = false,
  rows = 3,
  maxLength = 200,
}: Props) {
  return (
    <Collapse
      size="small"
      style={{ marginBottom: 16 }}
      items={[
        {
          key: prefix,
          label: `${title} · 多语言译文（留空时显示英文）`,
          children: locales.map((loc) => (
            <Form.Item
              key={loc}
              name={`${prefix}_${loc}`}
              label={LABELS[loc]}
              style={{ marginBottom: 10 }}
            >
              {multiline ? (
                <Input.TextArea rows={rows} maxLength={maxLength} placeholder={`留空时显示英文 (${LABELS[loc]})`} />
              ) : (
                <Input maxLength={maxLength} placeholder={`留空时显示英文 (${LABELS[loc]})`} />
              )}
            </Form.Item>
          )),
        },
      ]}
    />
  );
}
