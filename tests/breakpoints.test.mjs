import assert from "node:assert/strict";
import test from "node:test";
import { ChangeSet, Text } from "@codemirror/state";
import { mapBreakpointLines } from "../src/shared/editor/drafts/breakpoints.ts";

test("removing a line also removes its breakpoint and shifts subsequent breakpoints", () => {
  const before = Text.of(["first", "second", "third"]);
  const changes = ChangeSet.of({ from: before.line(2).from, to: before.line(3).from }, before.length);
  assert.deepEqual(mapBreakpointLines([2, 3], before, changes.apply(before), changes), [2]);
});
