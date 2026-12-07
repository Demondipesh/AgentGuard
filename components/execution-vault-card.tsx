"use client";

import {
  AlertCircle,
  Landmark,
  LoaderCircle,
  RefreshCw,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import {
  AGENT_GUARD_VAULT_CHAIN_ID,
  AGENT_GUARD_VAULT_CHAIN_NAME,
} from "@/lib/agentguard-vault";
import type { VaultDeploymentVerification } from "@/lib/vault-deployment-verification";
import { useAgentGuardVault } from "@/hooks/use-agentguard-vault";
import { getVaultSessionStatus } from "@/lib/vault-session-management";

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

const verificationContent: Record<
  VaultDeploymentVerification["status"] | "disconnected",
  { title: string; description: string; icon: LucideIcon }
> = {
  "not-configured": {
    title: "No deployment address configured",
    description: "Configure the Testnet vault address before checking deployment.",
    icon: AlertCircle,
  },
  "invalid-address": {
    title: "Invalid vault address",
    description: "The configured address is not a valid EVM address.",
    icon: AlertCircle,
  },
  disconnected: {
    title: "Wallet disconnected",
    description: "Connect a wallet on Testnet to check deployment and owner status.",
    icon: Wallet,
  },
  "wrong-network": {
    title: "Wrong network",
    description: `Connect to ${AGENT_GUARD_VAULT_CHAIN_NAME} (chain ${AGENT_GUARD_VAULT_CHAIN_ID}) to verify the vault.`,
    icon: AlertCircle,
  },
  checking: {
    title: "Checking deployment",
    description: "Checking Testnet RPC chain ID, contract bytecode, and vault owner. Read-only.",
    icon: LoaderCircle,
  },
  "contract-not-found": {
    title: "Contract not found",
    description: "No contract bytecode was returned for the configured address on Testnet.",
    icon: AlertCircle,
  },
  "rpc-unavailable": {
    title: "RPC unavailable",
    description: "The Testnet RPC could not verify the chain, bytecode, or owner. Retry the check.",
    icon: AlertCircle,
  },
  "vault-deployed": {
    title: "Vault deployed",
    description: "Testnet chain ID, contract bytecode, and on-chain owner were verified.",
    icon: Landmark,
  },
};

export function ExecutionVaultCard() {
  const vault = useAgentGuardVault();
  const content = verificationContent[vault.deploymentVerification.status];
  const StatusIcon = content.icon;
  const sessionStatus = getVaultSessionStatus({
    authorizedAgent: vault.authorizedAgent,
    permissionActive: vault.permissionActive,
    permissionExpiresAt: vault.permissionExpiresAt,
    onChainTimestamp: vault.blockTimestamp,
  });
  const sessionStatusLabel =
    sessionStatus === "active"
      ? "Active"
      : sessionStatus === "expired"
        ? "Expired — permission flag remains active"
        : sessionStatus === "revoked"
          ? "Revoked"
          : sessionStatus === "not-authorized"
            ? "No agent authorized"
            : "Unavailable";
  const networkLabel =
    vault.chainId === undefined
      ? vault.isConnected
        ? "Unavailable"
        : "Not connected"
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
            ? "TESTNET / ADDRESS CONFIGURED"
            : "TESTNET / ADDRESS NOT CONFIGURED"}
        </span>
      </div>

      <div
        className={`identity-empty execution-vault-state execution-vault-${vault.deploymentVerification.status}`}
        aria-live="polite"
      >
        <div className="identity-emblem">
          <StatusIcon
            className={
              vault.deploymentVerification.status === "checking"
                ? "verification-spinner"
                : ""
            }
            size={24}
            strokeWidth={1.5}
          />
        </div>
        <div className="identity-copy">
          <h3>{content.title}</h3>
          <p>{content.description}</p>
        </div>
        {vault.deploymentVerification.status === "rpc-unavailable" && (
          <button
            className="verification-retry"
            type="button"
            disabled={vault.isVerifyingDeployment}
            onClick={() => void vault.retryDeploymentVerification()}
          >
            <RefreshCw
              size={14}
              className={
                vault.isVerifyingDeployment ? "verification-spinner" : ""
              }
            />
            Retry
          </button>
        )}
      </div>

      {vault.deploymentVerification.status === "vault-deployed" && (
        <p className="card-description">
          {vault.deploymentVerification.walletStatus ===
          "owner-wallet-connected"
            ? "Owner wallet connected"
            : vault.deploymentVerification.walletStatus ===
                "different-wallet-connected"
              ? "Different wallet connected"
              : "Connect the owner wallet to manage this vault."}
        </p>
      )}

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
              {sessionStatus === "not-authorized"
                ? "No agent authorized"
                : vault.authorizedAgent
                  ? shortenAddress(vault.authorizedAgent)
                  : "Unavailable"}
            </span>
          </div>
          <div className="identity-detail">
            <span className="detail-label">Agent session status</span>
            <span className="detail-value">
              {sessionStatusLabel}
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
          Configured vault address:{" "}
          {vault.address ? (
            <a
              href={`https://testnet.bscscan.com/address/${vault.address}`}
              target="_blank"
              rel="noreferrer"
            >
              {vault.address}
            </a>
          ) : (
            "Not configured"
          )}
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
