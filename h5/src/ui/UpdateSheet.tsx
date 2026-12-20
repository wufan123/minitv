import type { AppUpdateInfo } from "../appUpdate";
import { openUpdateDownload } from "../appUpdate";
import { t, type Locale } from "../copy";
import { Sheet } from "./Sheet";

function formatSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return "";
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function UpdateSheet({
  locale,
  update,
  onClose,
}: {
  locale: Locale;
  update: AppUpdateInfo;
  onClose: () => void;
}) {
  const sizeText = formatSize(update.size);
  return (
    <Sheet title={t(locale, "update_title")} onClose={onClose} testId="update-sheet">
      <p className="me-signout-body">
        {t(locale, "update_body", {
          latest: `v${update.latestVersion}`,
          current: `v${update.currentVersion}`,
        })}
      </p>
      {sizeText && (
        <p className="me-signout-email">
          {update.filename} · {sizeText}
        </p>
      )}
      <button
        type="button"
        className="auth-primary me-signout-confirm"
        onClick={() => {
          openUpdateDownload(update.downloadUrl);
          onClose();
        }}
        data-testid="update-download"
      >
        {t(locale, "update_download")}
      </button>
      <button type="button" className="me-signout-cancel" onClick={onClose}>
        {t(locale, "update_later")}
      </button>
    </Sheet>
  );
}
