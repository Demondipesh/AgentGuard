import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Address } from "viem";
import {
  AgentGuardV2StatusPanelView,
  type AgentGuardV2StatusPanelViewProps,
} from "../components/agentguard-v2-status-panel";
import type { AgentGuardV2ReadResult } from "../lib/agentguard-v2-read";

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
  sessionId: BigInt(1),
  blockTimestamp: NOW,
  sessionStatus: "active",
  agentIdEligibility: {
    status: "read",
    balance: BigInt(1),
    eligible: true,
  },
  tokenAllowed: { status: "not-requested" },
  tokenMaxSpendingLimit: { status: "not-requested" },
  tokenSpendingUsed: { status: "not-requested" },
  recipientAllowed: { status: "not-requested" },
};

function renderPanel(
  overrides: Partial<AgentGuardV2StatusPanelViewProps> = {},
): string {
  const props: AgentGuardV2StatusPanelViewProps = {
    result: { status: "not-configured" },
    isLoading: false,
    isRefetching: false,
    isConnected: false,
    configuredAddress: undefined,
    deploymentStatus: "NOT_DEPLOYED",
    tokenInput: "",
    recipientInput: "",
    onTokenInputChange: () => undefined,
    onRecipientInputChange: () => undefined,
    onRetry: () => undefined,
    ...overrides,
  };
  return renderToStaticMarkup(
    createElement(AgentGuardV2StatusPanelView, props),
  );
}

test("keeps an unconfigured V2 visibly not deployed and wallet disconnected", () => {
  const markup = renderPanel();

  assert.match(markup, /Deployment verification<\/dt><dd[^>]*>NOT DEPLOYED/);
  assert.match(markup, /Configured contract address<\/dt><dd>Not configured/);
  assert.match(markup, /Wallet connection<\/dt><dd>Disconnected/);
  assert.match(markup, /On-chain vault owner<\/dt><dd>Not available/);
  assert.match(markup, /V2 transaction actions disabled/);
  assert.match(markup, /<button[^>]*disabled[^>]*>/);
  assert.doesNotMatch(markup, /undefined|null/);
});

test("shows loading without presenting unread values as verified", () => {
  const markup = renderPanel({
    configuredAddress: VAULT,
    deploymentStatus: "DEPLOYED",
    result: { status: "checking" },
    isLoading: true,
  });

  assert.match(markup, /Deployment verification<\/dt><dd[^>]*>Checking/);
  assert.match(markup, /Contract bytecode<\/dt><dd>Not verified/);
  assert.match(markup, /Agent ID registry<\/dt><dd>Not available/);
  assert.doesNotMatch(markup, /Verified · read-only contract checks/);
});

test("distinguishes a wrong RPC chain from the disconnected wallet state", () => {
  const markup = renderPanel({
    configuredAddress: VAULT,
    deploymentStatus: "DEPLOYED",
    result: { status: "wrong-network", actualChainId: 97 },
    isConnected: true,
    walletChainId: 97,
  });

  assert.match(markup, /Wrong RPC chain \(97; expected 56\)/);
  assert.match(markup, /Wrong chain · 97/);
  assert.match(markup, /chain 97; BNB Smart Chain Mainnet \(56\) is required/);
  assert.doesNotMatch(markup, /Verified · read-only contract checks/);
});

test("shows owner, registry, session and allowlist values only after successful reads", () => {
  const ready: AgentGuardV2ReadResult = {
    ...READY_RESULT,
    tokenAllowed: { status: "read", value: true },
    recipientAllowed: { status: "read", value: false },
  };
  const markup = renderPanel({
    result: ready,
    isConnected: true,
    walletChainId: 56,
    configuredAddress: VAULT,
    deploymentStatus: "DEPLOYED",
    tokenInput: TOKEN,
    recipientInput: RECIPIENT,
    tokenAddress: TOKEN,
    recipientAddress: RECIPIENT,
  });

  assert.match(markup, /Verified · read-only contract checks/);
  assert.match(markup, /Contract bytecode<\/dt><dd>Present/);
  assert.match(markup, new RegExp(OWNER));
  assert.match(markup, new RegExp(REGISTRY));
  assert.match(markup, /Maximum session duration<\/dt><dd>90 days/);
  assert.match(markup, /Agent session<\/dt><dd>active/);
  assert.match(markup, /Token allowlist state<\/dt><dd>Allowed/);
  assert.match(markup, /Recipient allowlist state<\/dt><dd>Not allowed/);
  assert.match(markup, /Safe owner verification<\/dt><dd>Not verified/);
  assert.match(markup, /Security audit<\/dt><dd>Not completed/);
  assert.match(markup, /source or Safe verification, or an independent audit/);
});

test("does not display allowlist states when no valid lookup addresses are supplied", () => {
  const markup = renderPanel({
    result: READY_RESULT,
    configuredAddress: VAULT,
    deploymentStatus: "DEPLOYED",
    tokenInput: "not-an-address",
    recipientInput: "",
  });

  assert.match(markup, /Enter a valid token address/);
  assert.doesNotMatch(markup, /Token allowlist state/);
  assert.doesNotMatch(markup, /Recipient allowlist state/);
});

test("shows RPC/read errors explicitly and does not render stale owner data", () => {
  const markup = renderPanel({
    configuredAddress: VAULT,
    deploymentStatus: "DEPLOYED",
    result: { status: "rpc-unavailable", error: new Error("Mainnet RPC timeout") },
  });

  assert.match(markup, /Deployment verification<\/dt><dd[^>]*>RPC\/read error/);
  assert.match(markup, /RPC\/read error: Mainnet RPC timeout/);
  assert.match(markup, /On-chain vault owner<\/dt><dd>Not available/);
  assert.doesNotMatch(markup, new RegExp(OWNER));
});

test("reports a missing contract as unverified, not deployed", () => {
  const markup = renderPanel({
    configuredAddress: VAULT,
    deploymentStatus: "DEPLOYED",
    result: { status: "contract-not-found" },
  });

  assert.match(markup, /Contract bytecode not found/);
  assert.match(markup, /Contract bytecode<\/dt><dd>Not found/);
  assert.doesNotMatch(markup, /Verified · read-only contract checks/);
});
