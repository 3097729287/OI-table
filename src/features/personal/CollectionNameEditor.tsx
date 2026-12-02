import { useId, useLayoutEffect, useRef, useState } from "react";
import { t, type MessageKey } from "../../i18n";
import { savePersonalCollection, type PersonalCollection } from "../../shared/personalCollections";
import { collectionErrorMessage } from "./collectionError";
import "./collection-name-editor.css";

interface CollectionNameEditorProps {
  collection?: PersonalCollection;
  onFinish(restoreFocus: boolean, saved?: PersonalCollection): void;
}

export function CollectionNameEditor({ collection, onFinish }: CollectionNameEditorProps) {
  const input = useRef<HTMLInputElement>(null);
  const finished = useRef(false);
  const errorId = useId();
  const [name, setName] = useState(collection?.name ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey>();

  useLayoutEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  async function finish(fromKeyboard: boolean, cancel = false) {
    if (finished.current) return;
    const trimmed = name.trim();
    if (fromKeyboard && !cancel && !trimmed) {
      setError("personalCollectionInvalidName");
      return;
    }

    finished.current = true;
    if (cancel || !trimmed || trimmed === collection?.name) {
      onFinish(fromKeyboard);
      return;
    }

    setBusy(true);
    try {
      const saved = await savePersonalCollection({ id: collection?.id, name: trimmed });
      if (input.current) onFinish(fromKeyboard && document.activeElement === input.current, saved);
    } catch (cause) {
      finished.current = false;
      setBusy(false);
      setError(collectionErrorMessage(cause, "personalCollectionSaveFailed"));
    }
  }

  return (
    <span className="collection-name-editor" aria-busy={busy || undefined}>
      <input className="collection-name-editor__text" type="text" data-selectable ref={input} value={name} readOnly={busy} aria-label={t(collection ? "personalRename" : "personalCreateFavorite")}
        aria-invalid={error === "personalCollectionInvalidName" || undefined} aria-describedby={error ? errorId : undefined}
        onChange={(event) => { setName(event.target.value); setError(undefined); }}
        onBlur={() => { void finish(false); }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
          if (event.key !== "Enter" && event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          void finish(true, event.key === "Escape");
        }} />
      {error && <span id={errorId} className="collection-name-editor__error" role="alert">{t(error)}</span>}
    </span>
  );
}
