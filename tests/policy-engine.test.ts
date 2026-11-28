import assert from "node:assert/strict";
import test from "node:test";
import {
  evaluatePermissionPolicy,
  type PermissionAction,
} from "../lib/policy-engine";
import type { PermissionProfile } from "../lib/permission-profile";

const now = new Date("2026-11-27T14:00:00.000Z");

function createProfile(
  overrides: Partial<PermissionProfile> = {},
): PermissionProfile {
  return {
    id: "profile-1",
    name: "Test profile",
    tokenTransfersAllowed: true,
    tokenApprovalsAllowed: true,
    contractInteractionsAllowed: true,
    spendingLimit: "10.00",
    sessionDurationMinutes: 60,
    status: "active",
    updatedAt: "2026-11-27T13:30:00.000Z",
    ...overrides,
  };
}

function evaluateTransfer(
  profile: unknown = createProfile(),
  requestedAmount: string | undefined = "1.00",
  previousSessionSpending: string | undefined = "0.00",
) {
  return evaluatePermissionPolicy(profile, "token-transfer", {
    now,
    requestedAmount,
    previousSessionSpending,
  });
}

test("allows a token transfer within the profile spending limit", () => {
  assert.equal(evaluateTransfer().status, "ALLOWED");
});

test("blocks a token transfer when the profile disallows transfers", () => {
  const result = evaluateTransfer(
    createProfile({ tokenTransfersAllowed: false }),
  );
  assert.equal(result.status, "BLOCKED");
  assert.match(result.reason, /blocks token transfer actions/);
});

test("blocks a token approval when the profile disallows approvals", () => {
  const result = evaluatePermissionPolicy(
    createProfile({ tokenApprovalsAllowed: false }),
    "token-approval",
    { now },
  );
  assert.equal(result.status, "BLOCKED");
  assert.match(result.reason, /blocks token approval actions/);
});

test("blocks contract interactions when the profile disallows them", () => {
  const result = evaluatePermissionPolicy(
    createProfile({ contractInteractionsAllowed: false }),
    "smart-contract-interaction",
    { now },
  );
  assert.equal(result.status, "BLOCKED");
  assert.match(result.reason, /blocks smart contract interaction actions/);
});

test("returns REQUIRES_REVIEW for enabled actions on restricted profiles", () => {
  const profile = createProfile({ status: "restricted" });

  for (const action of [
    "token-transfer",
    "token-approval",
    "smart-contract-interaction",
  ] as const) {
    const result = evaluatePermissionPolicy(profile, action, {
      now,
      requestedAmount: "1.00",
      previousSessionSpending: "0.00",
    });
    assert.equal(result.status, "REQUIRES_REVIEW", action);
  }
});

test("blocks cumulative transfer spending above the limit", () => {
  const result = evaluateTransfer(createProfile({ spendingLimit: "10.00" }), "2.51", "7.50");
  assert.equal(result.status, "BLOCKED");
  assert.match(result.reason, /exceed the profile's maximum session spending limit/);
});

test("allows cumulative transfer spending exactly at the limit", () => {
  const result = evaluateTransfer(createProfile({ spendingLimit: "10.00" }), "2.50", "7.50");
  assert.equal(result.status, "ALLOWED");
});

test("adds requested amount to previous session spending", () => {
  const profile = createProfile({ spendingLimit: "0.30" });
  assert.equal(evaluateTransfer(profile, "0.10", "0.20").status, "ALLOWED");
  assert.equal(evaluateTransfer(profile, "0.10", "0.21").status, "BLOCKED");
});

test("compares decimal amounts exactly without floating-point rounding", () => {
  const profile = createProfile({ spendingLimit: "0.30" });
  const exactlyAtLimit = evaluateTransfer(profile, "0.10", "0.20");
  const overLimit = evaluateTransfer(profile, "0.20000000000000000001", "0.10");

  assert.equal(exactlyAtLimit.status, "ALLOWED");
  assert.equal(overLimit.status, "BLOCKED");
});

test("blocks expired profiles", () => {
  const result = evaluateTransfer(
    createProfile({
      sessionDurationMinutes: 30,
      updatedAt: "2026-11-27T13:00:00.000Z",
    }),
  );
  assert.equal(result.status, "BLOCKED");
  assert.match(result.reason, /profile has expired/);
});

test("blocks revoked profiles", () => {
  const result = evaluateTransfer(createProfile({ status: "revoked" }));
  assert.equal(result.status, "BLOCKED");
  assert.match(result.reason, /profile has been revoked/);
});

test("blocks when the permission profile is missing", () => {
  const result = evaluateTransfer(null);
  assert.equal(result.status, "BLOCKED");
  assert.match(result.reason, /missing or invalid/);
});

test("blocks invalid, negative, and zero requested transfer amounts", () => {
  for (const amount of ["-1", "0", "not-an-amount", ""]) {
    assert.equal(evaluateTransfer(createProfile(), amount, "0").status, "BLOCKED");
  }
});

test("blocks missing, malformed, or negative previous spending", () => {
  for (const amount of [undefined, "-0.01", "invalid"]) {
    const result =
      amount === undefined
        ? evaluatePermissionPolicy(createProfile(), "token-transfer", {
            now,
            requestedAmount: "1.00",
          })
        : evaluateTransfer(createProfile(), "1.00", amount);
    assert.equal(result.status, "BLOCKED");
    assert.match(result.reason, /Previous session spending is missing or invalid/);
  }
});

test("blocks a missing requested transfer amount", () => {
  const result = evaluatePermissionPolicy(
    createProfile(),
    "token-transfer",
    { now, previousSessionSpending: "0.00" },
  );
  assert.equal(result.status, "BLOCKED");
  assert.match(result.reason, /valid token transfer amount/);
});

test("unknown runtime action data never defaults to ALLOWED", () => {
  for (const action of [
    "token-transfer-unknown",
    "",
    null,
    {},
  ]) {
    const result = evaluatePermissionPolicy(
      createProfile(),
      action as PermissionAction,
      { now },
    );
    assert.equal(result.status, "BLOCKED");
  }
});
