import assert from "node:assert/strict";
import test from "node:test";
import {
  AGENT_GUARD_V2_DEPLOYMENT_STATUS,
  AGENT_GUARD_V2_VAULT_ADDRESS,
  AGENT_GUARD_V2_VAULT_CHAIN_ID,
  AgentGuardV2VaultNotDeployedError,
  agentGuardV2VaultAbi,
  getAgentGuardV2WriteConfiguration,
} from "../lib/agentguard-v2-vault";
import {
  AGENT_GUARD_VAULT_ADDRESS,
  AGENT_GUARD_VAULT_CHAIN_ID,
  agentGuardVaultAbi,
} from "../lib/agentguard-vault";
import {
  MAX_V2_SESSION_DURATION_DAYS,
  MAX_V2_SESSION_DURATION_SECONDS,
  parseV2SessionExpirationTimestamp,
} from "../lib/vault-v2-session-management";
import { parseSessionExpirationTimestamp } from "../lib/vault-session-management";

const NOW = BigInt(2_000_000_000);

test("keeps the existing V1 Testnet deployment and ABI intact", () => {
  assert.equal(AGENT_GUARD_VAULT_CHAIN_ID, 97);
  assert.equal(
    AGENT_GUARD_VAULT_ADDRESS,
    "0x9c683ffE210A302fd5c095a52a82Bb9d1532d420",
  );
  assert.ok(
    agentGuardVaultAbi.some(
      (item) => item.type === "function" && item.name === "withdrawToken",
    ),
  );
});

test("defines V2 separately for Mainnet with its deployed contract ABI", () => {
  assert.equal(AGENT_GUARD_V2_VAULT_CHAIN_ID, 56);
  assert.equal(AGENT_GUARD_V2_VAULT_ADDRESS, undefined);
  assert.equal(AGENT_GUARD_V2_DEPLOYMENT_STATUS, "NOT_DEPLOYED");
  assert.notEqual(AGENT_GUARD_V2_VAULT_ADDRESS, AGENT_GUARD_VAULT_ADDRESS);
  assert.ok(
    agentGuardV2VaultAbi.some(
      (item) =>
        item.type === "function" &&
        item.name === "authorizeAgent" &&
        item.inputs.length === 2,
    ),
  );
  assert.ok(
    agentGuardV2VaultAbi.some(
      (item) => item.type === "function" && item.name === "recoverToken",
    ),
  );
  assert.ok(
    agentGuardV2VaultAbi.some(
      (item) => item.type === "function" && item.name === "setRecipientAllowed",
    ),
  );
});

test("blocks V2 write configuration while undeployed without falling back to V1", () => {
  assert.throws(
    () => getAgentGuardV2WriteConfiguration(),
    AgentGuardV2VaultNotDeployedError,
  );
});

test("V2 accepts exactly 90 days and rejects longer sessions", () => {
  assert.equal(MAX_V2_SESSION_DURATION_DAYS, 90);
  assert.equal(
    parseV2SessionExpirationTimestamp(
      (NOW + MAX_V2_SESSION_DURATION_SECONDS).toString(),
      NOW,
    ),
    NOW + MAX_V2_SESSION_DURATION_SECONDS,
  );
  assert.throws(
    () =>
      parseV2SessionExpirationTimestamp(
        (NOW + MAX_V2_SESSION_DURATION_SECONDS + BigInt(1)).toString(),
        NOW,
      ),
    /no more than 90 days/,
  );
});

test("preserves V1's 365-day session validation", () => {
  const v1MaximumDuration = BigInt(365 * 24 * 60 * 60);
  assert.equal(
    parseSessionExpirationTimestamp(
      (NOW + v1MaximumDuration).toString(),
      NOW,
    ),
    NOW + v1MaximumDuration,
  );
  assert.throws(
    () =>
      parseSessionExpirationTimestamp(
        (NOW + v1MaximumDuration + BigInt(1)).toString(),
        NOW,
      ),
    /no more than 365 days/,
  );
});
