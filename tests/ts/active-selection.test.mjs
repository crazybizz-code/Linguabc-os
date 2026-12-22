import { test } from "node:test";
import assert from "node:assert/strict";
import { pickActiveWorkspace } from "../../src/lib/auth/access.ts";

const workspaces = [
  { membershipId: "owner", role: "owner" },
  { membershipId: "student", role: "student" },
  { membershipId: "mentor", role: "mentor" },
];
const staff = ["owner", "admin", "academic_manager", "mentor"];

test("selected student cannot silently act as owner on staff pages", () => {
  assert.equal(pickActiveWorkspace(workspaces, "student", staff), undefined);
});
test("selected owner cannot silently act as student in the portal", () => {
  assert.equal(pickActiveWorkspace(workspaces, "owner", ["student"]), undefined);
});
test("selected mentor remains mentor even if owner membership exists", () => {
  assert.equal(pickActiveWorkspace(workspaces, "mentor", staff)?.membershipId, "mentor");
});
test("explicit selections, no preference and absent memberships", () => {
  assert.equal(pickActiveWorkspace(workspaces, "student", ["student"])?.membershipId, "student");
  assert.equal(pickActiveWorkspace(workspaces, null, staff)?.membershipId, "owner");
  assert.equal(pickActiveWorkspace(workspaces, "unknown", staff)?.membershipId, "owner");
  assert.equal(pickActiveWorkspace([], null, staff), undefined);
});
