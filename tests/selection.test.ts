import test from "node:test";
import assert from "node:assert/strict";
import { keepListed, NO_SELECTION, selectRange, toggleKey } from "../shared/selection.ts";

const ORDER = ["a", "b", "c", "d", "e"];
const keys = (state: { keys: ReadonlySet<string> }) => [...state.keys].sort().join("");

test("the first toggle takes the open chat along", () => {
  assert.equal(keys(toggleKey(NO_SELECTION, "c", "a")), "ac");
  assert.equal(keys(toggleKey(NO_SELECTION, "a", "a")), "a");
  assert.equal(keys(toggleKey(NO_SELECTION, "c", null)), "c");
});
test("toggling the last chat off ends the selection", () => {
  assert.equal(toggleKey(toggleKey(NO_SELECTION, "a", null), "a", null), NO_SELECTION);
});
test("a new range from the same anchor replaces the last one", () => {
  const down = selectRange(NO_SELECTION, "e", ORDER, "b");
  assert.equal(keys(down), "bcde");
  assert.equal(keys(selectRange(down, "a", ORDER, "b")), "ab");
});
test("a range keeps chats picked one by one", () => {
  const picked = toggleKey(toggleKey(NO_SELECTION, "a", null), "c", null);
  assert.equal(keys(selectRange(picked, "d", ORDER, null)), "acd");
});
test("a range without a listed anchor starts at the clicked chat", () => {
  assert.equal(keys(selectRange(NO_SELECTION, "d", ORDER, null)), "d");
});
test("chats that are gone leave the selection", () => {
  const all = selectRange(NO_SELECTION, "c", ORDER, "a");
  assert.equal(keys(keepListed(all, new Set(["b", "c"]))), "bc");
  assert.equal(keepListed(all, new Set(ORDER)), all);
  assert.equal(keepListed(all, new Set()), NO_SELECTION);
});
