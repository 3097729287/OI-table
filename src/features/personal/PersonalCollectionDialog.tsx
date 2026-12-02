import { useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { FormDialog } from "../../shared/ui/FormDialog";
import { t, type MessageKey } from "../../i18n";
import { Icon } from "../../shared/Icon";
import { collectionName, deletePersonalCollection, savePersonalCollection, type PersonalCollection } from "../../shared/personalCollections";
import { Input } from "../../shared/ui/Fields";
import "./personal-dialog.css";

export interface PersonalCollectionDialogProps {
  current?: PersonalCollection;
  mode?: "edit" | "delete";
  inlineHeader?: (props: { onBack(): void; busy: boolean }) => ReactNode;
  onClose: () => void;
  onSaved?: (collection: PersonalCollection) => void;
}

const collectionErrors = new Map<string, MessageKey>([
  ["personal_not_found", "personalCollectionMissing"],
  ["personal_invalid_name", "personalCollectionInvalidName"],
  ["personal_builtin", "personalCollectionBuiltin"],
]);

function errorMessage(error: unknown, fallback: MessageKey) {
  const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
  return typeof code === "string" ? collectionErrors.get(code) ?? fallback : fallback;
}

export function PersonalCollectionDialog({ current, mode = "edit", inlineHeader, onClose, onSaved }: PersonalCollectionDialogProps) {
  const inFlight = useRef(false);
  const descriptionId = useId();
  const nameId = useId();
  const [name, setName] = useState(current?.name ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey>();
  const inline = inlineHeader !== undefined;
  const deleting = mode === "delete";
  const title = deleting ? t("personalDelete") : current ? t("personalRename") : t("personalCreateFavorite");
  const canSubmit = !current?.builtin && (deleting ? current !== undefined : name.trim().length > 0);

  useLayoutEffect(() => {
    if (inline) document.getElementById(nameId)?.focus({ preventScroll: true });
  }, [inline, nameId]);

  function close() {
    if (!inFlight.current) onClose();
  }

  async function submit() {
    if (!canSubmit || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(undefined);
    let saved: PersonalCollection | undefined;
    try {
      if (deleting && current) await deletePersonalCollection(current.id);
      else saved = await savePersonalCollection({ id: current?.id, name: name.trim() });
    } catch (error) {
      setError(errorMessage(error, deleting ? "personalCollectionDeleteFailed" : "personalCollectionSaveFailed"));
      return;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }

    if (saved) onSaved?.(saved);
    onClose();
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit();
  }

  const fieldName = t("personalCollectionName");
  const nameInput = (
    <Input id={nameId} value={name} readOnly={busy} required
      placeholder={inline ? fieldName : undefined} aria-label={inline ? fieldName : undefined}
      aria-invalid={error === "personalCollectionInvalidName" || undefined}
      onChange={(event) => { setName(event.target.value); setError(undefined); }} />
  );
  const feedback = error && <p className="personal-dialog__error" role="alert">{t(error)}</p>;

  if (inlineHeader) {
    return (
      <form className="personal-collection-inline" onSubmit={handleSubmit} aria-busy={busy || undefined}>
        {inlineHeader({ onBack: close, busy })}
        <div className="personal-collection-inline__body">
          <div className="personal-collection-inline__row">
            {nameInput}
            <button type="submit" className="ui-icon-button personal-collection-inline__submit"
              aria-label={t("personalCreate")} title={t("personalCreate")} disabled={!canSubmit || busy}>
              <Icon name="check" size={16} />
            </button>
          </div>
          {feedback}
          {busy && <p className="personal-dialog__status" role="status">{t("personalCollectionSaving")}</p>}
        </div>
      </form>
    );
  }

  return (
    <FormDialog title={title} descriptionId={deleting ? descriptionId : undefined} initialFocusId={deleting ? undefined : nameId}
      destructive={deleting} busy={busy} submitting={busy} submitDisabled={!canSubmit}
      status={busy ? t(deleting ? "personalCollectionDeleting" : "personalCollectionSaving") : undefined}
      submitLabel={deleting ? t("personalDelete") : current ? t("save") : t("personalCreate")} onSubmit={submit} onClose={close}>
      {deleting && current && (
        <p id={descriptionId} data-selectable>
          {t("personalDeleteFavoriteDescription", { name: collectionName(current) })}
        </p>
      )}
      {!deleting && (
        <div className="personal-dialog__field">
          <label htmlFor={nameId}>{fieldName}</label>
          {nameInput}
        </div>
      )}
      {feedback}
    </FormDialog>
  );
}
