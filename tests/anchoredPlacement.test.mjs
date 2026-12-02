import assert from "node:assert/strict";
import test from "node:test";
import { horizontalPlacement, verticalPlacement } from "../src/shared/ui/anchoredPlacement.ts";

const anchor = { left: 180, width: 20, top: 80, bottom: 100 };

test("start and center alignment stay inside the viewport", () => {
  assert.deepEqual(horizontalPlacement(anchor, 500, 100, 4, "start"), { left: 180, width: 100 });
  assert.deepEqual(horizontalPlacement(anchor, 500, 100, 4, "center"), { left: 140, width: 100 });
  assert.deepEqual(horizontalPlacement(anchor, 100, 140, 4, "start"), { left: 4, width: 92 });
});

test("short content fits below while taller content flips and is bounded above", () => {
  assert.deepEqual(verticalPlacement(anchor, 140, 20, 240, 4),
    { opensAbove: false, maxHeight: 32, top: "104px", bottom: "auto" });
  assert.deepEqual(verticalPlacement(anchor, 140, 200, 240, 4),
    { opensAbove: true, maxHeight: 72, top: "auto", bottom: "64px" });
});
