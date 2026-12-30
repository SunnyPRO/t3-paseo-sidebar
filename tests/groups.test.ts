import test from "node:test";
import assert from "node:assert/strict";
import { cleanGroupName, clusterByGroup, goneToggles, GROUP_KEY, newGroupId, parseGroup } from "../shared/groups.ts";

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

test("goneToggles keeps the workspaces that are still there", () => {
  const threads = [{ key: "h1/a", projectKey: "p1", group: null, inside: "w1" }];
  assert.deepEqual(goneToggles(["inside:w1", "settled:inside:w1", "inside:w2"], threads), ["inside:w2"]);
});

test("goneToggles names only what no chat has any more", () => {
  const threads = [
    { key: "h1/a", projectKey: "p1", group: { id: "g1", name: "G" } },
    { key: "h1/b", projectKey: "p2", group: null },
  ];
  assert.deepEqual(goneToggles(["g1", "settled:g1", "snoozed:g1", "project:p2", "work:h1/b"], threads), []);
  const gone = ["g2", "settled:g2", "snoozed:g2", "project:p3", "work:h1/c"];
  assert.deepEqual(goneToggles(["g1", ...gone], threads), gone);
});
