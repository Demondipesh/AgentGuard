"use client";

import { AlertCircle, Check, LoaderCircle, ShieldAlert } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  useAccount,
  useConfig,
  usePublicClient,
  useWriteContract,
} from "wagmi";
import { getConnection } from "wagmi/actions";
import type { Address, Hash } from "viem";
import { useAgentGuardVault } from "@/hooks/use-agentguard-vault";
import {
  AGENT_GUARD_VAULT_CHAIN_ID,
  AGENT_GUARD_VAULT_CHAIN_NAME,
  agentGuardVaultAbi,
} from "@/lib/agentguard-vault";
import {
  assertVaultOwnerCanManageTokens,
  executeVaultTokenTransaction,
  getVaultTokenManagementRestriction,
  getVaultTransactionErrorMessage,
  VaultTransactionRevertedError,
} from "@/lib/vault-token-management";
import {
  getVaultPendingIntentRecoveryRestriction,
  getVaultPendingTransactionStorageKey,
  readVaultPendingTransaction,
  recoverVaultPendingTransactionIntent,
  type VaultPendingTransactionRecord,
} from "@/lib/vault-agent-execution";
import {
  formatSessionExpiration,
  getAuthorizationRestriction,
  getSessionTimeRemaining,
  getVaultSessionStatus,
  isValidAgentAddress,
  MAX_SESSION_DURATION_DAYS,
  normalizeAgentAddress,
  parseAuthorizationExpirationTimestamp,
  parseSessionExpirationTimestamp,
  type VaultSessionStatus,
} from "@/lib/vault-session-management";

type PendingSessionAction =
  | { kind: "configure-expiration"; expiration: bigint }
  | {
      kind: "authorize";
      agentAddress: Address;
      expiration: bigint;
      nextSessionId: bigint;
    }
  | {
      kind: "revoke";
      emergency: boolean;
      agentAddress: Address;
      sessionId: bigint;
    };

type TransactionState =
  | { kind: "idle" }
  | { kind: "wallet"; action: string }
  | { kind: "receipt"; action: string; hash: Hash }
  | { kind: "refreshing"; action: string; hash: Hash }
  | { kind: "success"; action: string; hash: Hash }
  | { kind: "refresh-warning"; action: string; hash: Hash; message: string }
  | { kind: "reverted"; action: string; hash: Hash; message: string }
  | { kind: "receipt-unknown"; action: string; hash: Hash; message: string }
  | { kind: "error"; message: string };

type PendingIntentState =
  | { key: string; record: VaultPendingTransactionRecord }
  | { key: string; error: string };

const SESSION_STATUS_LABELS: Record<VaultSessionStatus, string> = {
  "not-authorized": "No agent authorized",
  active: "Active",
  expired: "Expired — permission flag remains active",
  revoked: "Revoked",
  unknown: "Status unavailable",
};

function getSessionActionLabel(action: PendingSessionAction): string {
  if (action.kind === "configure-expiration") {
    return "Configure session expiration";
  }
  if (action.kind === "authorize") return "Authorize agent";
  return action.emergency
    ? "Emergency revoke agent authorization"
    : "Revoke agent authorization";
}

export function ExecutionVaultSessionManager() {
  const { address: connectedAddress, chainId } = useAccount();
  const [agentAddressInput, setAgentAddressInput] = useState("");
  const [expirationInput, setExpirationInput] = useState("");
  const [pendingAction, setPendingAction] = useState<PendingSessionAction>();
  const [transaction, setTransaction] = useState<TransactionState>({
    kind: "idle",
  });
  const [unconfirmedHash, setUnconfirmedHash] = useState<Hash>();
  const [isRetryingReads, setIsRetryingReads] = useState(false);
  const [readError, setReadError] = useState<string>();
  const [pendingIntent, setPendingIntent] = useState<PendingIntentState>();
  const [isRecoveringIntent, setIsRecoveringIntent] = useState(false);
  const [intentRecoveryMessage, setIntentRecoveryMessage] =
    useState<string>();
  const submissionInProgress = useRef(false);
  const intentRecoveryInProgress = useRef(false);

  const agentAddress = useMemo(() => {
    if (!isValidAgentAddress(agentAddressInput)) return undefined;
    return normalizeAgentAddress(agentAddressInput);
  }, [agentAddressInput]);
  const vault = useAgentGuardVault();
  const config = useConfig();
  const publicClient = usePublicClient({ chainId: AGENT_GUARD_VAULT_CHAIN_ID });
  const { writeContractAsync, isPending: isWalletRequestPending } =
    useWriteContract();

  const ownerRestriction = getVaultTokenManagementRestriction({
    vaultAddress: vault.address,
    connectedAddress,
    ownerAddress: vault.owner,
    chainId,
  });
  const pendingIntentStorageKey = vault.address
    ? getVaultPendingTransactionStorageKey(vault.address)
    : undefined;
  const currentPendingIntent =
    pendingIntentStorageKey && pendingIntent?.key === pendingIntentStorageKey
      ? pendingIntent
      : undefined;
  const onChainTimestamp = vault.blockTimestamp;
  const sessionStatus = getVaultSessionStatus({
    authorizedAgent: vault.authorizedAgent,
    permissionActive: vault.permissionActive,
    permissionExpiresAt: vault.permissionExpiresAt,
    onChainTimestamp,
  });
  const authorizationRestriction = getAuthorizationRestriction({
    permissionActive: vault.permissionActive,
    permissionExpiresAt: vault.permissionExpiresAt,
    onChainTimestamp,
  });
  const isBusy =
    isWalletRequestPending ||
    isRecoveringIntent ||
    transaction.kind === "wallet" ||
    transaction.kind === "receipt" ||
    transaction.kind === "refreshing";
  const fieldsDisabled =
    !vault.address ||
    isBusy ||
    isRecoveringIntent ||
    Boolean(unconfirmedHash);
  const canWrite =
    !ownerRestriction &&
    !isBusy &&
    !unconfirmedHash &&
    !isRecoveringIntent &&
    Boolean(publicClient);

  useEffect(() => {
    if (!pendingIntentStorageKey) {
      return;
    }
    const refreshPendingIntent = (event?: StorageEvent) => {
      if (
        event &&
        event.key !== pendingIntentStorageKey &&
        event.key !== null
      ) {
        return;
      }
      const result = readVaultPendingTransaction(pendingIntentStorageKey);
      if (result.kind === "pending") {
        setPendingIntent({
          key: pendingIntentStorageKey,
          record: result.record,
        });
      } else if (result.kind === "invalid") {
        setPendingIntent({
          key: pendingIntentStorageKey,
          error: result.message,
        });
      } else {
        setPendingIntent(undefined);
      }
    };
    refreshPendingIntent();
    window.addEventListener("storage", refreshPendingIntent);
    return () => window.removeEventListener("storage", refreshPendingIntent);
  }, [pendingIntentStorageKey]);

  let parsedExpiration: bigint | undefined;
  let expirationError: string | undefined;
  if (expirationInput.length > 0) {
    try {
      parsedExpiration = parseSessionExpirationTimestamp(
        expirationInput,
        onChainTimestamp,
      );
    } catch (error) {
      expirationError = getVaultTransactionErrorMessage(error);
    }
  }

  let authorizationExpirationError: string | undefined;
  try {
    parseAuthorizationExpirationTimestamp(
      expirationInput,
      onChainTimestamp,
      vault.permissionExpiresAt,
    );
  } catch (error) {
    authorizationExpirationError = getVaultTransactionErrorMessage(error);
  }

  const agentAddressError =
    agentAddressInput.trim().length > 0 && !agentAddress
      ? "Enter a valid, nonzero EVM agent address."
      : undefined;
  const sessionDataReady =
    vault.authorizedAgent !== undefined &&
    vault.permissionActive !== undefined &&
    vault.permissionExpiresAt !== undefined &&
    vault.sessionId !== undefined &&
    onChainTimestamp !== undefined;
  const expirationConfigurationRestriction =
    vault.permissionActive === true &&
    vault.permissionExpiresAt !== undefined &&
    onChainTimestamp !== undefined &&
    vault.permissionExpiresAt <= onChainTimestamp
      ? "Revoke the expired active session before configuring a new expiration."
      : undefined;

  function clearPreview() {
    if (unconfirmedHash) return;
    setPendingAction(undefined);
    setTransaction({ kind: "idle" });
  }

  function stageExpirationConfiguration() {
    if (!canWrite) return;
    if (expirationConfigurationRestriction) {
      setTransaction({
        kind: "error",
        message: expirationConfigurationRestriction,
      });
      return;
    }
    if (parsedExpiration === undefined) {
      setTransaction({
        kind: "error",
        message: expirationError ?? "Enter a future Unix timestamp in seconds.",
      });
      return;
    }
    setTransaction({ kind: "idle" });
    setPendingAction({
      kind: "configure-expiration",
      expiration: parsedExpiration,
    });
  }

  function stageAuthorization() {
    if (!canWrite) return;
    if (!agentAddress) {
      setTransaction({
        kind: "error",
        message: agentAddressError ?? "Enter a valid, nonzero agent address.",
      });
      return;
    }
    if (authorizationRestriction) {
      setTransaction({
        kind: "error",
        message: authorizationRestriction,
      });
      return;
    }
    let expiration: bigint;
    try {
      expiration = parseAuthorizationExpirationTimestamp(
        expirationInput,
        onChainTimestamp,
        vault.permissionExpiresAt,
      );
    } catch (error) {
      setTransaction({
        kind: "error",
        message: getVaultTransactionErrorMessage(error),
      });
      return;
    }
    if (
      vault.permissionExpiresAt === undefined ||
      vault.sessionId === undefined
    ) {
      setTransaction({
        kind: "error",
        message: "Read the current session state before authorizing an agent.",
      });
      return;
    }

    setTransaction({ kind: "idle" });
    setPendingAction({
      kind: "authorize",
      agentAddress,
      expiration,
      nextSessionId: vault.sessionId + BigInt(1),
    });
  }

  function stageRevocation(emergency: boolean) {
    if (!canWrite || !vault.permissionActive || !vault.authorizedAgent) return;
    setTransaction({ kind: "idle" });
    setPendingAction({
      kind: "revoke",
      emergency,
      agentAddress: vault.authorizedAgent,
      sessionId: vault.sessionId ?? BigInt(0),
    });
  }

  async function recoverPendingIntent() {
    if (
      !currentPendingIntent ||
      !("record" in currentPendingIntent) ||
      currentPendingIntent.record.kind !== "requesting" ||
      !pendingIntentStorageKey ||
      !vault.address ||
      !publicClient ||
      !canWrite ||
      intentRecoveryInProgress.current
    ) {
      return;
    }

    intentRecoveryInProgress.current = true;
    setIsRecoveringIntent(true);
    setIntentRecoveryMessage(undefined);
    try {
      if ((await publicClient.getChainId()) !== AGENT_GUARD_VAULT_CHAIN_ID) {
        throw new Error("Connect to BNB Smart Chain Testnet (chain ID 97).");
      }
      const block = await publicClient.getBlock();
      if (block.number === null) {
        throw new Error("The latest BNB Testnet block number is unavailable.");
      }
      const readAtBlock = { blockNumber: block.number };
      const [owner, permissionActive, sessionId, authorizedAgent] =
        await Promise.all([
          publicClient.readContract({
            address: vault.address,
            abi: agentGuardVaultAbi,
            functionName: "owner",
            ...readAtBlock,
          }),
          publicClient.readContract({
            address: vault.address,
            abi: agentGuardVaultAbi,
            functionName: "permissionActive",
            ...readAtBlock,
          }),
          publicClient.readContract({
            address: vault.address,
            abi: agentGuardVaultAbi,
            functionName: "sessionId",
            ...readAtBlock,
          }),
          publicClient.readContract({
            address: vault.address,
            abi: agentGuardVaultAbi,
            functionName: "authorizedAgent",
            ...readAtBlock,
          }),
        ]);
      const connection = getConnection(config);
      assertVaultOwnerCanManageTokens({
        vaultAddress: vault.address,
        connectedAddress: connection.address,
        ownerAddress: owner,
        chainId: connection.chainId,
      });
      if ((await publicClient.getChainId()) !== AGENT_GUARD_VAULT_CHAIN_ID) {
        throw new Error("The BNB Testnet RPC network changed during recovery.");
      }
      const recoveryContext = {
        chainId: AGENT_GUARD_VAULT_CHAIN_ID,
        vaultAddress: vault.address,
        authorizedAgent,
        permissionActive,
        sessionId,
      };
      const restriction = getVaultPendingIntentRecoveryRestriction(
        currentPendingIntent.record,
        recoveryContext,
      );
      if (restriction) throw new Error(restriction);

      const result = await recoverVaultPendingTransactionIntent(
        pendingIntentStorageKey,
        currentPendingIntent.record,
        recoveryContext,
        undefined,
        undefined,
        () => {
          const currentConnection = getConnection(config);
          assertVaultOwnerCanManageTokens({
            vaultAddress: vault.address,
            connectedAddress: currentConnection.address,
            ownerAddress: owner,
            chainId: currentConnection.chainId,
          });
        },
      );
      if (!result.success) throw new Error(result.message);
      setIntentRecoveryMessage(
        "The old session-bound transfer is now blocked. The intent remains recorded until a newer session is authorized.",
      );
      const updated = readVaultPendingTransaction(pendingIntentStorageKey);
      if (updated.kind === "pending") {
        setPendingIntent({
          key: pendingIntentStorageKey,
          record: updated.record,
        });
      }
    } catch (error) {
      setIntentRecoveryMessage(getVaultTransactionErrorMessage(error));
    } finally {
      intentRecoveryInProgress.current = false;
      setIsRecoveringIntent(false);
    }
  }

  async function submitPendingAction() {
    if (
      !pendingAction ||
      submissionInProgress.current ||
      intentRecoveryInProgress.current ||
      unconfirmedHash
    ) {
      return;
    }
    if (!publicClient) {
      setTransaction({
        kind: "error",
        message: "The BNB Testnet RPC client is unavailable.",
      });
      return;
    }

    submissionInProgress.current = true;
    const action = getSessionActionLabel(pendingAction);
    let submittedHash: Hash | undefined;
    setTransaction({ kind: "wallet", action });

    try {
      const result = await executeVaultTokenTransaction({
        assertAuthorized: () => {
          assertVaultOwnerCanManageTokens({
            vaultAddress: vault.address,
            connectedAddress,
            ownerAddress: vault.owner,
            chainId,
          });

          if (pendingAction.kind === "configure-expiration") {
            if (expirationConfigurationRestriction) {
              throw new Error(expirationConfigurationRestriction);
            }
            parseSessionExpirationTimestamp(
              pendingAction.expiration.toString(),
              onChainTimestamp,
            );
          } else if (pendingAction.kind === "authorize") {
            const restriction = getAuthorizationRestriction({
              permissionActive: vault.permissionActive,
              permissionExpiresAt: vault.permissionExpiresAt,
              onChainTimestamp,
            });
            if (restriction) throw new Error(restriction);
            if (!isValidAgentAddress(pendingAction.agentAddress)) {
              throw new Error("The agent address is invalid or zero.");
            }
            parseAuthorizationExpirationTimestamp(
              pendingAction.expiration.toString(),
              onChainTimestamp,
              vault.permissionExpiresAt,
            );
          } else if (!vault.permissionActive) {
            throw new Error("There is no active agent authorization to revoke.");
          }
        },
        write: () => {
          if (!vault.address || !connectedAddress) {
            throw new Error("Vault address or connected owner wallet is unavailable.");
          }
          if (pendingAction.kind === "configure-expiration") {
            return writeContractAsync({
              address: vault.address,
              abi: agentGuardVaultAbi,
              functionName: "configureSessionExpiration",
              args: [pendingAction.expiration],
              account: connectedAddress,
              chainId: AGENT_GUARD_VAULT_CHAIN_ID,
            });
          }
          if (pendingAction.kind === "authorize") {
            return writeContractAsync({
              address: vault.address,
              abi: agentGuardVaultAbi,
              functionName: "authorizeAgent",
              args: [pendingAction.agentAddress],
              account: connectedAddress,
              chainId: AGENT_GUARD_VAULT_CHAIN_ID,
            });
          }
          return writeContractAsync({
            address: vault.address,
            abi: agentGuardVaultAbi,
            functionName: pendingAction.emergency
              ? "emergencyRevokeAgent"
              : "revokeAgent",
            args: [],
            account: connectedAddress,
            chainId: AGENT_GUARD_VAULT_CHAIN_ID,
          });
        },
        waitForReceipt: (hash) =>
          publicClient.waitForTransactionReceipt({ hash }),
        refetch: async () => {
          const result = await vault.refetch();
          if (result.error) throw result.error;
        },
        onSubmitted: (hash) => {
          submittedHash = hash;
          setUnconfirmedHash(hash);
          setTransaction({ kind: "receipt", action, hash });
        },
        onReceiptConfirmed: (hash) => {
          setUnconfirmedHash(undefined);
          setTransaction({ kind: "refreshing", action, hash });
        },
      });

      setPendingAction(undefined);
      setTransaction(
        result.refreshed
          ? {
              kind: "success",
              action,
              hash: result.transactionHash,
            }
          : {
              kind: "refresh-warning",
              action,
              hash: result.transactionHash,
              message: getVaultTransactionErrorMessage(result.refreshError),
            },
      );
    } catch (error) {
      if (error instanceof VaultTransactionRevertedError) {
        setUnconfirmedHash(undefined);
        setPendingAction(undefined);
        setTransaction({
          kind: "reverted",
          action,
          hash: error.transactionHash,
          message: error.message,
        });
      } else if (submittedHash) {
        setTransaction({
          kind: "receipt-unknown",
          action,
          hash: submittedHash,
          message:
            "The transaction was submitted but its receipt could not be confirmed. Do not retry until its status is checked.",
        });
      } else {
        setTransaction({
          kind: "error",
          message: getVaultTransactionErrorMessage(error),
        });
      }
    } finally {
      submissionInProgress.current = false;
    }
  }

  async function checkUnconfirmedReceipt() {
    if (!unconfirmedHash || !publicClient) return;
    const action =
      transaction.kind === "receipt-unknown"
        ? transaction.action
        : "Vault session management";
    setTransaction({
      kind: "receipt-unknown",
      action,
      hash: unconfirmedHash,
      message: "Checking the submitted transaction receipt…",
    });
    let receipt;
    try {
      receipt = await publicClient.getTransactionReceipt({
        hash: unconfirmedHash,
      });
    } catch (error) {
      setTransaction({
        kind: "receipt-unknown",
        action,
        hash: unconfirmedHash,
        message:
          `Receipt status is not confirmed. Writes remain disabled. ${getVaultTransactionErrorMessage(error)}`,
      });
      return;
    }

    setUnconfirmedHash(undefined);
    setPendingAction(undefined);
    if (receipt.status !== "success") {
      setTransaction({
        kind: "reverted",
        action,
        hash: unconfirmedHash,
        message: "The submitted transaction reverted. No vault changes were applied.",
      });
      return;
    }

    setTransaction({ kind: "refreshing", action, hash: unconfirmedHash });
    try {
      const result = await vault.refetch();
      if (result.error) throw result.error;
      setTransaction({ kind: "success", action, hash: unconfirmedHash });
    } catch (error) {
      setTransaction({
        kind: "refresh-warning",
        action,
        hash: unconfirmedHash,
        message: getVaultTransactionErrorMessage(error),
      });
    }
  }

  async function retryReads() {
    setReadError(undefined);
    setIsRetryingReads(true);
    try {
      const result = await vault.refetch();
      if (result.error) throw result.error;
      if (transaction.kind === "refresh-warning") {
        setTransaction({
          kind: "success",
          action: transaction.action,
          hash: transaction.hash,
        });
      }
    } catch (error) {
      setReadError(getVaultTransactionErrorMessage(error));
    } finally {
      setIsRetryingReads(false);
    }
  }

  const pendingActionLabel = pendingAction
    ? getSessionActionLabel(pendingAction)
    : undefined;
  const transactionBusy =
    transaction.kind === "wallet" ||
    transaction.kind === "receipt" ||
    transaction.kind === "refreshing";
  const expirationConfigurationDisabled =
    !canWrite ||
    !sessionDataReady ||
    parsedExpiration === undefined ||
    Boolean(expirationConfigurationRestriction);
  const authorizationDisabled =
    !canWrite ||
    !sessionDataReady ||
    !agentAddress ||
    Boolean(authorizationRestriction) ||
    Boolean(authorizationExpirationError);
  const revocationDisabled =
    !canWrite ||
    !sessionDataReady ||
    vault.permissionActive !== true ||
    !vault.authorizedAgent;
  const orphanedIntent =
    currentPendingIntent &&
    "record" in currentPendingIntent &&
    currentPendingIntent.record.kind !== "submitted"
      ? currentPendingIntent.record
      : undefined;
  const orphanedIntentRestriction = orphanedIntent
    ? orphanedIntent.kind === "legacy-requesting"
      ? "This legacy request has no session ID. It cannot be safely cleared from the application."
      : getVaultPendingIntentRecoveryRestriction(orphanedIntent, {
          chainId,
          vaultAddress: vault.address,
          authorizedAgent: vault.authorizedAgent,
          permissionActive: vault.permissionActive,
          sessionId: vault.sessionId,
        })
    : undefined;
  const canRecoverIntent =
    orphanedIntent?.kind === "requesting" &&
    !orphanedIntentRestriction &&
    canWrite &&
    Boolean(pendingIntentStorageKey);

  return (
    <section
      className="dashboard-card vault-session-manager"
      id="vault-session-manager"
      aria-labelledby="vault-session-manager-title"
    >
      <div className="dashboard-card-top">
        <div className="dashboard-card-heading">
          <div className="dashboard-card-heading-icon">
            <ShieldAlert size={17} strokeWidth={1.7} />
          </div>
          <div>
            <p className="dashboard-card-eyebrow">
              Owner-controlled / {AGENT_GUARD_VAULT_CHAIN_NAME} only
            </p>
            <h2 id="vault-session-manager-title">Agent authorization &amp; sessions</h2>
          </div>
        </div>
        <span className="execution-vault-tag">
          {vault.address
            ? "TESTNET / OWNER ONLY"
            : "TESTNET / ADDRESS NOT CONFIGURED"}
        </span>
      </div>

      <p className="card-description">
        Agent ID ownership is identity verification only. It does not authorize
        spending; the vault owner must authorize this exact agent wallet.
      </p>

      {ownerRestriction ? (
        <div className="vault-token-notice" role="status">
          <AlertCircle size={15} />
          <span>{ownerRestriction}</span>
        </div>
      ) : (
        <div className="vault-token-owner-status" role="status">
          Owner wallet confirmed: {connectedAddress}
        </div>
      )}

      <div className="vault-session-state" aria-live="polite">
        <div className="vault-token-state-grid">
          <div>
            <span>Authorized agent</span>
            <strong className="vault-token-address-value">
              {vault.authorizedAgent ?? "Unavailable"}
            </strong>
          </div>
          <div>
            <span>Session state</span>
            <strong className={`vault-session-status vault-session-${sessionStatus}`}>
              {SESSION_STATUS_LABELS[sessionStatus]}
            </strong>
          </div>
          <div>
            <span>Permission active flag</span>
            <strong>
              {vault.permissionActive === undefined
                ? "Unavailable"
                : vault.permissionActive
                  ? "Active"
                  : "Inactive"}
            </strong>
          </div>
          <div>
            <span>Session ID</span>
            <strong>{vault.sessionId?.toString() ?? "Unavailable"}</strong>
          </div>
          <div>
            <span>Session expiration (UTC)</span>
            <strong>
              {vault.permissionExpiresAt === undefined
                ? "Unavailable"
                : formatSessionExpiration(vault.permissionExpiresAt)}
            </strong>
          </div>
          <div>
            <span>Remaining session time</span>
            <strong>
              {getSessionTimeRemaining(
                vault.permissionExpiresAt,
                onChainTimestamp,
              ) ?? "Unavailable"}
            </strong>
          </div>
          <div>
            <span>Latest Testnet block time (UTC)</span>
            <strong>
              {onChainTimestamp === undefined
                ? "Unavailable"
                : formatSessionExpiration(onChainTimestamp)}
            </strong>
          </div>
        </div>
        {vault.status === "read-error" && (
          <p className="permission-field-error">
            Vault/session reads failed: {vault.error?.message ?? "RPC read unavailable."}
          </p>
        )}
      </div>

      {currentPendingIntent && "error" in currentPendingIntent && (
        <div className="vault-token-notice" role="alert">
          <AlertCircle size={15} />
          <span>
            Pending transfer storage could not be verified. Recovery and agent
            transfers remain disabled: {currentPendingIntent.error}
          </span>
        </div>
      )}
      {orphanedIntent && (
        <div className="vault-token-notice" role="status">
          <AlertCircle size={15} />
          <div>
            <strong>Orphaned agent transfer intent</strong>
            {orphanedIntent.kind === "legacy-requesting" ? (
              <p>
                This older marker has no session identity. It cannot be cleared
                safely by this interface. A new vault deployment has a separate
                storage key; do not remove this marker manually.
              </p>
            ) : (
              <>
                <p>
                  Vault: {orphanedIntent.session.vaultAddress} · Chain:{" "}
                  {orphanedIntent.session.chainId} · Agent:{" "}
                  {orphanedIntent.session.agentAddress} · Session:{" "}
                  {orphanedIntent.session.sessionId.toString()}
                </p>
                <p>
                  Recovery only records that this session is no longer able to
                  execute the pending transfer. It does not submit a
                  transaction. A revoked session must be reauthorized into a
                  new session before the agent can transfer again.
                </p>
                {orphanedIntentRestriction && (
                  <p>{orphanedIntentRestriction}</p>
                )}
                {intentRecoveryMessage && <p>{intentRecoveryMessage}</p>}
                {orphanedIntent.kind === "requesting" && (
                  <button
                    type="button"
                    className="permission-revoke-button"
                    disabled={!canRecoverIntent || isRecoveringIntent}
                    onClick={() => void recoverPendingIntent()}
                  >
                    {isRecoveringIntent
                      ? "Verifying session…"
                      : "Recover orphaned intent"}
                  </button>
                )}
                {orphanedIntent.kind === "recovered" && (
                  <p>
                    Recovery is recorded. The next valid session ID must be
                    greater than this intent&apos;s session ID before a new
                    transfer can be reserved.
                  </p>
                )}
              </>
            )}
          </div>
        </div>
      )}

      <div className="vault-token-fields">
        <label className="vault-token-field">
          <span className="permission-field-label">Agent public wallet address</span>
          <input
            className="permission-text-input"
            type="text"
            autoComplete="off"
            spellCheck={false}
            value={agentAddressInput}
            disabled={fieldsDisabled}
            aria-invalid={Boolean(agentAddressError)}
            aria-describedby="vault-agent-address-help"
            onChange={(event) => {
              setAgentAddressInput(event.target.value);
              setPendingAction(undefined);
              setTransaction({ kind: "idle" });
            }}
          />
          <span
            id="vault-agent-address-help"
            className={
              agentAddressError
                ? "permission-field-error"
                : "permission-field-help"
            }
          >
            {agentAddressError ??
              "Use the agent's public EVM wallet address. Never enter a private key or seed phrase."}
          </span>
        </label>

        <label className="vault-token-field">
          <span className="permission-field-label">
            Session expiration (Unix seconds, UTC)
          </span>
          <input
            className="permission-text-input"
            type="text"
            inputMode="numeric"
            autoComplete="off"
            value={expirationInput}
            disabled={fieldsDisabled}
            aria-invalid={Boolean(expirationError)}
            aria-describedby="vault-session-expiration-help"
            onChange={(event) => {
              setExpirationInput(event.target.value);
              setPendingAction(undefined);
              setTransaction({ kind: "idle" });
            }}
          />
          <span
            id="vault-session-expiration-help"
            className={
              expirationError
                ? "permission-field-error"
                : "permission-field-help"
            }
          >
            {expirationError ??
              (onChainTimestamp === undefined
                ? `Enter a whole Unix timestamp in seconds, no more than ${MAX_SESSION_DURATION_DAYS} days after the latest BNB Testnet block time.`
                : `Enter Unix seconds later than the latest BNB Testnet block time (${onChainTimestamp.toString()}), and within ${MAX_SESSION_DURATION_DAYS} days.`)}
          </span>
        </label>
      </div>

      {expirationConfigurationRestriction && (
        <p className="permission-field-error">
          {expirationConfigurationRestriction}
        </p>
      )}
      {authorizationRestriction && (
        <p className="permission-field-help">{authorizationRestriction}</p>
      )}
      {(expirationInput.length > 0 || onChainTimestamp === undefined) &&
        authorizationExpirationError && (
          <p className="permission-field-error">
            {authorizationExpirationError}
          </p>
        )}

      <div className="vault-token-actions">
        <button
          type="button"
          className="permission-save-button"
          disabled={expirationConfigurationDisabled}
          onClick={stageExpirationConfiguration}
        >
          Configure expiration
        </button>
        <button
          type="button"
          className="permission-save-button"
          disabled={authorizationDisabled}
          onClick={stageAuthorization}
        >
          Authorize agent
        </button>
        <button
          type="button"
          className="permission-revoke-button"
          disabled={revocationDisabled}
          onClick={() => stageRevocation(false)}
        >
          Revoke agent
        </button>
        <button
          type="button"
          className="permission-revoke-button"
          disabled={revocationDisabled}
          onClick={() => stageRevocation(true)}
        >
          Emergency revoke
        </button>
      </div>

      {pendingAction && (
        <div className="vault-token-preview" aria-live="polite">
          <h3>Transaction preview</h3>
          <dl>
            <div>
              <dt>Action</dt>
              <dd>{pendingActionLabel}</dd>
            </div>
            <div>
              <dt>Network / chain ID</dt>
              <dd>
                {AGENT_GUARD_VAULT_CHAIN_NAME} / {AGENT_GUARD_VAULT_CHAIN_ID}
              </dd>
            </div>
            <div>
              <dt>Vault address</dt>
              <dd>{vault.address}</dd>
            </div>
            {(pendingAction.kind === "authorize" ||
              pendingAction.kind === "revoke") && (
              <div>
                <dt>Agent address</dt>
                <dd>{pendingAction.agentAddress}</dd>
              </div>
            )}
            {pendingAction.kind === "configure-expiration" && (
              <div>
                <dt>Expiration</dt>
                <dd>
                  {formatSessionExpiration(pendingAction.expiration)} (
                  {pendingAction.expiration.toString()} Unix seconds)
                </dd>
              </div>
            )}
            {pendingAction.kind === "authorize" && (
              <>
                <div>
                  <dt>Session expiration</dt>
                  <dd>
                    {formatSessionExpiration(pendingAction.expiration)} (
                    {pendingAction.expiration.toString()} Unix seconds)
                  </dd>
                </div>
                <div>
                  <dt>Expected session ID</dt>
                  <dd>{pendingAction.nextSessionId.toString()}</dd>
                </div>
              </>
            )}
            {pendingAction.kind === "revoke" && (
              <div>
                <dt>Current session ID</dt>
                <dd>{pendingAction.sessionId.toString()}</dd>
              </div>
            )}
          </dl>
          {pendingAction.kind === "revoke" && pendingAction.emergency && (
            <div className="vault-session-emergency-warning" role="alert">
              Emergency revocation immediately disables this agent&apos;s vault
              permission. Confirm the agent address and session before continuing.
            </div>
          )}
          {pendingAction.kind === "authorize" && (
            <p>
              Expiration must already be configured on-chain. Configuring it and
              authorizing the agent are separate wallet-confirmed transactions.
            </p>
          )}
          <div className="vault-token-preview-actions">
            <button
              type="button"
              className={
                pendingAction.kind === "revoke" && pendingAction.emergency
                  ? "permission-revoke-button"
                  : "permission-save-button"
              }
              disabled={
                Boolean(ownerRestriction) ||
                isBusy ||
                Boolean(unconfirmedHash)
              }
              onClick={() => void submitPendingAction()}
            >
              {isBusy ? "Waiting for wallet…" : "Continue to wallet confirmation"}
            </button>
            <button
              type="button"
              className="permission-cancel-button"
              disabled={isBusy || Boolean(unconfirmedHash)}
              onClick={clearPreview}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {transaction.kind !== "idle" && (
        <div
          className={`vault-token-transaction vault-token-transaction-${transaction.kind}`}
          role={transaction.kind === "error" ? "alert" : "status"}
        >
          {transaction.kind === "wallet" && (
            <><LoaderCircle size={14} className="verification-spinner" /> Review and approve in your wallet: {transaction.action}.</>
          )}
          {transaction.kind === "receipt" && (
            <>Transaction submitted for {transaction.action}; waiting for a successful Testnet receipt. Hash: {transaction.hash}</>
          )}
          {transaction.kind === "refreshing" && (
            <><LoaderCircle size={14} className="verification-spinner" /> Receipt confirmed; refreshing session state for {transaction.action}.</>
          )}
          {transaction.kind === "success" && (
            <><Check size={14} /> {transaction.action} confirmed and session state refreshed. Hash: {transaction.hash}</>
          )}
          {transaction.kind === "refresh-warning" && (
            <>Transaction confirmed for {transaction.action}, but state refresh failed: {transaction.message} Hash: {transaction.hash}</>
          )}
          {transaction.kind === "reverted" && (
            <>{transaction.message} Hash: {transaction.hash}</>
          )}
          {transaction.kind === "receipt-unknown" && (
            <>
              <span>{transaction.message} Hash: {transaction.hash}</span>
              <button
                type="button"
                className="verification-retry"
                disabled={!publicClient || isBusy}
                onClick={() => void checkUnconfirmedReceipt()}
              >
                Check receipt
              </button>
            </>
          )}
          {transaction.kind === "error" && (
            <><AlertCircle size={14} /> {transaction.message}</>
          )}
        </div>
      )}

      {readError && (
        <p className="permission-field-error" role="alert">
          Session refresh failed: {readError}
        </p>
      )}
      {(readError || isRetryingReads || transaction.kind === "refresh-warning") && (
        <button
          type="button"
          className="verification-retry"
          disabled={isRetryingReads || transactionBusy}
          onClick={() => void retryReads()}
        >
          {isRetryingReads ? "Refreshing…" : "Retry session reads"}
        </button>
      )}

      <p className="vault-token-footnote">
        Session status and remaining time use the latest BNB Testnet block timestamp,
        not the browser clock. Every owner operation requires a separate wallet
        confirmation. No network switching or Mainnet writes are supported.
      </p>
    </section>
  );
}
