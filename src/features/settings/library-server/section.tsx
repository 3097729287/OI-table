import { useId, useState } from "react";
import { t } from "../../../i18n";
import { StatusMessage } from "../../../shared/StatusMessage";
import { Input } from "../../../shared/ui/Fields";
import type { SettingsSectionProps } from "../view";
import "./library-server.css";

function serverAddress(raw: string): string | undefined {
  const address = raw.trim();
  if (!address) return "";
  if (!/^https?:\/\/[^/]/i.test(address) || /[\\?#\s\u0000-\u001f\u007f]/.test(address)) return;
  const authority = address.split("://", 2)[1].split("/", 1)[0];
  if (authority.includes("@")) return;
  try {
    const parsed = new URL(address);
    if (parsed.hostname) return parsed.href.replace(/\/+$/, "");
  } catch {
    return undefined;
  }
}

export default function LibraryServerSection({ settings, saving, saveChanges }: SettingsSectionProps) {
  const id = useId();
  const [draft, setDraft] = useState<string>();
  const [feedback, setFeedback] = useState<"invalid" | "saved">();
  const value = draft ?? settings.libraryServerUrl;

  return (
    <form className="library-server-settings" noValidate onSubmit={async (event) => {
      event.preventDefault();
      if (saving) return;
      const address = serverAddress(value);
      if (address === undefined) {
        setFeedback("invalid");
        return;
      }
      setFeedback(undefined);
      if (await saveChanges({ libraryServerUrl: address })) {
        setDraft(undefined);
        setFeedback("saved");
      }
    }}>
      <label htmlFor={id}>{t("libraryServerUrl")}</label>
      <div className="library-server-settings__controls">
        <Input id={id} type="url" value={value} placeholder="http://127.0.0.1:8080"
          autoComplete="off" spellCheck={false} disabled={saving}
          aria-invalid={feedback === "invalid" || undefined}
          aria-describedby={feedback === "invalid" ? `${id}-hint ${id}-error` : `${id}-hint`}
          onChange={(event) => { setDraft(event.currentTarget.value); setFeedback(undefined); }} />
        <button className="ui-field" type="submit" disabled={saving || value === settings.libraryServerUrl}>
          {t("save")}
        </button>
      </div>
      <p className="settings-hint" id={`${id}-hint`}>{t("libraryServerUrlHint")}</p>
      {feedback === "invalid" && <div id={`${id}-error`}><StatusMessage state="error">{t("libraryServerUrlInvalid")}</StatusMessage></div>}
      {feedback === "saved" && <p className="settings-hint" role="status">{t("libraryServerUrlSaved")}</p>}
    </form>
  );
}
