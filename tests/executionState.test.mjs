import assert from "node:assert/strict";
import test from "node:test";
import { executionPresentation, executionReducer, initialExecution } from "../src/features/problem/executionState.ts";

const previous = executionReducer(initialExecution, { type: "debugOutput", stdout: "42", stderr: "" });

test("a sidebar draft failure preserves the last output and reports the failure beside the launcher", () => {
  const preparing = executionReducer(previous, { type: "prepare", origin: "sidebar" });
  assert.equal(executionPresentation(preparing).run, previous.output);
  const failed = executionReducer(preparing, { type: "finish", origin: "sidebar", result: { state: "failed-draft" } });
  assert.equal(executionPresentation(failed).messageKey, "problemDraftLoadFailed");
  assert.equal(executionReducer(failed, { type: "clearFeedback" }).output, previous.output);
});

test("sample preparation and an empty sample draft both appear in the output panel", () => {
  const preparing = executionReducer(previous, { type: "prepare", origin: "sample" });
  assert.equal(executionPresentation(preparing).run.state, "loading-draft");
  const empty = executionReducer(preparing, { type: "finish", origin: "sample", result: { state: "empty-draft" } });
  assert.equal(executionPresentation(empty).run.state, "empty-draft");
  assert.equal(executionPresentation(empty).messageKey, undefined);
});
