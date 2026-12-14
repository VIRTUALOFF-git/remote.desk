import { can } from "./roles";

test.each([
  ["engineer", "view", true],
  ["engineer", "connect", true],
  ["engineer", "manage-devices", true],
  ["engineer", "connect-unattended", false],
  ["engineer", "manage-engineers", false],
  ["engineer", "manage-policies", false],
  ["senior", "connect-unattended", true],
  ["senior", "manage-engineers", false],
  ["senior", "manage-policies", false],
  ["admin", "connect-unattended", true],
  ["admin", "manage-engineers", true],
  ["admin", "manage-policies", true],
] as const)("%s → %s = %s", (role, permission, expected) => {
  expect(can(role, permission)).toBe(expected);
});
