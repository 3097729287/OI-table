import { useId, useRef, useState } from "react";
import { t, type MessageKey } from "../../i18n";
import { collectionName, deletePersonalCollection, type PersonalCollection } from "../../shared/personalCollections";
import { FormDialog } from "../../shared/ui/FormDialog";
import { collectionErrorMessage } from "./collectionError";

export function DeleteCollectionDialog({ collection, onClose }: { collection: PersonalCollection; onClose(): void }) {
  const descriptionId = useId();
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey>();

  async function remove() {
    if (collection.builtin || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await deletePersonalCollection(collection.id);
    } catch (cause) {
      setError(collectionErrorMessage(cause, "personalCollectionDeleteFailed"));
      return;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
    onClose();
  }

  return (
    <FormDialog title={t("personalDelete")} descriptionId={descriptionId} destructive busy={busy} submitting={busy}
      submitDisabled={collection.builtin} status={busy ? t("personalCollectionDeleting") : undefined}
      submitLabel={t("personalDelete")} onSubmit={remove} onClose={onClose}>
      <p id={descriptionId} data-selectable>{t("personalDeleteFavoriteDescription", { name: collectionName(collection) })}</p>
      {error && <p className="form-dialog__error" role="alert">{t(error)}</p>}
    </FormDialog>
  );
}
