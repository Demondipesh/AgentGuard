"use client";

import {
  AlertCircle,
  Landmark,
  LoaderCircle,
  RefreshCw,
  Wallet,
} from "lucide-react";
import { AGENT_GUARD_VAULT_CHAIN_ID, AGENT_GUARD_VAULT_CHAIN_NAME } from "@/lib/agentguard-vault";
import { useAgentGuardVault } from "@/hooks/use-agentguard-vault";

function shortenAddress(address: string) {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

function formatExpiration(timestamp: bigint) {
  if (timestamp === BigInt(0)) return "Not set";
  const milliseconds = timestamp * BigInt(1000);
  if (milliseconds > BigInt("8640000000000000")) {
    return `${timestamp.toString()} (Unix seconds)`;
  }
  return new Date(Number(milliseconds)).toISOString();
}

const stateContent = {
  "not-configured": {
    title: "No deployment address configured",
    description:
      "No vault reads are being made. This vault has not been deployed or configured in the frontend.",
    icon: AlertCircle,
  },
  disconnected: {
    title: "Wallet disconnected",
    description: "Connect a wallet to enable read-only vault state checks.",
    icon: Wallet,
  },
  "unsupported-network": {
    title: "Unsupported network",
    description: `Vault reads are limited to ${AGENT_GUARD_VAULT_CHAIN_NAME} (chain ${AGENT_GUARD_VAULT_CHAIN_ID}).`,
    icon: AlertCircle,
  },
  checking: {
    title: "Reading vault state",
    description: "Fetching public contract state. No signature or transaction is requested.",
    icon: LoaderCircle,
  },
  "read-error": {
    title: "Vault read unavailable",
    description: "The configured vault could not be read. Check the RPC connection and retry.",
    icon: AlertCircle,
  },
  ready: {
    title: "Read-only vault state",
    description: "Values below are public contract reads, not an authorization decision.",
    icon: Landmark,
  },
} as const;

export function ExecutionVaultCard() {
  const vault = useAgentGuardVault();
  const content = stateContent[vault.status];
  const StatusIcon = content.icon;
  const networkLabel =
    vault.chainId === undefined
      ? "Unavailable"
      : vault.chainId === AGENT_GUARD_VAULT_CHAIN_ID
        ? `${AGENT_GUARD_VAULT_CHAIN_NAME} · ${vault.chainId}`
        : `Unsupported · ${vault.chainId}`;

  return (
    <section
      className="dashboard-card execution-vault-card"
      aria-labelledby="execution-vault-title"
    >
      <div className="dashboard-card-top">
        <div className="dashboard-card-heading">
          <div className="dashboard-card-heading-icon">
            <Landmark size={17} strokeWidth={1.7} />
          </div>
          <div>
            <p className="dashboard-card-eyebrow">On-chain permissions</p>
            <h2 id="execution-vault-title">Execution Vault</h2>
          </div>
        </div>
        <span className="execution-vault-tag">
          {vault.address
            ? "DEVELOPMENT / TESTNET"
            : "DEVELOPMENT / TESTNET / NOT DEPLOYED"}
        </span>
      </div>

      <div
        className={`identity-empty execution-vault-state execution-vault-${vault.status}`}
        aria-live="polite"
      >
        <div className="identity-emblem">
          <StatusIcon
            className={vault.status === "checking" ? "verification-spinner" : ""}
            size={24}
            strokeWidth={1.5}
          />
        </div>
        <div className="identity-copy">
          <h3>{content.title}</h3>
          <p>{content.description}</p>
        </div>
        {vault.status === "read-error" && (
          <button
            className="verification-retry"
            type="button"
            disabled={vault.isRefetching}
            onClick={vault.retry}
          >
            <RefreshCw
              size={14}
              className={vault.isRefetching ? "verification-spinner" : ""}
            />
            Retry
          </button>
        )}
      </div>

      {vault.status === "ready" && (
        <div className="identity-details execution-vault-details">
          <div className="identity-detail">
            <span className="detail-label">Vault owner</span>
            <span className="detail-value" title={vault.owner}>
              {vault.owner ? shortenAddress(vault.owner) : "Unavailable"}
            </span>
          </div>
          <div className="identity-detail">
            <span className="detail-label">Authorized agent</span>
            <span className="detail-value" title={vault.authorizedAgent}>
              {vault.authorizedAgent
                ? shortenAddress(vault.authorizedAgent)
                : "Unavailable"}
            </span>
          </div>
          <div className="identity-detail">
            <span className="detail-label">Permission active flag</span>
            <span className="detail-value">
              {vault.permissionActive === undefined
                ? "Unavailable"
                : vault.permissionActive
                  ? "Active"
                  : "Inactive / revoked"}
            </span>
          </div>
          <div className="identity-detail">
            <span className="detail-label">Session expiration (UTC)</span>
            <span className="detail-value">
              {vault.permissionExpiresAt === undefined
                ? "Unavailable"
                : formatExpiration(vault.permissionExpiresAt)}
            </span>
          </div>
          <div className="identity-detail">
            <span className="detail-label">Selected token spending limit</span>
            <span className="detail-value">
              {vault.maxSpendingLimit === undefined
                ? "No token selected"
                : `${vault.maxSpendingLimit.toString()} raw units`}
            </span>
          </div>
          <div className="identity-detail">
            <span className="detail-label">Session ID</span>
            <span className="detail-value">
              {vault.sessionId?.toString() ?? "Unavailable"}
            </span>
          </div>
        </div>
      )}

      <div className="execution-vault-context">
        <span>
          Wallet: {vault.isConnected ? "Connected" : "Not connected"}
        </span>
        <span>Network: {networkLabel}</span>
        <span>
          Vault address:{" "}
          {vault.address ? shortenAddress(vault.address) : "Not configured"}
        </span>
      </div>
      <p className="card-footnote">
        Read-only display. Agent ID ownership is not vault authorization. Each token
        has its own raw-unit spending limit; values are not USD or a cross-token
        aggregate. Local
        permission profiles remain DEMO / OFF-CHAIN and are separate from vault policy.
        No transaction or signature is requested.
      </p>
    </section>
  );
}
