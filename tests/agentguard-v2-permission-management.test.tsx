import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Address } from "viem";
import {
  AgentGuardV2PermissionManagementView,
  type AgentGuardV2PermissionManagementViewProps,
} from "../components/agentguard-v2-permission-management";
import type { AgentGuardV2ReadResult } from "../lib/agentguard-v2-read";
import type { AgentGuardV2SessionHistoryResult } from "../lib/agentguard-v2-session-history";

const VAULT = "0x2222222222222222222222222222222222222222" as Address;
const OWNER = "0x3333333333333333333333333333333333333333" as Address;
const REGISTRY = "0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F" as Address;
const AGENT = "0x4444444444444444444444444444444444444444" as Address;
const TOKEN = "0x5555555555555555555555555555555555555555" as Address;
const RECIPIENT = "0x6666666666666666666666666666666666666666" as Address;
const NOW = BigInt(2_000_000_000);

const READY_RESULT: AgentGuardV2ReadResult = {
  status: "ready",
  contractAddress: VAULT,
  chainId: 56,
  contractCodePresent: true,
  ownerAddress: OWNER,
  registryAddress: REGISTRY,
  maxSessionDuration: BigInt(90 * 24 * 60 * 60),
  authorizedAgent: AGENT,
  permissionActive: true,
  permissionExpiresAt: NOW + BigInt(3600),
  sessionId: BigInt(2),
  blockTimestamp: NOW,
  sessionStatus: "active",
  agentIdEligibility: {
    status: "read",
    balance: BigInt(1),
    eligible: true,
  },
  tokenAllowed: { status: "read", value: true },
  tokenMaxSpendingLimit: { status: "read", value: BigInt(250) },
  tokenSpendingUsed: { status: "read", value: BigInt(40) },
  recipientAllowed: { status: "read", value: true },
};

const READY_HISTORY: AgentGuardV2SessionHistoryResult = {
  status: "ready",
  events: [
    {
      eventName: "AgentSessionAuthorized",
      sessionId: BigInt(2),
      agentAddress: AGENT,
      expiresAt: NOW + BigInt(3600),
      blockNumber: BigInt(199_000),
      transactionHash: `0x${"a".repeat(64)}` as `0x${string}`,
      logIndex: 1,
    },
  ],
  fromBlock: BigInt(100_000),
  toBlock: BigInt(200_000),
  malformedLogCount: 0,
  currentSessionStatus: "active",
  limitation:
    "History is limited to the most recent 100000 blocks; older events are not queried. This is not a complete contract history.",
};

function renderPanel(
  overrides: Partial<AgentGuardV2PermissionManagementViewProps> = {},
): string {
  const props: AgentGuardV2PermissionManagementViewProps = {
    result: { status: "not-configured" },
    history: {
      status: "not-configured",
      events: [],
      limitation: "V2 contract address is not configured; no logs were queried.",
    },
    isLoading: false,
    isRefetching: false,
    isHistoryLoading: false,
    isHistoryRefetching: false,
    tokenInput: "",
    recipientInput: "",
    onTokenInputChange: () => undefined,
    onRecipientInputChange: () => undefined,
    onRetry: () => undefined,
    onRetryHistory: () => undefined,
    ...overrides,
  };
  return renderToStaticMarkup(
    createElement(AgentGuardV2PermissionManagementView, props),
  );
}

test("shows unconfigured values as unavailable and all write previews disabled", () => {
  const markup = renderPanel();

  assert.match(markup, /V2 Permission Management/);
  assert.match(markup, /Agent wallet authorization<\/dt><dd>Unavailable — V2 is not deployed/);
  assert.match(markup, /Agent ID eligibility<\/dt><dd>Unavailable — V2 is not deployed/);
  assert.match(markup, /90 days configured; on-chain value unavailable/);
  assert.match(markup, /Token allowlist<\/dt><dd>Enter a valid address to check/);
  assert.match(markup, /Agent ID ownership establishes identity eligibility only/);
  assert.match(markup, /Require Safe-owner authorization/);
  assert.match(markup, /All permission-management writes and transaction actions remain disabled/);
  assert.match(markup, /V2 Session Event History/);
  assert.match(markup, /no logs were queried/);
  assert.equal((markup.match(/disabled=""/g) ?? []).length, 7);
  assert.doesNotMatch(markup, /undefined|null/);
});

test("displays event metadata and explicitly marks the history range as limited", () => {
  const markup = renderPanel({
    history: READY_HISTORY,
    result: READY_RESULT,
  });

  assert.match(markup, /Active — authorization event and current read agree/);
  assert.match(markup, /AgentSessionAuthorized/);
  assert.match(markup, /Session ID<\/dt><dd>2/);
  assert.match(markup, new RegExp(AGENT));
  assert.match(markup, /Block<\/dt><dd>199000/);
  assert.match(markup, new RegExp(`0x${"a".repeat(64)}`));
  assert.match(markup, /Scanned blocks 100000–200000/);
  assert.match(markup, /older events are not queried/);
  assert.match(markup, /not a complete contract history/);
});

test("displays invalidatedSessionId as the session and generation separately", () => {
  const invalidationHistory: AgentGuardV2SessionHistoryResult = {
    ...READY_HISTORY,
    events: [
      {
        eventName: "AgentSessionInvalidated",
        sessionId: BigInt(8),
        agentAddress: AGENT,
        invalidationGeneration: BigInt(9),
        blockNumber: BigInt(199_001),
        transactionHash: `0x${"b".repeat(64)}`,
        logIndex: 2,
      },
    ],
    currentSessionStatus: "invalidated",
  };
  const markup = renderPanel({
    history: invalidationHistory,
    result: { ...READY_RESULT, sessionId: BigInt(8), sessionStatus: "inactive" },
  });

  assert.match(markup, /Invalidated — AgentSessionInvalidated event found/);
  assert.match(markup, /Session ID<\/dt><dd>8 \(invalidatedSessionId\)/);
  assert.match(markup, /generation 9/);
  assert.doesNotMatch(markup, /Session ID<\/dt><dd>9 \(invalidatedSessionId\)/);
});

test("shows real session, registry eligibility and address-specific policy reads", () => {
  const markup = renderPanel({
    result: READY_RESULT,
    tokenInput: TOKEN,
    recipientInput: RECIPIENT,
    tokenAddress: TOKEN,
    recipientAddress: RECIPIENT,
  });

  assert.match(markup, new RegExp(AGENT));
  assert.match(markup, /Eligible — registry balance 1/);
  assert.match(markup, /Session state<\/dt><dd>Active/);
  assert.match(markup, /Session ID<\/dt><dd>2/);
  assert.match(markup, /Maximum session duration<\/dt><dd>90 days on-chain; configured maximum 90 days/);
  assert.match(markup, /Token allowlist<\/dt><dd>Enabled/);
  assert.match(markup, /Per-session token spending limit<\/dt><dd>250 raw token units/);
  assert.match(markup, /Actual vault debit in current session<\/dt><dd>40 raw token units/);
  assert.match(markup, /Recipient approval<\/dt><dd>Approved/);
  assert.match(markup, /Token and recipient allowlists are mappings, not enumerable lists/);
});

test("distinguishes actual disabled policy from unavailable reads", () => {
  const result: AgentGuardV2ReadResult = {
    ...READY_RESULT,
    agentIdEligibility: {
      status: "read",
      balance: BigInt(0),
      eligible: false,
    },
    tokenAllowed: { status: "read", value: false },
    tokenMaxSpendingLimit: { status: "read", value: BigInt(0) },
    tokenSpendingUsed: { status: "read", value: BigInt(0) },
    recipientAllowed: { status: "read", value: false },
  };
  const markup = renderPanel({
    result,
    tokenInput: TOKEN,
    recipientInput: RECIPIENT,
    tokenAddress: TOKEN,
    recipientAddress: RECIPIENT,
  });

  assert.match(markup, /Not eligible — registry balance is zero/);
  assert.match(markup, /Disabled — token is not allowlisted/);
  assert.match(markup, /Not configured — zero limit/);
  assert.match(markup, /Disabled — recipient is not allowlisted/);
  assert.doesNotMatch(markup, /Unavailable — this mapping read failed/);
});

test("shows inactive session without claiming whether it was revoked or invalidated", () => {
  const result: AgentGuardV2ReadResult = {
    ...READY_RESULT,
    authorizedAgent: "0x0000000000000000000000000000000000000000",
    permissionActive: false,
    permissionExpiresAt: BigInt(0),
    sessionId: BigInt(3),
    sessionStatus: "inactive",
    agentIdEligibility: { status: "not-applicable" },
  };
  const markup = renderPanel({ result });

  assert.match(markup, /No agent currently authorized/);
  assert.match(markup, /Inactive — revocation\/invalidation reason unavailable/);
  assert.match(markup, /Current state shown; event history is not loaded/);
  assert.match(markup, /event history below identifies revocation versus invalidation/);
});

test("keeps eligibility unknown and reports read failures without implying disabled permissions", () => {
  const markup = renderPanel({
    result: {
      status: "rpc-unavailable",
      error: new Error("Mainnet RPC timeout"),
    },
    tokenInput: TOKEN,
    recipientInput: RECIPIENT,
    tokenAddress: TOKEN,
    recipientAddress: RECIPIENT,
  });

  assert.match(markup, /Unavailable — RPC read failed/);
  assert.match(markup, /V2 read error: Mainnet RPC timeout/);
  assert.doesNotMatch(markup, /Disabled — token is not allowlisted/);
  assert.doesNotMatch(markup, /Disabled — recipient is not allowlisted/);
  assert.match(markup, /Retry V2 reads/);
});

test("renders expired sessions and invalid lookup addresses safely", () => {
  const result: AgentGuardV2ReadResult = {
    ...READY_RESULT,
    permissionExpiresAt: NOW,
    sessionStatus: "expired",
    tokenAllowed: { status: "invalid-address" },
    tokenMaxSpendingLimit: { status: "invalid-address" },
    tokenSpendingUsed: { status: "invalid-address" },
    recipientAllowed: { status: "invalid-address" },
  };
  const markup = renderPanel({
    result,
    tokenInput: "not-a-token",
    recipientInput: "not-a-recipient",
  });

  assert.match(markup, /Expired — transfers are blocked/);
  assert.match(markup, /Enter a valid token address/);
  assert.match(markup, /Enter a valid recipient address/);
  assert.match(markup, /Unavailable — invalid address/);
  assert.doesNotMatch(markup, /Disabled — token is not allowlisted/);
});
