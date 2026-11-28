import assert from "node:assert/strict";
import test from "node:test";
import type { Address } from "viem";
import {
  getAuthorizationRestriction,
  getSessionTimeRemaining,
  getVaultSessionStatus,
  isValidAgentAddress,
  normalizeAgentAddress,
  parseSessionExpirationTimestamp,
} from "../lib/vault-session-management";

const AGENT = "0x1111111111111111111111111111111111111111" as Address;
const ZERO_ADDRESS =
  "0x0000000000000000000000000000000000000000" as Address;
const NOW = BigInt(2_000_000_000);

test("validates and normalizes nonzero EVM agent addresses", () => {
  assert.equal(isValidAgentAddress(AGENT), true);
  assert.equal(normalizeAgentAddress(AGENT), AGENT);
  assert.equal(isValidAgentAddress("0x1234"), false);
  assert.equal(isValidAgentAddress(ZERO_ADDRESS), false);
  assert.throws(() => normalizeAgentAddress(ZERO_ADDRESS), /zero address/);
});

test("accepts only whole future Unix timestamps within uint256", () => {
  assert.equal(
    parseSessionExpirationTimestamp("2000000123", NOW),
    BigInt(2_000_000_123),
  );
  assert.throws(
    () => parseSessionExpirationTimestamp("2000000000", NOW),
    /later than the current on-chain time/,
  );
  assert.throws(
    () => parseSessionExpirationTimestamp("2000000001.5", NOW),
    /whole Unix timestamp/,
  );
  assert.throws(
    () => parseSessionExpirationTimestamp("0", NOW),
    /positive uint256/,
  );
  assert.throws(
    () => parseSessionExpirationTimestamp("2000000001", undefined),
    /timestamp is unavailable/,
  );
});

test("distinguishes active, expired, revoked, and not-authorized sessions", () => {
  assert.equal(
    getVaultSessionStatus({
      authorizedAgent: AGENT,
      permissionActive: true,
      permissionExpiresAt: NOW + BigInt(100),
      onChainTimestamp: NOW,
    }),
    "active",
  );
  assert.equal(
    getVaultSessionStatus({
      authorizedAgent: AGENT,
      permissionActive: true,
      permissionExpiresAt: NOW,
      onChainTimestamp: NOW,
    }),
    "expired",
  );
  assert.equal(
    getVaultSessionStatus({
      authorizedAgent: AGENT,
      permissionActive: false,
      permissionExpiresAt: NOW + BigInt(100),
      onChainTimestamp: NOW,
    }),
    "revoked",
  );
  assert.equal(
    getVaultSessionStatus({
      authorizedAgent: ZERO_ADDRESS,
      permissionActive: false,
      permissionExpiresAt: BigInt(0),
      onChainTimestamp: NOW,
    }),
    "not-authorized",
  );
});

test("blocks authorization until an active or expired session is revoked and renewed", () => {
  assert.match(
    getAuthorizationRestriction({
      permissionActive: true,
      permissionExpiresAt: NOW + BigInt(100),
      onChainTimestamp: NOW,
    }) ?? "",
    /already authorized/,
  );
  assert.match(
    getAuthorizationRestriction({
      permissionActive: true,
      permissionExpiresAt: NOW,
      onChainTimestamp: NOW,
    }) ?? "",
    /revoke it before reauthorization/,
  );
  assert.match(
    getAuthorizationRestriction({
      permissionActive: false,
      permissionExpiresAt: NOW,
      onChainTimestamp: NOW,
    }) ?? "",
    /future session expiration/,
  );
  assert.equal(
    getAuthorizationRestriction({
      permissionActive: false,
      permissionExpiresAt: NOW + BigInt(100),
      onChainTimestamp: NOW,
    }),
    undefined,
  );
});

test("calculates remaining time from the supplied on-chain timestamp", () => {
  assert.equal(
    getSessionTimeRemaining(NOW + BigInt(90_061), NOW),
    "1d 1h 1m 1s remaining",
  );
  assert.equal(getSessionTimeRemaining(NOW, NOW), "Expired");
  assert.equal(getSessionTimeRemaining(undefined, NOW), undefined);
});
