import test from "node:test";
import assert from "node:assert/strict";
import { cleanGroupName, clusterByGroup, GROUP_KEY, newGroupId, parseGroup } from "../shared/groups.ts";

test("parseGroup accepts a stored group and ignores corrupt ones", () => {
  assert.deepEqual(parseGroup({ [GROUP_KEY]: { id: "g1", name: " Launch " } }), { id: "g1", name: "Launch" });
  for (const bad of [null, "x", { id: "g1" }, { id: "a b", name: "x" }, { id: "g1", name: "  " }]) {
    assert.equal(parseGroup({ [GROUP_KEY]: bad }), null);
  }
  assert.equal(parseGroup(undefined), null);
  assert.ok(parseGroup({ [GROUP_KEY]: { id: newGroupId(), name: "ok" } }));
  assert.equal(cleanGroupName("a\nb"), "a b");
});

test("clusterByGroup gathers members at the first member's place", () => {
  const g = { id: "g1", name: "G" };
  const items = [["a", null], ["b", g], ["c", null], ["d", g]] as const;
  assert.deepEqual(
    clusterByGroup(items, (item) => item[1]).map((c) => c.members.map((m) => m[0]).join("")),
    ["a", "bd", "c"],
  );
});
