import { useCallback, useContext, useLayoutEffect, useRef, useState } from "react";
import { t } from "../../i18n";
import type { CodeLanguage } from "../../shared/codeLanguages";
import { isDraftWorkspaceClosing, type ProblemDraftSession } from "../../shared/editor/drafts/problemDraftSession";
import { isDebugActive, ProblemDebugContext } from "./localDebug";
import { runEditorCode, type ProblemRunResult } from "./localRun";
import type { ProblemWorkspaceTabId } from "./problemWorkspaceLayout";

type LaunchOrigin = "editor" | "sample" | "sidebar";
type ProblemLaunch = { language: CodeLanguage; stdin: string } & ({ kind: "debug" } | { kind: "run"; expected?: string });

type LaunchPhase = "idle" | "preparing" | "preparing-sample" | "running" | "empty" | "failed";

export function useProblemExecution(
  draft: ProblemDraftSession, codeLanguage: CodeLanguage, input: string, desktop: boolean,
  setActivate: (target: { id: ProblemWorkspaceTabId; focus?: boolean }) => void,
) {
  const problemId = draft.problemId;
  const debuggerWorkspace = useContext(ProblemDebugContext);
  const releaseDebug = debuggerWorkspace?.release;
  const registerLaunch = debuggerWorkspace?.registerLaunch;
  const isDebugTarget = debuggerWorkspace?.activeProblemId === problemId;
  const session = debuggerWorkspace?.state;
  const debug = session?.problemId === problemId ? session : undefined;
  const [phase, setPhase] = useState<LaunchPhase>("idle");
  const [output, setOutput] = useState<ProblemRunResult>();
  const launchRequest = useRef<{ origin: LaunchOrigin }>(undefined);
  const startDebugger = useRef(debuggerWorkspace?.start);
  const revealKey = debug?.revealKey;
  const sourceRevealKey = debug?.sourceRevealKey;
  const debugSessionId = debug?.sessionId;
  const debugStdout = debug?.stdout ?? "";
  const debugStderr = debug?.stderr || (debug?.error === "compile_failed" ? debug.errorDetail : undefined) || "";
  const isCurrentProblemDebugging = isDebugActive(debug);
  const hasActiveDebugSession = isDebugActive(session);
  const preparing = phase === "preparing" || phase === "preparing-sample";
  const running = phase === "running" || phase === "preparing-sample";
  const launchDisabled = preparing || running;
  const run: ProblemRunResult | undefined = phase === "running" ? { state: "running" }
    : phase === "preparing-sample" ? { state: "loading-draft" } : output;
  const launchMessage = preparing ? t("problemDraftLoading")
    : running ? t("problemRunRunning")
    : phase === "empty" ? t("problemDebugWriteCode")
    : phase === "failed" ? t("problemDraftLoadFailed") : undefined;

  useLayoutEffect(() => () => {
    launchRequest.current = undefined;
    releaseDebug?.(problemId);
  }, [problemId, releaseDebug]);

  useLayoutEffect(() => {
    startDebugger.current = debuggerWorkspace?.start;
    draft.setDebugging(isCurrentProblemDebugging);
  }, [debuggerWorkspace?.start, draft, isCurrentProblemDebugging]);

  useLayoutEffect(() => {
    if (debugSessionId !== undefined) setActivate({ id: "output", focus: false });
  }, [debugSessionId, setActivate]);

  useLayoutEffect(() => {
    if (sourceRevealKey !== undefined) setActivate({ id: "code", focus: false });
  }, [sourceRevealKey, setActivate]);

  useLayoutEffect(() => {
    // Keep the latest output on this problem when the debugger panel closes.
    if (debugSessionId !== undefined) setOutput({ state: "debug", stdout: debugStdout, stderr: debugStderr });
  }, [debugSessionId, debugStdout, debugStderr]);

  const launch = useCallback(async (request: ProblemLaunch, origin: LaunchOrigin) => {
    if (launchRequest.current || isDraftWorkspaceClosing() ||
        (request.kind === "debug" ? hasActiveDebugSession || !startDebugger.current : isCurrentProblemDebugging)) return;
    const attempt = { origin };
    launchRequest.current = attempt;
    setPhase(origin === "sample" ? "preparing-sample" : "preparing");
    if (origin === "sample") {
      setActivate({ id: "output" });
    }
    let result: ProblemRunResult | undefined;
    try {
      const snapshot = await draft.prepareForLaunch(request.language);
      if (launchRequest.current !== attempt || isDraftWorkspaceClosing()) return;
      if (!snapshot.source.trim()) result = { state: "empty-draft" };
      else if (request.kind === "debug") startDebugger.current?.(draft.problemId, snapshot, request.stdin);
      else {
        setPhase("running");
        if (origin !== "sample") setActivate({ id: "output" });
        result = await runEditorCode(snapshot.language, snapshot.source, request.stdin, request.expected);
      }
    } catch {
      result = { state: "failed-draft" };
    } finally {
      if (launchRequest.current === attempt) {
        launchRequest.current = undefined;
        const issue = result?.state === "empty-draft" ? "empty" : result?.state === "failed-draft" ? "failed" : undefined;
        setPhase(origin === "sample" ? "idle" : issue ?? "idle");
        if (origin === "sample" || (result && !issue)) setOutput(result);
        if (issue && origin !== "sample") setActivate({ id: "code", focus: false });
      }
    }
  }, [draft, hasActiveDebugSession, isCurrentProblemDebugging, setActivate]);

  useLayoutEffect(() => {
    if (isDebugTarget) return;
    if (launchRequest.current?.origin === "sidebar") launchRequest.current = undefined;
    if (!launchRequest.current) setPhase("idle");
  }, [isDebugTarget]);

  useLayoutEffect(() => {
    if (!isDebugTarget || !desktop) return;
    return registerLaunch?.(problemId, {
      start: () => void launch({ kind: "debug", language: codeLanguage, stdin: input }, "sidebar"),
      disabled: launchDisabled, message: launchMessage,
    });
  }, [isDebugTarget, desktop, registerLaunch, problemId, launch, codeLanguage, input, launchDisabled, launchMessage]);

  return {
    debug, revealKey, isCurrentProblemDebugging, hasActiveDebugSession, debugAvailable: !!debuggerWorkspace,
    launch, launchDisabled, running, preparing, run,
  };
}
