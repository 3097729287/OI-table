import { invoke } from "@tauri-apps/api/core";
import type { CodeLanguage } from "../../codeLanguages";

export type ExternalPhase = "opening" | "active" | "closing" | "missing" | "tooLarge" | "openFailed" | "syncFailed" | "closeFailed";

export function openExternalEdit(language: CodeLanguage, source: string, apply: (source: string, forceApply: boolean) => boolean,
  publish: (phase?: ExternalPhase, finished?: boolean) => void) {
  let pending: string | undefined;
  let timer: number | undefined;
  let reading: Promise<boolean> | undefined;
  let closing: Promise<boolean> | undefined;

  const opened = invoke<string>("open_external_editor", { language, source }).then((id) => {
    if (!closing) {
      publish("active");
      timer = window.setInterval(poll, 350);
      window.addEventListener("focus", poll);
      poll();
    }
    return id;
  }, (error: unknown) => {
    if (!closing) publish(error === "external_editor_vscode_missing" ? "missing"
      : error === "external_editor_source_too_large" ? "tooLarge" : "openFailed", true);
    return undefined;
  });

  async function read(finish: boolean, forceApply: boolean) {
    const sessionId = await opened;
    if (sessionId === undefined) return true;
    try {
      pending = await invoke<string | null>("read_external_editor", { sessionId, finish }) ?? pending;
      const synchronized = pending === undefined || apply(pending, forceApply);
      if (synchronized) pending = undefined;
      if (!closing) publish("active");
      return synchronized;
    } catch {
      if (!closing) publish("syncFailed");
      return false;
    }
  }

  function enqueueRead(finish = false, forceApply = finish) {
    // Explicit requests read again after any already-started poll.
    const next = Promise.resolve(reading).then(() => read(finish, forceApply));
    reading = next;
    void next.then(() => { if (reading === next) reading = undefined; });
    return next;
  }

  function poll() {
    if (!closing && !reading) void enqueueRead();
  }

  return {
    language,
    refresh: (forceApply = false) => closing ?? enqueueRead(false, forceApply),
    close() {
      if (closing) return closing;
      window.clearInterval(timer);
      window.removeEventListener("focus", poll);
      closing = enqueueRead(true).then((saved) => {
        publish(saved ? undefined : "closeFailed", true);
        return saved;
      });
      publish("closing");
      return closing;
    },
  };
}
