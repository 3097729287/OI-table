import { useCallback, useContext, useLayoutEffect, useReducer, useRef } from "react";
import { t } from "../../i18n";
import type { CodeLanguage } from "../../shared/codeLanguages";
import { isDraftWorkspaceClosing, type ProblemDraftSession } from "../../shared/editor/drafts/problemDraftSession";
import { executionPresentation, executionReducer, initialExecution, type LaunchOrigin, type LaunchResult } from "./executionState";
import { isDebugActive, ProblemDebugContext } from "./localDebug";
import { runEditorCode } from "./localRun";
import type { ProblemWorkspaceTabId } from "./problemWorkspaceLayout";

type ProblemLaunch = { language: CodeLanguage; stdin: string } & ({ kind: "debug" } | { kind: "run"; expected?: string });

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
  const [execution, dispatch] = useReducer(executionReducer, initialExecution);
  const launchRequest = useRef<{ origin: LaunchOrigin }>(undefined);
  const startDebugger = useRef(debuggerWorkspace?.start);
  const revealKey = debug?.revealKey;
  const sourceRevealKey = debug?.sourceRevealKey;
  const debugSessionId = debug?.sessionId;
  const debugStdout = debug?.stdout ?? "";
  const debugStderr = debug?.stderr || (debug?.error === "compile_failed" ? debug.errorDetail : undefined) || "";
  const isCurrentProblemDebugging = isDebugActive(debug);
  const hasActiveDebugSession = isDebugActive(session);
  const { preparing, running, run, messageKey } = executionPresentation(execution);
  const launchDisabled = preparing || running;
  const launchMessage = messageKey && t(messageKey);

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
    if (debugSessionId !== undefined) dispatch({ type: "debugOutput", stdout: debugStdout, stderr: debugStderr });
  }, [debugSessionId, debugStdout, debugStderr]);

  const launch = useCallback(async (request: ProblemLaunch, origin: LaunchOrigin) => {
    if (launchRequest.current || isDraftWorkspaceClosing() ||
        (request.kind === "debug" ? hasActiveDebugSession || !startDebugger.current : isCurrentProblemDebugging)) return;
    const attempt = { origin };
    launchRequest.current = attempt;
    dispatch({ type: "prepare", origin });
    if (origin === "sample") {
      setActivate({ id: "output" });
    }
    let result: LaunchResult | undefined;
    try {
      const snapshot = await draft.prepareForLaunch(request.language);
      if (launchRequest.current !== attempt || isDraftWorkspaceClosing()) return;
      if (!snapshot.source.trim()) result = { state: "empty-draft" };
      else if (request.kind === "debug") startDebugger.current?.(draft.problemId, snapshot, request.stdin);
      else {
        dispatch({ type: "run" });
        if (origin !== "sample") setActivate({ id: "output" });
        result = await runEditorCode(snapshot.language, snapshot.source, request.stdin, request.expected);
      }
    } catch {
      result = { state: "failed-draft" };
    } finally {
      if (launchRequest.current === attempt) {
        launchRequest.current = undefined;
        dispatch({ type: "finish", origin, result });
        if (origin !== "sample" && (result?.state === "empty-draft" || result?.state === "failed-draft")) {
          setActivate({ id: "code", focus: false });
        }
      }
    }
  }, [draft, hasActiveDebugSession, isCurrentProblemDebugging, setActivate]);

  useLayoutEffect(() => {
    if (isDebugTarget) return;
    if (launchRequest.current?.origin === "sidebar") launchRequest.current = undefined;
    if (!launchRequest.current) dispatch({ type: "clearFeedback" });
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
