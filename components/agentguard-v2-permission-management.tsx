"use client";

import { AlertTriangle, RefreshCw, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { getAddress, isAddress, type Address } from "viem";
import { useAgentGuardV2Read } from "@/hooks/use-agentguard-v2-read";
import {
  AGENT_GUARD_V2_VAULT_CHAIN_ID,
} from "@/lib/agentguard-v2-vault";
import type {
  AgentGuardV2AddressRead,
  AgentGuardV2ReadResult,
} from "@/lib/agentguard-v2-read";
import type {
  AgentGuardV2SessionHistoryResult,
  AgentGuardV2SessionEvent,
} from "@/lib/agentguard-v2-session-history";
import { useAgentGuardV2SessionHistory } from "@/hooks/use-agentguard-v2-session-history";
import { MAX_V2_SESSION_DURATION_DAYS } from "@/lib/vault-v2-session-management";

function getAddressInput(input: string): Address | undefined {
  const trimmed = input.trim();
  return isAddress(trimmed) ? getAddress(trimmed) : undefined;
}

function formatExpiration(timestamp: bigint): string {
  if (timestamp === BigInt(0)) return "Not set";
  if (timestamp > BigInt(8_640_000_000_000)) {
    return `${timestamp.toString()} Unix seconds`;
  }
  return new Date(Number(timestamp) * 1_000).toISOString();
}

function formatDuration(seconds: bigint): string {
  const secondsPerDay = BigInt(86_400);
  return seconds % secondsPerDay === BigInt(0)
    ? `${(seconds / secondsPerDay).toString()} days`
    : `${seconds.toString()} seconds`;
}

function readAvailability(result: AgentGuardV2ReadResult): string {
  switch (result.status) {
    case "not-configured":
    case "not-deployed":
      return "Unavailable — V2 is not deployed";
    case "checking":
      return "Reading BNB Smart Chain Mainnet";
    case "wrong-network":
      return `Unavailable — RPC chain ${result.actualChainId}; expected ${AGENT_GUARD_V2_VAULT_CHAIN_ID}`;
    case "rpc-unavailable":
      return "Unavailable — RPC read failed";
    case "invalid-address":
      return "Unavailable — invalid V2 address";
    case "contract-not-found":
      return "Unavailable — contract bytecode not found";
    case "ready":
      return "Read from V2 contract";
  }
}

function readAddressStatus(
  read: AgentGuardV2AddressRead<boolean> | undefined,
  address: Address | undefined,
  result: AgentGuardV2ReadResult,
  enabledLabel: string,
  disabledLabel: string,
): string {
  if (read?.status === "invalid-address") return "Unavailable — invalid address";
  if (!address) return "Enter a valid address to check";
  if (result.status !== "ready") return readAvailability(result);
  if (read?.status === "read") return read.value ? enabledLabel : disabledLabel;
  if (read?.status === "unavailable") return "Unavailable — this mapping read failed";
  return "Not read";
}

function readAmountStatus(
  read: AgentGuardV2AddressRead<bigint> | undefined,
  address: Address | undefined,
  result: AgentGuardV2ReadResult,
  zeroLabel: string,
): string {
  if (read?.status === "invalid-address") return "Unavailable — invalid address";
  if (!address) return "Enter a valid token address to check";
  if (result.status !== "ready") return readAvailability(result);
  if (read?.status === "read") {
    return read.value === BigInt(0)
      ? zeroLabel
      : `${read.value.toString()} raw token units`;
  }
  if (read?.status === "unavailable") return "Unavailable — this value could not be read";
  return "Not read";
}

function getHistoryStatusLabel(
  history: AgentGuardV2SessionHistoryResult,
): string {
  if (history.status === "ready") {
    switch (history.currentSessionStatus) {
      case "active":
        return "Active — authorization event and current read agree";
      case "expired":
        return "Expired — authorization event and current read agree";
      case "revoked":
        return "Revoked — AgentSessionRevoked event found";
      case "invalidated":
        return "Invalidated — AgentSessionInvalidated event found";
      case "unknown":
        return "Unknown — matching event evidence not found in scanned range";
    }
  }
  if (history.status === "checking") return "Loading V2 session logs";
  if (history.status === "not-configured") return "Unavailable — address not configured";
  if (history.status === "not-deployed") return "Unavailable — V2 not deployed";
  if (history.status === "invalid-address") return "Unavailable — invalid V2 address";
  if (history.status === "wrong-network") {
    return `Unavailable — RPC chain ${history.actualChainId}; expected ${AGENT_GUARD_V2_VAULT_CHAIN_ID}`;
  }
  return "Unavailable — session logs could not be read";
}

function getEventStatusDescription(event: AgentGuardV2SessionEvent): string {
  if (event.eventName === "AgentSessionAuthorized") {
    return `Authorization recorded; expires at Unix time ${event.expiresAt.toString()}.`;
  }
  if (event.eventName === "AgentSessionRevoked") {
    return event.emergency
      ? "Emergency revocation recorded."
      : "Revocation recorded.";
  }
  return `Invalidation recorded; generation ${event.invalidationGeneration.toString()}.`;
}

export type AgentGuardV2PermissionManagementViewProps = {
  result: AgentGuardV2ReadResult;
  history: AgentGuardV2SessionHistoryResult;
  isLoading: boolean;
  isRefetching: boolean;
  isHistoryLoading: boolean;
  isHistoryRefetching: boolean;
  tokenInput: string;
  recipientInput: string;
  tokenAddress?: Address;
  recipientAddress?: Address;
  onTokenInputChange: (value: string) => void;
  onRecipientInputChange: (value: string) => void;
  onRetry: () => void;
  onRetryHistory: () => void;
};

export function AgentGuardV2PermissionManagementView({
  result,
  history,
  isLoading,
  isRefetching,
  isHistoryLoading,
  isHistoryRefetching,
  tokenInput,
  recipientInput,
  tokenAddress,
  recipientAddress,
  onTokenInputChange,
  onRecipientInputChange,
  onRetry,
  onRetryHistory,
}: AgentGuardV2PermissionManagementViewProps) {
  const hasReadData = result.status === "ready";
  const agentIdStatus = !hasReadData
    ? readAvailability(result)
    : result.agentIdEligibility.status === "not-applicable"
      ? "Not checked — no agent is currently authorized"
      : result.agentIdEligibility.status === "unavailable"
        ? "Unavailable — Agent ID registry could not be verified"
        : result.agentIdEligibility.eligible
          ? `Eligible — registry balance ${result.agentIdEligibility.balance.toString()}`
          : "Not eligible — registry balance is zero";
  const sessionStatus = !hasReadData
    ? readAvailability(result)
    : result.sessionStatus === "not-authorized"
      ? "No agent authorized"
      : result.sessionStatus === "active"
        ? "Active"
        : result.sessionStatus === "expired"
          ? "Expired — transfers are blocked"
          : result.sessionStatus === "inactive"
            ? "Inactive — revocation/invalidation reason unavailable"
            : "Unavailable — inconsistent session state";
  const showRetry =
    result.status === "rpc-unavailable" ||
    result.status === "wrong-network" ||
    result.status === "contract-not-found";

  return (
    <section
      className="dashboard-card v2-permission-card"
      aria-labelledby="agentguard-v2-permission-title"
    >
      <div className="dashboard-card-top">
        <div className="dashboard-card-heading">
          <div className="dashboard-card-heading-icon">
            <ShieldCheck size={17} strokeWidth={1.7} />
          </div>
          <div>
            <p className="dashboard-card-eyebrow">Read-only policy view</p>
            <h2 id="agentguard-v2-permission-title">
              AgentGuard V2 Permission Management
            </h2>
          </div>
        </div>
        <span className="v2-permission-badge">WRITES DISABLED</span>
      </div>

      <p className="v2-permission-explanation">
        Agent ID ownership establishes identity eligibility only; it does not
        grant spending authority. The vault must separately authorize the agent
        and enforce its token, limit, recipient, and session rules.
      </p>

      <dl className="v2-permission-details" aria-live="polite">
        <div>
          <dt>Agent wallet authorization</dt>
          <dd>
            {hasReadData
              ? result.authorizedAgent.toLowerCase() ===
                "0x0000000000000000000000000000000000000000"
                ? "No agent currently authorized"
                : result.authorizedAgent
              : readAvailability(result)}
          </dd>
        </div>
        <div>
          <dt>Agent ID eligibility</dt>
          <dd>{agentIdStatus}</dd>
        </div>
        <div>
          <dt>Session state</dt>
          <dd>{sessionStatus}</dd>
        </div>
        <div>
          <dt>Session expiration (UTC)</dt>
          <dd>
            {hasReadData
              ? formatExpiration(result.permissionExpiresAt)
              : readAvailability(result)}
          </dd>
        </div>
        <div>
          <dt>Maximum session duration</dt>
          <dd>
            {hasReadData
              ? `${formatDuration(result.maxSessionDuration)} on-chain; configured maximum ${MAX_V2_SESSION_DURATION_DAYS} days`
              : `${MAX_V2_SESSION_DURATION_DAYS} days configured; on-chain value unavailable`}
          </dd>
        </div>
        <div>
          <dt>Session ID</dt>
          <dd>{hasReadData ? result.sessionId.toString() : readAvailability(result)}</dd>
        </div>
        <div>
          <dt>Revocation / invalidation status</dt>
          <dd>
            {!hasReadData
              ? readAvailability(result)
              : result.sessionId === BigInt(0)
                ? "No session recorded"
                : "Current state shown; event history is not loaded"}
          </dd>
        </div>
        <div>
          <dt>Privileged changes</dt>
          <dd>Require Safe-owner authorization; Safe integration is not verified</dd>
        </div>
      </dl>

      <div className="v2-permission-lookups">
        <label>
          Token address for policy lookup
          <input
            autoComplete="off"
            spellCheck={false}
            aria-invalid={Boolean(tokenInput.trim()) && !tokenAddress}
            value={tokenInput}
            onChange={(event) => onTokenInputChange(event.target.value)}
            placeholder="Enter a token address"
          />
          {tokenInput.trim() && !tokenAddress && (
            <span className="v2-permission-input-error">
              Enter a valid token address.
            </span>
          )}
        </label>
        <label>
          Recipient address for allowlist lookup
          <input
            autoComplete="off"
            spellCheck={false}
            aria-invalid={Boolean(recipientInput.trim()) && !recipientAddress}
            value={recipientInput}
            onChange={(event) => onRecipientInputChange(event.target.value)}
            placeholder="Enter a recipient address"
          />
          {recipientInput.trim() && !recipientAddress && (
            <span className="v2-permission-input-error">
              Enter a valid recipient address.
            </span>
          )}
        </label>
      </div>

      <dl className="v2-permission-details v2-permission-lookup-results">
        <div>
          <dt>Token allowlist</dt>
          <dd>
            {readAddressStatus(
              hasReadData ? result.tokenAllowed : undefined,
              tokenAddress,
              result,
              "Enabled",
              "Disabled — token is not allowlisted",
            )}
          </dd>
        </div>
        <div>
          <dt>Per-session token spending limit</dt>
          <dd>
            {readAmountStatus(
              hasReadData ? result.tokenMaxSpendingLimit : undefined,
              tokenAddress,
              result,
              "Not configured — zero limit",
            )}
          </dd>
        </div>
        <div>
          <dt>Actual vault debit in current session</dt>
          <dd>
            {readAmountStatus(
              hasReadData ? result.tokenSpendingUsed : undefined,
              tokenAddress,
              result,
              "0 raw token units",
            )}
          </dd>
        </div>
        <div>
          <dt>Recipient approval</dt>
          <dd>
            {readAddressStatus(
              hasReadData ? result.recipientAllowed : undefined,
              recipientAddress,
              result,
              "Approved",
              "Disabled — recipient is not allowlisted",
            )}
          </dd>
        </div>
      </dl>
      <p className="v2-permission-footnote">
        Token and recipient allowlists are mappings, not enumerable lists. These
        results apply only to the addresses entered above. Spending values are
        raw token units, not USD. Unavailable reads are not treated as disabled
        permissions.
      </p>

      <div className="v2-permission-history-note" role="note">
        Current getters expose session status and ID, but not the historical
        reason a session became inactive. The event history below identifies
        revocation versus invalidation when the relevant event is in range.
      </div>

      <section
        className="v2-session-history"
        aria-labelledby="agentguard-v2-session-history-title"
      >
        <div className="v2-session-history-heading">
          <div>
            <p className="dashboard-card-eyebrow">Read-only event logs</p>
            <h3 id="agentguard-v2-session-history-title">
              V2 Session Event History
            </h3>
          </div>
          <span className="v2-session-history-badge">LIMITED RANGE</span>
        </div>
        <p className="v2-session-history-status" aria-live="polite">
          {isHistoryLoading ? "Loading V2 session logs…" : getHistoryStatusLabel(history)}
        </p>
        {history.status === "ready" && (
          <>
            <p className="v2-session-history-range">
              Scanned blocks {history.fromBlock.toString()}–{history.toBlock.toString()}.
              {history.events.length === 0
                ? " No session events were found in this range."
                : ` ${history.events.length} session event(s) found.`}
            </p>
            {history.malformedLogCount > 0 && (
              <p className="v2-session-history-error" role="alert">
                {history.malformedLogCount} malformed session log(s) were
                ignored; this result may be incomplete.
              </p>
            )}
            {history.events.length > 0 && (
              <ol className="v2-session-history-list">
                {[...history.events].reverse().map((event) => (
                  <li
                    className="v2-session-history-event"
                    key={`${event.transactionHash}-${event.logIndex}`}
                  >
                    <strong>{event.eventName}</strong>
                    <dl>
                      <div>
                        <dt>Session ID</dt>
                        <dd>
                          {event.sessionId.toString()}
                          {event.eventName === "AgentSessionInvalidated"
                            ? " (invalidatedSessionId)"
                            : ""}
                        </dd>
                      </div>
                      <div>
                        <dt>Agent</dt>
                        <dd>{event.agentAddress}</dd>
                      </div>
                      <div>
                        <dt>Block</dt>
                        <dd>{event.blockNumber.toString()}</dd>
                      </div>
                      <div>
                        <dt>Transaction</dt>
                        <dd>{event.transactionHash}</dd>
                      </div>
                    </dl>
                    <p>{getEventStatusDescription(event)}</p>
                  </li>
                ))}
              </ol>
            )}
          </>
        )}
        {history.status === "rpc-unavailable" && (
          <p className="v2-session-history-error" role="alert">
            Session logs unavailable:{" "}
            {history.error instanceof Error
              ? history.error.message
              : "The Mainnet log query failed."}
          </p>
        )}
        {history.status === "wrong-network" && (
          <p className="v2-session-history-error" role="alert">
            The log provider reported chain {history.actualChainId}; BNB Smart
            Chain Mainnet (56) is required.
          </p>
        )}
        <p className="v2-session-history-limitation">{history.limitation}</p>
        {(history.status === "rpc-unavailable" ||
          history.status === "wrong-network") && (
          <button
            className="v2-permission-retry"
            type="button"
            disabled={isHistoryRefetching}
            onClick={onRetryHistory}
          >
            <RefreshCw
              size={13}
              className={isHistoryRefetching ? "verification-spinner" : ""}
            />
            Retry event history
          </button>
        )}
      </section>

      <div className="v2-permission-disabled-previews">
        <h3>Management controls — disabled previews</h3>
        <p>
          Privileged changes require the configured Safe owner. Session
          invalidation follows its contract rules, but no V2 transaction flow is
          enabled.
        </p>
        <div className="v2-permission-preview-fields">
          <label>
            Agent wallet
            <input disabled value="" placeholder="Preview disabled" />
          </label>
          <label>
            Session expiry
            <input disabled value="" placeholder="Maximum 90 days" />
          </label>
          <label>
            Token spending limit
            <input disabled value="" placeholder="Raw token units" />
          </label>
          <label>
            Approved recipient
            <input disabled value="" placeholder="Recipient address" />
          </label>
        </div>
        <div className="v2-permission-preview-actions">
          <button type="button" disabled>
            Preview authorization
          </button>
          <button type="button" disabled>
            Preview policy update
          </button>
          <button type="button" disabled>
            Preview revoke / invalidate
          </button>
        </div>
      </div>

      {result.status === "rpc-unavailable" && (
        <p className="v2-permission-error" role="alert">
          V2 read error:{" "}
          {result.error instanceof Error
            ? result.error.message
            : "The Mainnet read could not be completed."}
        </p>
      )}
      {result.status === "wrong-network" && (
        <p className="v2-permission-error" role="alert">
          RPC reported chain {result.actualChainId}; BNB Smart Chain Mainnet
          (56) is required.
        </p>
      )}

      {showRetry && (
        <button
          className="v2-permission-retry"
          type="button"
          disabled={isRefetching}
          onClick={onRetry}
        >
          <RefreshCw
            size={13}
            className={isRefetching ? "verification-spinner" : ""}
          />
          Retry V2 reads
        </button>
      )}
      <p className="v2-permission-status" aria-live="polite">
        {isLoading ? "Loading V2 reads…" : readAvailability(result)}
      </p>
      <p className="v2-permission-warning" role="alert">
        <AlertTriangle size={15} aria-hidden="true" />
        <span>
          V2 is not ready for real funds. All permission-management writes and
          transaction actions remain disabled.
        </span>
      </p>
    </section>
  );
}

export function AgentGuardV2PermissionManagement() {
  const [tokenInput, setTokenInput] = useState("");
  const [recipientInput, setRecipientInput] = useState("");
  const tokenAddress = getAddressInput(tokenInput);
  const recipientAddress = getAddressInput(recipientInput);
  const vault = useAgentGuardV2Read({ tokenAddress, recipientAddress });
  const history = useAgentGuardV2SessionHistory({
    currentSessionId:
      vault.result.status === "ready" ? vault.result.sessionId : undefined,
    currentStatus:
      vault.result.status === "ready" ? vault.result.sessionStatus : undefined,
  });

  return (
    <AgentGuardV2PermissionManagementView
      result={vault.result}
      history={history.result}
      isLoading={vault.isLoading}
      isRefetching={vault.isRefetching}
      isHistoryLoading={history.isLoading}
      isHistoryRefetching={history.isRefetching}
      tokenInput={tokenInput}
      recipientInput={recipientInput}
      tokenAddress={tokenAddress}
      recipientAddress={recipientAddress}
      onTokenInputChange={setTokenInput}
      onRecipientInputChange={setRecipientInput}
      onRetry={() => void vault.refetch()}
      onRetryHistory={() => void history.refetch()}
    />
  );
}
