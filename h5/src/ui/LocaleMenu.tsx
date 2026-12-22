import { useEffect, useRef, useState } from "react";
import { LOCALES, localeShort, t, type Locale } from "../copy";

type Props = {
  locale: Locale;
  onChange: (next: Locale) => void;
  variant?: "mobile" | "desktop";
};

export function LocaleMenu({ locale, onChange, variant = "mobile" }: Props) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const triggerClass = variant === "desktop" ? "desktop-locale" : "icon-btn";

  return (
    <div className="locale-menu" ref={rootRef}>
      <button
        type="button"
        className={`${triggerClass}${open ? " open" : ""}`}
        aria-label={t(locale, "me_language")}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {localeShort(locale)}
      </button>
      {open && (
        <div className="locale-dropdown" role="menu" aria-label={t(locale, "me_language")}>
          {LOCALES.map((item) => {
            const active = item.code === locale;
            return (
              <button
                key={item.code}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                className={active ? "locale-option on" : "locale-option"}
                onClick={() => {
                  onChange(item.code);
                  setOpen(false);
                }}
              >
                <span className="locale-option-label">{item.label}</span>
                {active && <span className="locale-option-check" aria-hidden="true">✓</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
