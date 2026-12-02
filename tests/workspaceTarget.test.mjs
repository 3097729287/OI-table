import assert from "node:assert/strict";
import test from "node:test";
import { initialLayout, workspaceReducer, workspaceTabId } from "../src/workspace/layout.ts";

test("renaming a favorite group updates its open tab without opening or selecting it", () => {
  const group = { id: "favorites", params: { groupId: "group" }, label: { en: "Before" } };
  const tabId = workspaceTabId(group);
  const update = { type: "updateTarget", tabId, target: { ...group, label: { en: "After" } } };
  assert.equal(workspaceReducer(initialLayout, update), initialLayout);

  const opened = workspaceReducer(initialLayout, { type: "open", tabId, target: group });
  const other = { id: "settings", params: {} };
  const layout = workspaceReducer(opened, { type: "open", tabId: workspaceTabId(other), target: other });
  const renamed = workspaceReducer(layout, update);
  assert.equal(renamed.targets.get(tabId), update.target);
  assert.equal(renamed.root, layout.root);
  assert.equal(renamed.focused, layout.focused);
  assert.equal(workspaceReducer(renamed, update), renamed);
});
