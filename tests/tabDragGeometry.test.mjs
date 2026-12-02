import assert from "node:assert/strict";
import test from "node:test";
import { edgeScrollVelocity, splitAt } from "../src/workspace/tabDragGeometry.ts";

const rect = { left: 0, right: 100, top: 0, bottom: 100, width: 100, height: 100 };

test("a tab strip scrolls only towards an edge with remaining content", () => {
  const left = { clientX: 1, clientY: 10 };
  assert.ok(edgeScrollVelocity(rect, left, 20, 80) < 0);
  assert.equal(edgeScrollVelocity(rect, left, 0, 80), 0);
  assert.equal(edgeScrollVelocity(rect, { clientX: 50, clientY: 10 }, 20, 80), 0);
});

test("a corner drop uses the next closest edge if the nearest split cannot fit", () => {
  const bounds = { x: 0, y: 0, width: 100, height: 100 };
  const action = { type: "split", from: "pane-0", target: "pane-1", tabId: "code" };
  const result = splitAt(rect, { clientX: 1, clientY: 5 }, bounds, action,
    ({ edge }) => edge === "top" ? bounds : undefined);
  assert.equal(result.edge, "top");
});
