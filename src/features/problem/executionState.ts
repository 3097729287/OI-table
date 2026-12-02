import type { LocalRun, ProblemRunResult } from "./localRun";

export type LaunchOrigin = "editor" | "sample" | "sidebar";
export type LaunchResult = LocalRun | { state: "empty-draft" | "failed-draft" };

type ExecutionPhase = "idle" | "preparing" | "preparing-sample" | "running" | "empty-draft" | "failed-draft";
interface ExecutionState {
  phase: ExecutionPhase;
  output?: ProblemRunResult;
}

type ExecutionEvent =
  | { type: "prepare"; origin: LaunchOrigin }
  | { type: "run" }
  | { type: "finish"; origin: LaunchOrigin; result?: LaunchResult }
  | { type: "debugOutput"; stdout: string; stderr: string }
  | { type: "clearFeedback" };

export const initialExecution: ExecutionState = { phase: "idle" };

export function executionReducer(state: ExecutionState, event: ExecutionEvent): ExecutionState {
  switch (event.type) {
    case "prepare":
      return { ...state, phase: event.origin === "sample" ? "preparing-sample" : "preparing" };
    case "run":
      return { ...state, phase: "running" };
    case "finish": {
      const { origin, result } = event;
      if (origin !== "sample" && (result?.state === "empty-draft" || result?.state === "failed-draft")) {
        return { ...state, phase: result.state };
      }
      return { phase: "idle", output: result ?? state.output };
    }
    case "debugOutput":
      return { ...state, output: { state: "debug", stdout: event.stdout, stderr: event.stderr } };
    case "clearFeedback":
      return state.phase === "idle" ? state : { ...state, phase: "idle" };
  }
}

export function executionPresentation({ phase, output }: ExecutionState) {
  const preparing = phase === "preparing" || phase === "preparing-sample";
  const running = phase === "running" || phase === "preparing-sample";
  const run: ProblemRunResult | undefined = phase === "running" ? { state: "running" }
    : phase === "preparing-sample" ? { state: "loading-draft" } : output;
  const messageKey = preparing ? "problemDraftLoading" : running ? "problemRunRunning"
    : phase === "empty-draft" ? "problemDebugWriteCode"
    : phase === "failed-draft" ? "problemDraftLoadFailed" : undefined;
  return { preparing, running, run, messageKey } as const;
}
