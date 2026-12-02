import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { t } from "../../i18n";
import { Icon } from "../Icon";
import { ScrollArea } from "./ScrollArea";
import "./fields.css";
import "./form-dialog.css";

interface FormDialogProps {
  title: string;
  descriptionId?: string;
  initialFocusId?: string;
  wide?: boolean;
  destructive?: boolean;
  busy: boolean;
  status?: string;
  submitLabel: string;
  submitDisabled: boolean;
  submitting: boolean;
  onSubmit(): void;
  onClose(): void;
  children: ReactNode;
}

export function FormDialog({ title, descriptionId, initialFocusId, wide, destructive, busy, status,
  submitLabel, submitDisabled, submitting, onSubmit, onClose, children }: FormDialogProps) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const doc = element.ownerDocument;
    const trigger = doc.activeElement;
    element.showModal();
    const initialFocus = destructive ? cancel.current : initialFocusId && doc.getElementById(initialFocusId);
    if (initialFocus) initialFocus.focus({ preventScroll: true });
    return () => {
      element.close();
      if (trigger instanceof HTMLElement && trigger.isConnected && doc.activeElement === doc.body) {
        trigger.focus({ preventScroll: true });
      }
    };
  }, [destructive, initialFocusId]);

  function dismiss() {
    if (!busy) onClose();
  }

  return createPortal(
    <dialog ref={dialog} className="form-dialog" data-wide={wide || undefined} aria-labelledby={titleId}
      aria-describedby={descriptionId} onCancel={(event) => { event.preventDefault(); dismiss(); }}>
      <form onSubmit={(event) => { event.preventDefault(); if (!busy && !submitDisabled) onSubmit(); }}>
        <header className="form-dialog__header">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="ui-icon-button" aria-label={t("close")} title={t("close")}
            aria-disabled={busy || undefined} onClick={dismiss}><Icon name="close" size={14} /></button>
        </header>
        <ScrollArea orientation="vertical" className="form-dialog__body">
          <div className="form-dialog__content">{children}</div>
        </ScrollArea>
        <footer className="form-dialog__footer">
          {status && <span className="form-dialog__status" role="status">{status}</span>}
          <button ref={cancel} type="button" className="ui-field form-dialog__button"
            aria-disabled={busy || undefined} onClick={dismiss}>{t("cancel")}</button>
          <button type="submit" className="ui-field form-dialog__button" data-variant={destructive ? "danger" : "primary"}
            disabled={submitDisabled} aria-disabled={busy || undefined} aria-busy={submitting || undefined}>{submitLabel}</button>
        </footer>
      </form>
    </dialog>, document.body,
  );
}
