"use client";

import { AlertTriangle, RefreshCw, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { getAddress, isAddress, type Address } from "viem";
import { useAccount } from "wagmi";
import { useAgentGuardV2Read } from "@/hooks/use-agentguard-v2-read";
import {
  AGENT_GUARD_V2_DEPLOYMENT_STATUS,
  AGENT_GUARD_V2_VAULT_ADDRESS,
  AGENT_GUARD_V2_VAULT_CHAIN_ID,
  AGENT_GUARD_V2_VAULT_CHAIN_NAME,
  type AgentGuardV2DeploymentStatus,
} from "@/lib/agentguard-v2-vault";
import {
  type AgentGuardV2AddressRead,
  type AgentGuardV2ReadResult,
} from "@/lib/agentguard-v2-read";
import { MAX_V2_SESSION_DURATION_DAYS } from "@/lib/vault-v2-session-management";

function getAddressInput(input: string): Address | undefined {
  const trimmed = input.trim();
  return isAddress(trimmed) ? getAddress(trimmed) : undefined;
}

function formatDuration(seconds: bigint): string {
  const secondsPerDay = BigInt(86_400);
  return seconds % secondsPerDay === BigInt(0)
    ? `${(seconds / secondsPerDay).toString()} days`
    : `${seconds.toString()} seconds`;
}

function formatExpiration(timestamp: bigint): string {
  if (timestamp === BigInt(0)) return "Not set";
  if (timestamp > BigInt(8_640_000_000)) {
    return `${timestamp.toString()} Unix seconds`;
  }
  return new Date(Number(timestamp) * 1_000).toISOString();
}

function deploymentLabel(
  result: AgentGuardV2ReadResult,
  configuredAddress: string | undefined,
  deploymentStatus: AgentGuardV2DeploymentStatus,
  isLoading: boolean,
): string {
  if (!configuredAddress) return "NOT DEPLOYED";
  if (deploymentStatus !== "DEPLOYED" || result.status === "not-deployed") {
    return "NOT DEPLOYED";
  }
  if (isLoading || result.status === "checking") return "Checking";

  switch (result.status) {
    case "ready":
      return "Verified · read-only contract checks";
    case "not-configured":
      return "Not configured";
    case "invalid-address":
      return "Invalid configured address";
    case "wrong-network":
      return `Wrong RPC chain (${result.actualChainId}; expected ${AGENT_GUARD_V2_VAULT_CHAIN_ID})`;
    case "contract-not-found":
      return "Contract bytecode not found";
    case "rpc-unavailable":
      return "RPC/read error";
  }
}

function formatAddressLookup(
  read: AgentGuardV2AddressRead<boolean> | undefined,
  result: AgentGuardV2ReadResult,
): string {
  if (result.status === "ready" && read?.status === "read") {
    return read.value ? "Allowed" : "Not allowed";
  }
  if (result.status === "checking") return "Checking";
  if (result.status === "wrong-network") return "Not read — wrong RPC chain";
  if (result.status === "rpc-unavailable") return "RPC/read error";
  return "Not available";
}

export type AgentGuardV2StatusPanelViewProps = {
  result: AgentGuardV2ReadResult;
  isLoading: boolean;
  isRefetching: boolean;
  isConnected: boolean;
  walletChainId?: number;
  configuredAddress?: Address;
  deploymentStatus: AgentGuardV2DeploymentStatus;
  tokenInput: string;
  recipientInput: string;
  tokenAddress?: Address;
  recipientAddress?: Address;
  onTokenInputChange: (value: string) => void;
  onRecipientInputChange: (value: string) => void;
  onRetry: () => void;
};

export function AgentGuardV2StatusPanelView({
  result,
  isLoading,
  isRefetching,
  isConnected,
  walletChainId,
  configuredAddress,
  deploymentStatus,
  tokenInput,
  recipientInput,
  tokenAddress,
  recipientAddress,
  onTokenInputChange,
  onRecipientInputChange,
  onRetry,
}: AgentGuardV2StatusPanelViewProps) {
  const hasReadData = result.status === "ready";
  const walletNetworkLabel = !isConnected
    ? "Disconnected"
    : walletChainId === undefined
      ? "Connected · network unavailable"
      : walletChainId === AGENT_GUARD_V2_VAULT_CHAIN_ID
        ? `${AGENT_GUARD_V2_VAULT_CHAIN_NAME} (${walletChainId})`
        : `Wrong chain · ${walletChainId}`;
  const tokenInputError =
    tokenInput.trim().length > 0 && !tokenAddress
      ? "Enter a valid token address."
      : undefined;
  const recipientInputError =
    recipientInput.trim().length > 0 && !recipientAddress
      ? "Enter a valid recipient address."
      : undefined;
  const showRetry =
    Boolean(configuredAddress) &&
    deploymentStatus === "DEPLOYED" &&
    result.status !== "not-deployed" &&
    result.status !== "not-configured" &&
    result.status !== "ready";

  return (
    <section
      className="dashboard-card v2-preparation-card"
      aria-labelledby="agentguard-v2-preparation-title"
    >
      <div className="dashboard-card-top">
        <div className="dashboard-card-heading">
          <div className="dashboard-card-heading-icon">
            <ShieldCheck size={17} strokeWidth={1.7} />
          </div>
          <div>
            <p className="dashboard-card-eyebrow">Separate Mainnet deployment</p>
            <h2 id="agentguard-v2-preparation-title">
              AgentGuard V2 — Mainnet Preparation
            </h2>
          </div>
        </div>
        <span className="v2-preparation-badge">PREPARATION ONLY</span>
      </div>

      <dl className="v2-preparation-details">
        <div>
          <dt>Network</dt>
          <dd>
            {AGENT_GUARD_V2_VAULT_CHAIN_NAME} ({AGENT_GUARD_V2_VAULT_CHAIN_ID})
          </dd>
        </div>
        <div>
          <dt>Deployment verification</dt>
          <dd aria-live="polite">
            {deploymentLabel(
              result,
              configuredAddress,
              deploymentStatus,
              isLoading,
            )}
          </dd>
        </div>
        <div>
          <dt>Configured contract address</dt>
          <dd>{configuredAddress ?? "Not configured"}</dd>
        </div>
        <div>
          <dt>Contract bytecode</dt>
          <dd>
            {hasReadData
              ? "Present"
              : result.status === "contract-not-found"
                ? "Not found"
                : "Not verified"}
          </dd>
        </div>
        <div>
          <dt>Wallet connection</dt>
          <dd>{walletNetworkLabel}</dd>
        </div>
        <div>
          <dt>On-chain vault owner</dt>
          <dd>{hasReadData ? result.ownerAddress : "Not available"}</dd>
        </div>
        <div>
          <dt>Safe owner verification</dt>
          <dd>Not verified</dd>
        </div>
        <div>
          <dt>Agent ID registry</dt>
          <dd>{hasReadData ? result.registryAddress : "Not available"}</dd>
        </div>
        <div>
          <dt>Maximum session duration</dt>
          <dd>
            {hasReadData
              ? formatDuration(result.maxSessionDuration)
              : `${MAX_V2_SESSION_DURATION_DAYS} days configured; on-chain value not read`}
          </dd>
        </div>
        <div>
          <dt>Agent session</dt>
          <dd>{hasReadData ? result.sessionStatus : "Not available"}</dd>
        </div>
        <div>
          <dt>Authorized agent</dt>
          <dd>
            {hasReadData
              ? result.sessionStatus === "not-authorized"
                ? "None"
                : result.authorizedAgent
              : "Not available"}
          </dd>
        </div>
        <div>
          <dt>Session expiry (UTC)</dt>
          <dd>
            {hasReadData
              ? formatExpiration(result.permissionExpiresAt)
              : "Not available"}
          </dd>
        </div>
        <div>
          <dt>Security audit</dt>
          <dd>Not completed</dd>
        </div>
      </dl>

      <p className="v2-preparation-warning" role="alert">
        <AlertTriangle size={16} aria-hidden="true" />
        <span>
          V2 is not ready for real funds. Deployment, Safe ownership, and
          independent security review are not release approval.
        </span>
      </p>

      <div className="v2-preparation-lookups">
        <label>
          Token address for allowlist read
          <input
            autoComplete="off"
            aria-invalid={Boolean(tokenInputError)}
            value={tokenInput}
            onChange={(event) => onTokenInputChange(event.target.value)}
          />
          {tokenInputError && (
            <span className="v2-preparation-input-error">{tokenInputError}</span>
          )}
        </label>
        <label>
          Recipient address for allowlist read
          <input
            autoComplete="off"
            aria-invalid={Boolean(recipientInputError)}
            value={recipientInput}
            onChange={(event) => onRecipientInputChange(event.target.value)}
          />
          {recipientInputError && (
            <span className="v2-preparation-input-error">
              {recipientInputError}
            </span>
          )}
        </label>
      </div>

      {(tokenAddress || recipientAddress) && (
        <dl className="v2-preparation-details v2-preparation-allowlist">
          {tokenAddress && (
            <div>
              <dt>Token allowlist state</dt>
              <dd>{formatAddressLookup(result.status === "ready" ? result.tokenAllowed : undefined, result)}</dd>
            </div>
          )}
          {recipientAddress && (
            <div>
              <dt>Recipient allowlist state</dt>
              <dd>{formatAddressLookup(result.status === "ready" ? result.recipientAllowed : undefined, result)}</dd>
            </div>
          )}
        </dl>
      )}

      {result.status === "rpc-unavailable" && (
        <p className="v2-preparation-error" role="alert">
          RPC/read error:{" "}
          {result.error instanceof Error
            ? result.error.message
            : "The Mainnet read could not be completed."}
        </p>
      )}
      {result.status === "wrong-network" && (
        <p className="v2-preparation-error" role="alert">
          The read provider reported chain {result.actualChainId}; BNB Smart
          Chain Mainnet (56) is required.
        </p>
      )}
      {result.status === "invalid-address" && (
        <p className="v2-preparation-error" role="alert">
          The configured V2 contract address is not a valid EVM address.
        </p>
      )}
      {result.status === "contract-not-found" && (
        <p className="v2-preparation-error" role="alert">
          No contract bytecode was found at the configured V2 address on
          Mainnet.
        </p>
      )}

      <div className="v2-preparation-controls">
        {showRetry && (
          <button
            className="v2-preparation-retry"
            type="button"
            disabled={isRefetching}
            onClick={onRetry}
          >
            <RefreshCw
              size={13}
              className={isRefetching ? "verification-spinner" : ""}
            />
            Retry read
          </button>
        )}
        <button className="v2-preparation-action" type="button" disabled>
          V2 transaction actions disabled
        </button>
      </div>
      <p className="v2-preparation-footnote">
        “Verified” means bytecode is present and V2 getters responded; it does
        not mean source or Safe verification, or an independent audit, passed.
        Public reads do not require a connected wallet. No wallet connection or
        signature is requested here.
      </p>
    </section>
  );
}

export function AgentGuardV2StatusPanel() {
  const account = useAccount();
  const [tokenInput, setTokenInput] = useState("");
  const [recipientInput, setRecipientInput] = useState("");
  const tokenAddress = getAddressInput(tokenInput);
  const recipientAddress = getAddressInput(recipientInput);
  const vault = useAgentGuardV2Read({
    tokenAddress,
    recipientAddress,
  });

  return (
    <AgentGuardV2StatusPanelView
      result={vault.result}
      isLoading={vault.isLoading}
      isRefetching={vault.isRefetching}
      isConnected={account.isConnected}
      walletChainId={account.chainId}
      configuredAddress={AGENT_GUARD_V2_VAULT_ADDRESS}
      deploymentStatus={AGENT_GUARD_V2_DEPLOYMENT_STATUS}
      tokenInput={tokenInput}
      recipientInput={recipientInput}
      tokenAddress={tokenAddress}
      recipientAddress={recipientAddress}
      onTokenInputChange={setTokenInput}
      onRecipientInputChange={setRecipientInput}
      onRetry={() => void vault.refetch()}
    />
  );
}
