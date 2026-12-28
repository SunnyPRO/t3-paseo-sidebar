import test from "node:test";
import assert from "node:assert/strict";
import { projectColor, projectMonogram } from "../shared/project-identity.ts";

test("monograms match the ones in T3 Code's own screenshots", () => {
  const expected = { "harbor-api": "HA", harbor: "HR", fieldnotes: "FS", dotfiles: "DS", "demo-app": "DA", server: "SR", web: "WB" };
  for (const [name, monogram] of Object.entries(expected)) assert.equal(projectMonogram(name), monogram);
  assert.equal(projectMonogram("t3code"), "T3");
  assert.equal(projectMonogram("  "), "PR");
});

test("project colors match T3 Code's screenshots", () => {
  assert.equal(projectColor("harbor-api", "dark"), "#a684ff"); // violet
  assert.equal(projectColor("harbor", "dark"), "#00d5be"); // teal
  assert.equal(projectColor("server", "dark"), "#ffb900"); // amber
  assert.equal(projectColor("Harbor", "light"), projectColor("harbor", "light"));
});
