"use client";

import {
  AlertCircle,
  Check,
  LoaderCircle,
  RefreshCw,
  Shield,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { useAccount, usePublicClient, useReadContract, useWriteContract } from "wagmi";
import { getAddress, isAddress, parseAbi, type Address, type Hash } from "viem";
import { useAgentGuardVault } from "@/hooks/use-agentguard-vault";
import {
  AGENT_GUARD_VAULT_CHAIN_ID,
  AGENT_GUARD_VAULT_CHAIN_NAME,
  agentGuardVaultAbi,
} from "@/lib/agentguard-vault";
import {
  executeVaultTokenTransaction,
  assertVaultOwnerCanRecoverTokens,
  getVaultTokenManagementRestriction,
  getVaultTokenRecoveryRestriction,
  getVaultTransactionErrorMessage,
  normalizeVaultTokenRecoveryAddress,
  normalizeVaultTokenRecipientAddress,
  parseVaultTokenRecoveryAmount,
  parseVaultTokenSpendingLimit,
  prepareVaultTokenRecovery,
  VaultTokenTransactionSubmissionGuard,
  VaultTransactionRevertedError,
} from "@/lib/vault-token-management";
import { formatRawUnitsAsTokenAmount } from "@/lib/vault-token-config";

const erc20MetadataAbi = parseAbi([
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
]);
const erc20BalanceAbi = parseAbi([
  "function balanceOf(address account) view returns (uint256)",
]);

type PendingAction =
  | {
      kind: "allowlist";
      tokenAddress: Address;
      tokenSymbol: string;
      allowed: boolean;
    }
  | {
      kind: "spending-limit";
      tokenAddress: Address;
      tokenSymbol: string;
      tokenDecimals: number;
      humanAmount: string;
      rawAmount: bigint;
    }
  | {
      kind: "withdraw-token";
      tokenAddress: Address;
      tokenSymbol: string;
      tokenDecimals: number;
      humanAmount: string;
      rawAmount: bigint;
      recipientAddress: Address;
      tokenBalance: bigint;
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

function getPendingActionLabel(action: PendingAction): string {
  if (action.kind === "withdraw-token") {
    return "Owner token recovery";
  }
  if (action.kind === "spending-limit") {
    return "Set token-specific session spending limit";
  }
  return action.allowed
    ? "Add token to vault allowlist"
    : "Remove token from vault allowlist";
}

export function ExecutionVaultTokenManager() {
  const { address: connectedAddress, chainId, isConnected } = useAccount();
  const [tokenAddressInput, setTokenAddressInput] = useState("");
  const [spendingLimitInput, setSpendingLimitInput] = useState("");
  const [recoveryRecipientInput, setRecoveryRecipientInput] = useState("");
  const [recoveryAmountInput, setRecoveryAmountInput] = useState("");
  const [pendingAction, setPendingAction] = useState<PendingAction>();
  const [transaction, setTransaction] = useState<TransactionState>({
    kind: "idle",
  });
  const [unconfirmedHash, setUnconfirmedHash] = useState<Hash>();
  const [readError, setReadError] = useState<string>();
  const [isRetryingReads, setIsRetryingReads] = useState(false);
  const submissionGuard = useRef(new VaultTokenTransactionSubmissionGuard());

  const tokenAddress = useMemo(() => {
    const trimmed = tokenAddressInput.trim();
    return isAddress(trimmed) ? getAddress(trimmed) : undefined;
  }, [tokenAddressInput]);
  const vault = useAgentGuardVault(tokenAddress);
  const publicClient = usePublicClient({ chainId: AGENT_GUARD_VAULT_CHAIN_ID });
  const { writeContractAsync, isPending: isWalletRequestPending } =
    useWriteContract();

  const canReadToken =
    Boolean(vault.address) &&
    isConnected &&
    chainId === AGENT_GUARD_VAULT_CHAIN_ID &&
    Boolean(tokenAddress);
  const tokenReadQuery = {
    enabled: canReadToken,
    retry: 1,
    refetchOnWindowFocus: false,
  };
  const tokenSymbol = useReadContract({
    address: tokenAddress,
    abi: erc20MetadataAbi,
    functionName: "symbol",
    chainId: AGENT_GUARD_VAULT_CHAIN_ID,
    query: tokenReadQuery,
  });
  const tokenDecimals = useReadContract({
    address: tokenAddress,
    abi: erc20MetadataAbi,
    functionName: "decimals",
    chainId: AGENT_GUARD_VAULT_CHAIN_ID,
    query: tokenReadQuery,
  });

  const managementRestriction = getVaultTokenManagementRestriction({
    vaultAddress: vault.address,
    connectedAddress,
    ownerAddress: vault.owner,
    chainId,
  });
  const recoveryContext = {
    vaultAddress: vault.address,
    connectedAddress,
    ownerAddress: vault.owner,
    chainId,
    vaultStatus: vault.status,
  } as const;
  const recoveryRestriction =
    getVaultTokenRecoveryRestriction(recoveryContext);
  const recoveryTokenAddress = useMemo(() => {
    if (!tokenAddress) return undefined;
    try {
      return normalizeVaultTokenRecoveryAddress(tokenAddress);
    } catch {
      return undefined;
    }
  }, [tokenAddress]);
  const canReadRecoveryBalance =
    Boolean(recoveryTokenAddress) &&
    Boolean(vault.address) &&
    !managementRestriction &&
    vault.status === "ready";
  const recoveryTokenBalance = useReadContract({
    address: recoveryTokenAddress,
    abi: erc20BalanceAbi,
    functionName: "balanceOf",
    args: vault.address ? [vault.address] : undefined,
    chainId: AGENT_GUARD_VAULT_CHAIN_ID,
    query: {
      enabled: canReadRecoveryBalance,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  });
  const isBusy =
    isWalletRequestPending ||
    transaction.kind === "wallet" ||
    transaction.kind === "receipt" ||
    transaction.kind === "refreshing";
  const fieldDisabled = !vault.address || isBusy || Boolean(unconfirmedHash);
  const tokenMetadataReady =
    typeof tokenSymbol.data === "string" &&
    tokenSymbol.data.trim().length > 0 &&
    typeof tokenDecimals.data === "number";
  const tokenStateReady =
    typeof vault.tokenAllowed === "boolean" &&
    vault.maxSpendingLimit !== undefined &&
    vault.spendingUsed !== undefined;
  const actionDisabled =
    fieldDisabled ||
    Boolean(managementRestriction) ||
    !tokenMetadataReady ||
    !tokenStateReady;

  let rawSpendingLimit: bigint | undefined;
  let spendingLimitError: string | undefined;
  if (spendingLimitInput.length > 0) {
    if (typeof tokenDecimals.data !== "number") {
      spendingLimitError = "Read the token decimals before entering a limit.";
    } else {
      try {
        rawSpendingLimit = parseVaultTokenSpendingLimit(
          spendingLimitInput,
          tokenDecimals.data,
        );
      } catch (error) {
        spendingLimitError = getVaultTransactionErrorMessage(error);
      }
    }
  }

  const tokenAddressError =
    tokenAddressInput.trim().length > 0 && !tokenAddress
      ? "Enter a valid ERC-20 token address."
      : undefined;
  const tokenReadError =
    readError ??
    vault.error?.message ??
    tokenSymbol.error?.message ??
    tokenDecimals.error?.message;
  let recoveryRecipientAddress: Address | undefined;
  let recoveryRecipientError: string | undefined;
  if (recoveryRecipientInput.trim().length > 0) {
    try {
      recoveryRecipientAddress =
        normalizeVaultTokenRecipientAddress(recoveryRecipientInput);
    } catch {
      recoveryRecipientError = "Enter a valid, non-zero recipient address.";
    }
  }

  let rawRecoveryAmount: bigint | undefined;
  let recoveryAmountError: string | undefined;
  if (recoveryAmountInput.length > 0) {
    if (typeof tokenDecimals.data !== "number") {
      recoveryAmountError = "Read the token decimals before entering an amount.";
    } else {
      try {
        rawRecoveryAmount = parseVaultTokenRecoveryAmount(
          recoveryAmountInput,
          tokenDecimals.data,
        );
      } catch (error) {
        recoveryAmountError = getVaultTransactionErrorMessage(error);
      }
    }
  }
  const recoveryBalanceError =
    rawRecoveryAmount !== undefined &&
    typeof recoveryTokenBalance.data === "bigint" &&
    rawRecoveryAmount > recoveryTokenBalance.data
      ? "The recovery amount exceeds the vault token balance."
      : undefined;
  const recoveryActionDisabled =
    fieldDisabled ||
    Boolean(recoveryRestriction) ||
    !recoveryTokenAddress ||
    !tokenMetadataReady ||
    !recoveryRecipientAddress ||
    rawRecoveryAmount === undefined ||
    typeof recoveryTokenBalance.data !== "bigint" ||
    Boolean(recoveryTokenBalance.error) ||
    Boolean(recoveryBalanceError);

  function clearTransactionPreview() {
    if (unconfirmedHash) return;
    setPendingAction(undefined);
    setTransaction({ kind: "idle" });
  }

  function stageAllowlistAction(allowed: boolean) {
    if (
      actionDisabled ||
      !tokenAddress ||
      typeof tokenSymbol.data !== "string"
    ) {
      return;
    }
    setTransaction({ kind: "idle" });
    setPendingAction({
      kind: "allowlist",
      tokenAddress,
      tokenSymbol: tokenSymbol.data,
      allowed,
    });
  }

  function stageSpendingLimitAction() {
    if (
      actionDisabled ||
      !tokenAddress ||
      typeof tokenSymbol.data !== "string" ||
      typeof tokenDecimals.data !== "number"
    ) {
      return;
    }
    if (rawSpendingLimit === undefined) {
      setTransaction({
        kind: "error",
        message: spendingLimitError ?? "Enter a valid positive token amount.",
      });
      return;
    }
    setTransaction({ kind: "idle" });
    setPendingAction({
      kind: "spending-limit",
      tokenAddress,
      tokenSymbol: tokenSymbol.data,
      tokenDecimals: tokenDecimals.data,
      humanAmount: spendingLimitInput,
      rawAmount: rawSpendingLimit,
    });
  }

  function stageTokenRecovery() {
    if (
      recoveryActionDisabled ||
      !tokenAddress ||
      typeof tokenSymbol.data !== "string" ||
      typeof tokenDecimals.data !== "number" ||
      typeof recoveryTokenBalance.data !== "bigint"
    ) {
      return;
    }

    try {
      const recovery = prepareVaultTokenRecovery({
        context: recoveryContext,
        tokenAddress,
        recipientAddress: recoveryRecipientInput,
        amount: recoveryAmountInput,
        tokenDecimals: tokenDecimals.data,
        tokenBalance: recoveryTokenBalance.data,
      });
      setTransaction({ kind: "idle" });
      setPendingAction({
        kind: "withdraw-token",
        tokenAddress: recovery.tokenAddress,
        recipientAddress: recovery.recipientAddress,
        tokenSymbol: tokenSymbol.data,
        tokenDecimals: tokenDecimals.data,
        humanAmount: recoveryAmountInput,
        rawAmount: recovery.rawAmount,
        tokenBalance: recoveryTokenBalance.data,
      });
    } catch (error) {
      setTransaction({
        kind: "error",
        message: getVaultTransactionErrorMessage(error),
      });
    }
  }

  async function refetchVaultAndRecoveryBalance() {
    const vaultResult = await vault.refetch();
    if (vaultResult.error) throw vaultResult.error;
    if (canReadRecoveryBalance) {
      const balanceResult = await recoveryTokenBalance.refetch();
      if (balanceResult.error) throw balanceResult.error;
    }
  }

  async function submitPendingAction() {
    if (
      !pendingAction ||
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

    if (!submissionGuard.current.acquire()) return;
    const action = getPendingActionLabel(pendingAction);
    let submittedHash: Hash | undefined;
    setTransaction({ kind: "wallet", action });

    try {
      const result = await executeVaultTokenTransaction({
        assertAuthorized: () => {
          if (pendingAction.kind === "withdraw-token") {
            assertVaultOwnerCanRecoverTokens(recoveryContext);
            return;
          }
          const currentRestriction = getVaultTokenManagementRestriction({
            vaultAddress: vault.address,
            connectedAddress,
            ownerAddress: vault.owner,
            chainId,
          });
          if (currentRestriction) throw new Error(currentRestriction);
        },
        write: () => {
          if (!vault.address || !connectedAddress) {
            throw new Error("Vault address or connected owner wallet is unavailable.");
          }
          if (pendingAction.kind === "allowlist") {
            return writeContractAsync({
              address: vault.address,
              abi: agentGuardVaultAbi,
              functionName: "setTokenAllowed",
              args: [pendingAction.tokenAddress, pendingAction.allowed],
              account: connectedAddress,
              chainId: AGENT_GUARD_VAULT_CHAIN_ID,
            });
          }
          if (pendingAction.kind === "withdraw-token") {
            return writeContractAsync({
              address: vault.address,
              abi: agentGuardVaultAbi,
              functionName: "withdrawToken",
              args: [
                pendingAction.tokenAddress,
                pendingAction.recipientAddress,
                pendingAction.rawAmount,
              ],
              account: connectedAddress,
              chainId: AGENT_GUARD_VAULT_CHAIN_ID,
            });
          }
          return writeContractAsync({
            address: vault.address,
            abi: agentGuardVaultAbi,
            functionName: "configureTokenSpendingLimit",
            args: [pendingAction.tokenAddress, pendingAction.rawAmount],
            account: connectedAddress,
            chainId: AGENT_GUARD_VAULT_CHAIN_ID,
          });
        },
        waitForReceipt: (hash) =>
          publicClient.waitForTransactionReceipt({ hash }),
        refetch: refetchVaultAndRecoveryBalance,
        onBeforeWrite: async () => {
          if (pendingAction.kind !== "withdraw-token") return;
          if (!vault.address || !publicClient) {
            throw new Error("Vault address or Testnet read client is unavailable.");
          }
          const currentBalance = await publicClient.readContract({
            address: pendingAction.tokenAddress,
            abi: erc20BalanceAbi,
            functionName: "balanceOf",
            args: [vault.address],
          });
          const currentRecovery = prepareVaultTokenRecovery({
            context: recoveryContext,
            tokenAddress: pendingAction.tokenAddress,
            recipientAddress: pendingAction.recipientAddress,
            amount: pendingAction.humanAmount,
            tokenDecimals: pendingAction.tokenDecimals,
            tokenBalance: currentBalance,
          });
          if (currentRecovery.rawAmount !== pendingAction.rawAmount) {
            throw new Error(
              "The recovery preview changed. Review the recovery again before continuing.",
            );
          }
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
            `The transaction was submitted but its receipt could not be confirmed. Do not retry until its status is checked. ${getVaultTransactionErrorMessage(error)}`,
        });
      } else {
        setTransaction({
          kind: "error",
          message: getVaultTransactionErrorMessage(error),
        });
      }
    } finally {
      submissionGuard.current.release();
    }
  }

  async function checkUnconfirmedReceipt() {
    if (!unconfirmedHash || !publicClient) return;
    setTransaction({
      kind: "receipt-unknown",
      action:
        transaction.kind === "receipt-unknown"
          ? transaction.action
          : "Vault token management",
      hash: unconfirmedHash,
      message: "Checking the submitted transaction receipt…",
    });
    try {
      const receipt = await publicClient.getTransactionReceipt({
        hash: unconfirmedHash,
      });
      if (receipt.status === "success") {
        const action =
          transaction.kind === "receipt-unknown"
            ? transaction.action
            : "Vault token management";
        setUnconfirmedHash(undefined);
        setPendingAction(undefined);
        setTransaction({ kind: "refreshing", action, hash: unconfirmedHash });
        try {
          await refetchVaultAndRecoveryBalance();
          setTransaction({ kind: "success", action, hash: unconfirmedHash });
        } catch (error) {
          setTransaction({
            kind: "refresh-warning",
            action,
            hash: unconfirmedHash,
            message: getVaultTransactionErrorMessage(error),
          });
        }
      } else {
        setUnconfirmedHash(undefined);
        setPendingAction(undefined);
        setTransaction({
          kind: "reverted",
          action: "Vault token management",
          hash: unconfirmedHash,
          message: "The submitted transaction reverted. No vault changes were applied.",
        });
      }
    } catch (error) {
      setTransaction({
        kind: "receipt-unknown",
        action:
          transaction.kind === "receipt-unknown"
            ? transaction.action
            : "Vault token management",
        hash: unconfirmedHash,
        message:
          `The receipt is not available yet. Writes remain disabled; check again before retrying. ${getVaultTransactionErrorMessage(error)}`,
      });
    }
  }

  async function retryReads() {
    setReadError(undefined);
    setIsRetryingReads(true);
    try {
      const vaultResult = await vault.refetch();
      if (vaultResult.error) throw vaultResult.error;
      const results = await Promise.all([
        tokenSymbol.refetch(),
        tokenDecimals.refetch(),
        ...(canReadRecoveryBalance
          ? [recoveryTokenBalance.refetch()]
          : []),
      ]);
      const failedRead = results.find((result) => result.error)?.error;
      if (failedRead) throw failedRead;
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
    ? getPendingActionLabel(pendingAction)
    : undefined;
  const transactionBusy =
    transaction.kind === "wallet" ||
    transaction.kind === "receipt" ||
    transaction.kind === "refreshing";

  return (
    <section
      className="dashboard-card vault-token-manager"
      id="vault-token-manager"
      aria-labelledby="vault-token-manager-title"
    >
      <div className="dashboard-card-top">
        <div className="dashboard-card-heading">
          <div className="dashboard-card-heading-icon">
            <Shield size={17} strokeWidth={1.7} />
          </div>
          <div>
            <p className="dashboard-card-eyebrow">Owner-controlled / BNB Testnet only</p>
            <h2 id="vault-token-manager-title">Vault token management</h2>
          </div>
        </div>
        <span className="execution-vault-tag">
          {vault.address
            ? "TESTNET / OWNER ONLY"
            : "TESTNET / ADDRESS NOT CONFIGURED"}
        </span>
      </div>

      <p className="card-description">
        Allowlisting permits this vault to transfer the token under its on-chain
        rules; it does not certify that the token is safe or trustworthy. Removing
        a token disables transfers but preserves its configured limit if later restored.
        The selected ERC-20 token is also used by the separate owner-only recovery
        action below.
      </p>

      {managementRestriction && (
        <div className="vault-token-notice" role="status">
          <AlertCircle size={15} />
          <span>{managementRestriction}</span>
        </div>
      )}
      {!managementRestriction && (
        <div className="vault-token-owner-status" role="status">
          Owner wallet confirmed: {connectedAddress}
        </div>
      )}

      <div className="vault-token-fields">
        <label className="vault-token-field">
          <span className="permission-field-label">
            ERC-20 token address (management and recovery)
          </span>
          <input
            className="permission-text-input"
            type="text"
            inputMode="text"
            autoComplete="off"
            spellCheck={false}
            placeholder="ERC-20 contract address"
            value={tokenAddressInput}
            disabled={fieldDisabled}
            aria-invalid={Boolean(tokenAddressError)}
            aria-describedby="vault-token-address-help"
            onChange={(event) => {
              setTokenAddressInput(event.target.value);
              setPendingAction(undefined);
              setTransaction({ kind: "idle" });
              setReadError(undefined);
            }}
          />
          <span
            id="vault-token-address-help"
            className={
              tokenAddressError
                ? "permission-field-error"
                : "permission-field-help"
            }
          >
            {tokenAddressError ??
              "Enter the token's ERC-20 contract address, not a wallet or vault address. Reads use BNB Smart Chain Testnet."}
          </span>
        </label>

        <div className="vault-token-metadata" aria-live="polite">
          {!tokenAddress ? (
            <p>Enter a valid token address to inspect its on-chain state.</p>
          ) : !vault.address ? (
            <p>Token reads are disabled until a vault deployment address is configured.</p>
          ) : !canReadToken ? (
            <p>Token reads are limited to a connected wallet on BNB Smart Chain Testnet.</p>
          ) : tokenReadError ? (
            <p className="permission-field-error">
              Token/vault read failed: {tokenReadError}
            </p>
          ) : tokenSymbol.data !== undefined &&
            tokenSymbol.data.trim().length === 0 ? (
            <p className="permission-field-error">
              This token returned an empty symbol; management is disabled.
            </p>
          ) : !tokenMetadataReady || !tokenStateReady ? (
            <p>Reading token metadata and vault state…</p>
          ) : typeof tokenSymbol.data === "string" &&
            typeof tokenDecimals.data === "number" &&
            typeof vault.tokenAllowed === "boolean" &&
            vault.maxSpendingLimit !== undefined &&
            vault.spendingUsed !== undefined ? (
            <>
              <div className="vault-token-state-grid">
                <div>
                  <span>Token</span>
                  <strong>{tokenSymbol.data}</strong>
                </div>
                <div>
                  <span>Token address</span>
                  <strong className="vault-token-address-value">
                    {tokenAddress}
                  </strong>
                </div>
                <div>
                  <span>Decimals</span>
                  <strong>{tokenDecimals.data}</strong>
                </div>
                <div>
                  <span>Allowlist</span>
                  <strong>
                    {vault.tokenAllowed ? "Allowed" : "Not allowed"}
                  </strong>
                </div>
                <div>
                  <span>Configured session limit</span>
                  <strong>
                    {vault.maxSpendingLimit === BigInt(0)
                      ? "Not configured"
                      : `${formatRawUnitsAsTokenAmount(
                          vault.maxSpendingLimit,
                          tokenDecimals.data,
                        )} ${tokenSymbol.data} (${vault.maxSpendingLimit.toString()} raw units)`}
                  </strong>
                </div>
                <div>
                  <span>Used this session</span>
                  <strong>
                    {formatRawUnitsAsTokenAmount(
                      vault.spendingUsed,
                      tokenDecimals.data,
                    )}{" "}
                    {tokenSymbol.data} ({vault.spendingUsed.toString()} raw units)
                  </strong>
                </div>
              </div>
              <p className="permission-field-help">
                Values use this token’s on-chain decimals. Limits are per-token raw
                units, not USD or a cross-token total.
              </p>
            </>
          ) : (
            <p>Token metadata or vault state is incomplete; management is disabled.</p>
          )}
        </div>

        <label className="vault-token-field">
          <span className="permission-field-label">
            Per-session spending limit{tokenSymbol.data ? ` (${tokenSymbol.data})` : ""}
          </span>
          <input
            className="permission-text-input"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={spendingLimitInput}
            disabled={fieldDisabled || !tokenAddress}
            aria-invalid={Boolean(spendingLimitError)}
            aria-describedby="vault-token-limit-help"
            onChange={(event) => {
              setSpendingLimitInput(event.target.value);
              setPendingAction(undefined);
              setTransaction({ kind: "idle" });
            }}
          />
          <span
            id="vault-token-limit-help"
            className={
              spendingLimitError
                ? "permission-field-error"
                : "permission-field-help"
            }
          >
            {spendingLimitError ??
              (typeof tokenDecimals.data === "number"
                ? `Exact decimal input; token supports ${tokenDecimals.data} decimal places.`
                : "Token decimals will be read from the selected ERC-20 contract.")}
          </span>
        </label>
      </div>

      <div className="vault-token-actions">
        <button
          type="button"
          className="permission-save-button"
          disabled={actionDisabled || vault.tokenAllowed === true}
          onClick={() => stageAllowlistAction(true)}
        >
          Allowlist token
        </button>
        <button
          type="button"
          className="permission-revoke-button"
          disabled={actionDisabled || vault.tokenAllowed !== true}
          onClick={() => stageAllowlistAction(false)}
        >
          Remove from allowlist
        </button>
        <button
          type="button"
          className="permission-save-button"
          disabled={actionDisabled || rawSpendingLimit === undefined}
          onClick={stageSpendingLimitAction}
        >
          Set spending limit
        </button>
      </div>

      {!managementRestriction && (
        <section
          className="vault-token-recovery"
          aria-labelledby="vault-token-recovery-title"
        >
          <h3 id="vault-token-recovery-title">Owner token recovery</h3>
          {recoveryRestriction ? (
            <div className="vault-token-notice" role="status">
              <AlertCircle size={15} />
              <span>{recoveryRestriction}</span>
            </div>
          ) : (
            <>
              <p>
                Recover ERC-20 tokens held by this vault. Recovery is owner-only,
                independent of the agent allowlist and spending limit, and does
                not support native BNB.
              </p>
              <label className="vault-token-field">
                <span className="permission-field-label">
                  Recovery recipient address
                </span>
                <input
                  className="permission-text-input"
                  type="text"
                  inputMode="text"
                  autoComplete="off"
                  spellCheck={false}
                  value={recoveryRecipientInput}
                  disabled={fieldDisabled}
                  aria-invalid={Boolean(recoveryRecipientError)}
                  aria-describedby="vault-recovery-recipient-help"
                  onChange={(event) => {
                    setRecoveryRecipientInput(event.target.value);
                    setPendingAction(undefined);
                    setTransaction({ kind: "idle" });
                  }}
                />
                <span
                  id="vault-recovery-recipient-help"
                  className={
                    recoveryRecipientError
                      ? "permission-field-error"
                      : "permission-field-help"
                  }
                >
                  {recoveryRecipientError ??
                    "Enter a valid, non-zero EVM address to receive the ERC-20 tokens."}
                </span>
              </label>

              <label className="vault-token-field">
                <span className="permission-field-label">
                  Recovery amount
                  {tokenSymbol.data ? ` (${tokenSymbol.data})` : ""}
                </span>
                <input
                  className="permission-text-input"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  value={recoveryAmountInput}
                  disabled={fieldDisabled}
                  aria-invalid={Boolean(recoveryAmountError || recoveryBalanceError)}
                  aria-describedby="vault-recovery-amount-help"
                  onChange={(event) => {
                    setRecoveryAmountInput(event.target.value);
                    setPendingAction(undefined);
                    setTransaction({ kind: "idle" });
                  }}
                />
                <span
                  id="vault-recovery-amount-help"
                  className={
                    recoveryAmountError || recoveryBalanceError
                      ? "permission-field-error"
                      : "permission-field-help"
                  }
                >
                  {recoveryAmountError ??
                    recoveryBalanceError ??
                    (typeof tokenDecimals.data === "number"
                      ? `Positive exact decimal amount; token supports ${tokenDecimals.data} decimal places.`
                      : "Token decimals must be read before entering an amount.")}
                </span>
              </label>

              <div className="vault-token-metadata" aria-live="polite">
                {!recoveryTokenAddress ? (
                  <p className="permission-field-error">
                    Select a valid, non-zero ERC-20 token address above.
                  </p>
                ) : recoveryTokenBalance.error ? (
                  <p className="permission-field-error">
                    Vault token balance read failed:{" "}
                    {recoveryTokenBalance.error.message}
                  </p>
                ) : typeof recoveryTokenBalance.data === "bigint" &&
                  typeof tokenDecimals.data === "number" &&
                  typeof tokenSymbol.data === "string" ? (
                  <p>
                    Available in vault:{" "}
                    {formatRawUnitsAsTokenAmount(
                      recoveryTokenBalance.data,
                      tokenDecimals.data,
                    )}{" "}
                    {tokenSymbol.data} ({recoveryTokenBalance.data.toString()} raw
                    units).
                  </p>
                ) : (
                  <p>
                    Vault balance is unavailable until the selected token and
                    deployed vault reads succeed.
                  </p>
                )}
              </div>

              <div className="vault-token-actions">
                <button
                  type="button"
                  className="permission-save-button"
                  disabled={recoveryActionDisabled}
                  onClick={stageTokenRecovery}
                >
                  Review token recovery
                </button>
              </div>
            </>
          )}
        </section>
      )}

      {pendingAction && (
        <div className="vault-token-preview" aria-live="polite">
          <h3>Transaction preview</h3>
          <dl>
            <div>
              <dt>Action</dt>
              <dd>{pendingActionLabel}</dd>
            </div>
            <div>
              <dt>Token</dt>
              <dd>{pendingAction.tokenSymbol}</dd>
            </div>
            <div>
              <dt>Exact token address</dt>
              <dd>{pendingAction.tokenAddress}</dd>
            </div>
            {pendingAction.kind !== "allowlist" && (
              <>
                <div>
                  <dt>Amount</dt>
                  <dd>
                    {pendingAction.humanAmount} {pendingAction.tokenSymbol}
                  </dd>
                </div>
                <div>
                  <dt>Raw ERC-20 units</dt>
                  <dd>{pendingAction.rawAmount.toString()}</dd>
                </div>
                <div>
                  <dt>Token decimals</dt>
                  <dd>{pendingAction.tokenDecimals}</dd>
                </div>
              </>
            )}
            {pendingAction.kind === "withdraw-token" && (
              <>
                <div>
                  <dt>Recipient</dt>
                  <dd>{pendingAction.recipientAddress}</dd>
                </div>
                <div>
                  <dt>Vault balance at review</dt>
                  <dd>
                    {formatRawUnitsAsTokenAmount(
                      pendingAction.tokenBalance,
                      pendingAction.tokenDecimals,
                    )}{" "}
                    {pendingAction.tokenSymbol} (
                    {pendingAction.tokenBalance.toString()} raw units)
                  </dd>
                </div>
              </>
            )}
          </dl>
          <p>
            Review this action and the token details. The wallet will request
            confirmation only after you continue.
          </p>
          <div className="vault-token-preview-actions">
            <button
              type="button"
              className="permission-save-button"
              disabled={
                Boolean(managementRestriction) ||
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
              onClick={clearTransactionPreview}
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
            <><LoaderCircle size={14} className="verification-spinner" /> Receipt confirmed; refreshing vault reads for {transaction.action}.</>
          )}
          {transaction.kind === "success" && (
            <><Check size={14} /> {transaction.action} confirmed and state refreshed. Hash: {transaction.hash}</>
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

      {unconfirmedHash && transaction.kind !== "receipt-unknown" && (
        <p className="permission-field-error">
          A submitted transaction is not yet confirmed. Further writes are disabled.
        </p>
      )}

      {(tokenReadError ||
        recoveryTokenBalance.error ||
        isRetryingReads ||
        transaction.kind === "refresh-warning") && (
        <button
          type="button"
          className="verification-retry"
          disabled={isRetryingReads || transactionBusy}
          onClick={() => void retryReads()}
        >
          <RefreshCw
            size={13}
            className={isRetryingReads ? "verification-spinner" : ""}
          />
          Retry reads
        </button>
      )}

      <p className="vault-token-footnote">
        Owner actions are separate wallet-confirmed transactions on{" "}
        {AGENT_GUARD_VAULT_CHAIN_NAME} (chain ID {AGENT_GUARD_VAULT_CHAIN_ID}). No network switching,
        automatic submission, approvals, or Mainnet writes are supported here.
      </p>
    </section>
  );
}
