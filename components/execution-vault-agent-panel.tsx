"use client";

import {
  AlertCircle,
  Check,
  LoaderCircle,
  Shield,
  Wallet,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  useAccount,
  useConnect,
  useConfig,
  usePublicClient,
  useReadContract,
  useWriteContract,
} from "wagmi";
import { getConnection } from "wagmi/actions";
import { parseAbi, type Address, type Hash } from "viem";
import { useAgentGuardVault } from "@/hooks/use-agentguard-vault";
import {
  AGENT_GUARD_VAULT_CHAIN_ID,
  AGENT_GUARD_VAULT_CHAIN_NAME,
  agentGuardVaultAbi,
} from "@/lib/agentguard-vault";
import {
  executeVaultTokenTransaction,
  getVaultTransactionErrorMessage,
  inspectVaultTransactionReceipt,
  isVaultTransactionWalletRejection,
  VaultTransactionRevertedError,
} from "@/lib/vault-token-management";
import { formatRawUnitsAsTokenAmount } from "@/lib/vault-token-config";
import {
  createVaultRequestEpoch,
  createVaultSubmissionLock,
  clearVaultPendingTransaction,
  getVaultPendingTransactionStorageKey,
  getRemainingSessionSpendingCapacity,
  getVaultAgentExecutionRestriction,
  getVaultAgentWalletIdentityRestriction,
  isVaultAgentTransferPreviewCurrent,
  isVaultAgentTransferSubmittable,
  normalizeVaultExecutionRecipientAddress,
  normalizeVaultExecutionTokenAddress,
  parseVaultAgentTransferAmount,
  readVaultPendingTransaction,
  reserveVaultPendingTransaction,
  saveVaultPendingTransaction,
  getVaultPendingIntentRecoveryRestriction,
  type VaultPendingTransactionSession,
  type VaultPendingTransactionClearTarget,
  type VaultAgentTransferPreview,
  type VaultAgentWalletIdentity,
} from "@/lib/vault-agent-execution";
import { getVaultSessionStatus } from "@/lib/vault-session-management";

const erc20DecimalsAbi = parseAbi([
  "function decimals() view returns (uint8)",
]);

type PendingTransfer = VaultAgentTransferPreview & {
  tokenAddress: Address;
  recipientAddress: Address;
  amount: bigint;
  tokenDecimals: number;
};

type TransactionState =
  | { kind: "idle" }
  | { kind: "preflight" }
  | { kind: "wallet"; hash?: Hash }
  | { kind: "receipt"; hash: Hash }
  | { kind: "refreshing"; hash: Hash }
  | { kind: "success"; hash: Hash }
  | { kind: "refresh-warning"; hash: Hash; message: string }
  | { kind: "reverted"; hash: Hash; message: string }
  | { kind: "receipt-unknown"; hash: Hash; message: string }
  | { kind: "submission-unknown"; message: string }
  | { kind: "submission-recovered"; message: string }
  | { kind: "error"; message: string };

export function ExecutionVaultAgentPanel() {
  const { address: connectedAddress, chainId, isConnected } = useAccount();
  const config = useConfig();
  const { connectors, connect, isPending: isConnectPending, error: connectError } =
    useConnect();
  const [tokenAddressInput, setTokenAddressInput] = useState("");
  const [recipientAddressInput, setRecipientAddressInput] = useState("");
  const [amountInput, setAmountInput] = useState("");
  const [pendingTransfer, setPendingTransfer] = useState<PendingTransfer>();
  const [unconfirmedHash, setUnconfirmedHash] = useState<Hash>();
  const [pendingSubmissionIntent, setPendingSubmissionIntent] = useState(false);
  const [loadedReceiptStorageKey, setLoadedReceiptStorageKey] =
    useState<string>();
  const [receiptStorageError, setReceiptStorageError] = useState<{
    key: string;
    message: string;
  }>();
  const [receiptPersistenceWarning, setReceiptPersistenceWarning] =
    useState<string>();
  const [transaction, setTransaction] = useState<TransactionState>({
    kind: "idle",
  });
  const [readError, setReadError] = useState<string>();
  const [isRetryingReads, setIsRetryingReads] = useState(false);
  const submissionLock = useRef(createVaultSubmissionLock());
  const preflightEpoch = useRef(createVaultRequestEpoch());

  const tokenAddress = useMemo(() => {
    if (!tokenAddressInput.trim()) return undefined;
    try {
      return normalizeVaultExecutionTokenAddress(tokenAddressInput);
    } catch {
      return undefined;
    }
  }, [tokenAddressInput]);
  const recipientAddress = useMemo(() => {
    if (!recipientAddressInput.trim()) return undefined;
    try {
      return normalizeVaultExecutionRecipientAddress(recipientAddressInput);
    } catch {
      return undefined;
    }
  }, [recipientAddressInput]);
  const vault = useAgentGuardVault(tokenAddress);
  const pendingTransactionStorageKey = vault.address
    ? getVaultPendingTransactionStorageKey(vault.address)
    : undefined;
  const publicClient = usePublicClient({ chainId: AGENT_GUARD_VAULT_CHAIN_ID });
  const { writeContractAsync, isPending: isWalletRequestPending } =
    useWriteContract();

  const canReadToken =
    Boolean(vault.address) &&
    isConnected &&
    chainId === AGENT_GUARD_VAULT_CHAIN_ID &&
    Boolean(tokenAddress);
  const tokenDecimals = useReadContract({
    address: tokenAddress,
    abi: erc20DecimalsAbi,
    functionName: "decimals",
    chainId: AGENT_GUARD_VAULT_CHAIN_ID,
    query: {
      enabled: canReadToken,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  });

  const walletIdentity: VaultAgentWalletIdentity = {
    accountAddress: connectedAddress,
    chainId,
    vaultAddress: vault.address,
  };
  const walletIdentityKey = [
    connectedAddress?.toLowerCase() ?? "",
    chainId ?? "",
    vault.address?.toLowerCase() ?? "",
  ].join(":");
  const observedWalletIdentity = useRef(walletIdentityKey);

  const applyStoredPendingTransaction = useCallback(
    (storageKey: string): void => {
    const stored = readVaultPendingTransaction(storageKey);
    if (stored.kind === "invalid") {
      setReceiptStorageError({ key: storageKey, message: stored.message });
      return;
    }

    setLoadedReceiptStorageKey(storageKey);
    setReceiptStorageError(undefined);
    if (stored.kind === "pending") {
      if (stored.record.kind === "submitted") {
        setUnconfirmedHash(stored.record.hash);
        setPendingSubmissionIntent(false);
        setPendingTransfer(undefined);
        setTransaction({
          kind: "receipt-unknown",
          hash: stored.record.hash,
          message:
            "A submitted transfer from an earlier page session is still awaiting receipt confirmation. Check its receipt before retrying.",
        });
      } else if (stored.record.kind === "recovered") {
        const recoveryRestriction = getVaultPendingIntentRecoveryRestriction(
          stored.record,
          {
            chainId: AGENT_GUARD_VAULT_CHAIN_ID,
            vaultAddress: vault.address,
            authorizedAgent: vault.authorizedAgent,
            permissionActive: vault.permissionActive,
            sessionId: vault.sessionId,
          },
        );
        setUnconfirmedHash(undefined);
        setPendingTransfer(undefined);
        setPendingSubmissionIntent(Boolean(recoveryRestriction));
        setTransaction(
          recoveryRestriction
            ? {
                kind: "submission-unknown",
                message: recoveryRestriction,
              }
            : {
                kind: "submission-recovered",
                message:
                  vault.sessionId !== undefined &&
                  vault.sessionId > stored.record.session.sessionId
                    ? "The previous session has been invalidated on-chain. Its pending transfer cannot execute; review a fresh transfer before continuing."
                    : "The owner revoked the session. Its pending transfer cannot execute, and reauthorization will create a new session before transfers resume.",
              },
        );
      } else {
        setUnconfirmedHash(undefined);
        setPendingSubmissionIntent(true);
        setPendingTransfer(undefined);
        const detail =
          stored.record.kind === "legacy-requesting"
            ? "This legacy intent has no session identity and cannot be safely recovered in this vault."
            : "A pending transfer intent has no transaction hash. The owner must revoke or rotate its session before recovery.";
        setTransaction({ kind: "submission-unknown", message: detail });
      }
    } else {
      setUnconfirmedHash(undefined);
      setPendingSubmissionIntent(false);
      setTransaction((current) =>
        current.kind === "submission-unknown" ||
        current.kind === "submission-recovered"
          ? { kind: "idle" }
          : current,
      );
    }
    },
    [
      vault.address,
      vault.authorizedAgent,
      vault.permissionActive,
      vault.sessionId,
    ],
  );

  useEffect(() => {
    if (!pendingTransactionStorageKey) return;
    let active = true;
    const loadPendingTransaction = () => {
      if (!active) return;
      applyStoredPendingTransaction(pendingTransactionStorageKey);
    };
    loadPendingTransaction();
    const handleStorage = (event: StorageEvent) => {
      if (
        event.key !== pendingTransactionStorageKey &&
        event.key !== null
      ) {
        return;
      }
      if (event.key === null || event.newValue === null) {
        setReceiptStorageError({
          key: pendingTransactionStorageKey,
          message:
            "The pending-transaction marker was removed in another tab. Check any tracked receipt before submitting again.",
        });
        return;
      }
      loadPendingTransaction();
    };
    window.addEventListener("storage", handleStorage);
    return () => {
      active = false;
      window.removeEventListener("storage", handleStorage);
    };
  }, [
    applyStoredPendingTransaction,
    pendingTransactionStorageKey,
    vault.authorizedAgent,
    vault.permissionActive,
    vault.sessionId,
  ]);

  const receiptStorageErrorForVault =
    pendingTransactionStorageKey &&
    receiptStorageError?.key === pendingTransactionStorageKey
      ? receiptStorageError.message
      : undefined;
  const receiptStorageReady =
    !pendingTransactionStorageKey ||
    loadedReceiptStorageKey === pendingTransactionStorageKey;

  useEffect(() => {
    if (observedWalletIdentity.current === walletIdentityKey) return;
    observedWalletIdentity.current = walletIdentityKey;
    preflightEpoch.current.invalidate();
    setPendingTransfer(undefined);
    setReadError(undefined);
    setTransaction((current) =>
      current.kind === "preflight" || current.kind === "error"
        ? { kind: "idle" }
        : current,
    );
  }, [walletIdentityKey]);

  const previewIsCurrent =
    pendingTransfer !== undefined &&
    isVaultAgentTransferPreviewCurrent(pendingTransfer, {
      connectedAddress,
      chainId,
      vaultAddress: vault.address,
      sessionId: vault.sessionId,
      tokenAddress,
      recipientAddress,
      amountInput,
    });
  const isBusy =
    isConnectPending ||
    isWalletRequestPending ||
    !receiptStorageReady ||
    pendingSubmissionIntent ||
    transaction.kind === "preflight" ||
    transaction.kind === "wallet" ||
    transaction.kind === "receipt" ||
    transaction.kind === "refreshing";
  const fieldsDisabled =
    !vault.address ||
    !receiptStorageReady ||
    Boolean(receiptStorageErrorForVault) ||
    isBusy ||
    Boolean(unconfirmedHash) ||
    pendingSubmissionIntent ||
    previewIsCurrent;
  const transferTokenAddressError =
    tokenAddressInput.trim().length > 0 && !tokenAddress
      ? "Enter a valid, nonzero ERC-20 token address."
      : undefined;
  const recipientAddressError =
    recipientAddressInput.trim().length > 0 && !recipientAddress
      ? "Enter a valid, nonzero recipient wallet address."
      : undefined;

  let rawAmount: bigint | undefined;
  let amountError: string | undefined;
  if (amountInput.length > 0) {
    if (typeof tokenDecimals.data !== "number") {
      amountError = "Read the selected token's decimals before entering an amount.";
    } else {
      try {
        rawAmount = parseVaultAgentTransferAmount(
          amountInput,
          tokenDecimals.data,
        );
      } catch (error) {
        amountError = getVaultTransactionErrorMessage(error);
      }
    }
  }

  const executionContext = {
    vaultAddress: vault.address,
    connectedAddress,
    chainId,
    authorizedAgent: vault.authorizedAgent,
    permissionActive: vault.permissionActive,
    permissionExpiresAt: vault.permissionExpiresAt,
    onChainTimestamp: vault.blockTimestamp,
    tokenAddress,
    tokenAllowed: vault.tokenAllowed,
    maxSpendingLimit: vault.maxSpendingLimit,
    spendingUsed: vault.spendingUsed,
    recipientAddress,
    amount: rawAmount,
  };
  const preflightRestriction =
    getVaultAgentExecutionRestriction(executionContext);
  const remainingCapacity = getRemainingSessionSpendingCapacity(
    vault.maxSpendingLimit,
    vault.spendingUsed,
  );
  const isAuthorizedWallet =
    Boolean(connectedAddress) &&
    Boolean(vault.authorizedAgent) &&
    connectedAddress?.toLowerCase() ===
      vault.authorizedAgent?.toLowerCase();
  const injectedConnector = connectors.find(
    (connector) => connector.id === "injected",
  );
  const sessionStateReady =
    vault.authorizedAgent !== undefined &&
    vault.permissionActive !== undefined &&
    vault.permissionExpiresAt !== undefined &&
    vault.sessionId !== undefined &&
    vault.blockTimestamp !== undefined;
  const sessionStatus = getVaultSessionStatus({
    authorizedAgent: vault.authorizedAgent,
    permissionActive: vault.permissionActive,
    permissionExpiresAt: vault.permissionExpiresAt,
    onChainTimestamp: vault.blockTimestamp,
  });
  const vaultReadUnavailableLabel =
    vault.status === "not-configured"
      ? "Not configured"
      : vault.status === "unsupported-network"
        ? "Unavailable — switch to BNB Testnet"
        : vault.status === "disconnected"
          ? "Connect wallet to read"
          : vault.status === "checking"
            ? "Reading on-chain state"
            : "Unavailable";
  const sessionStatusLabel =
    sessionStatus === "active"
      ? "Active"
      : sessionStatus === "expired"
        ? "Expired — permission flag remains active"
        : sessionStatus === "revoked"
          ? "Revoked"
          : sessionStatus === "not-authorized"
            ? "No agent authorized"
            : vaultReadUnavailableLabel;
  const isOwnerWallet =
    Boolean(connectedAddress) &&
    Boolean(vault.owner) &&
    connectedAddress?.toLowerCase() === vault.owner?.toLowerCase();

  function connectAgentWallet() {
    if (!injectedConnector) {
      setTransaction({
        kind: "error",
        message:
          "No injected EVM wallet connector is available. Use a compatible wallet and reload the page.",
      });
      return;
    }
    setTransaction({ kind: "idle" });
    connect({ connector: injectedConnector });
  }

  function assertCurrentWalletIdentity(
    expected: VaultAgentWalletIdentity,
  ): void {
    const connection = getConnection(config);
    const restriction = getVaultAgentWalletIdentityRestriction(expected, {
      accountAddress: connection.address,
      chainId: connection.chainId,
      vaultAddress: vault.address,
    });
    if (restriction) throw new Error(restriction);
  }

  async function persistSubmittedHash(
    hash: Hash,
    session: VaultPendingTransactionSession,
  ): Promise<boolean> {
    if (!pendingTransactionStorageKey) {
      setReceiptPersistenceWarning(
        "The submitted transfer has no configured vault storage key. Keep this page open and check its receipt.",
      );
      return false;
    }
    const result = await saveVaultPendingTransaction(
      pendingTransactionStorageKey,
      hash,
      session,
    );
    setReceiptPersistenceWarning(
      result.success ? undefined : result.message,
    );
    return result.success;
  }

  async function clearPersistedHash(
    target: VaultPendingTransactionClearTarget,
  ): Promise<boolean> {
    if (!pendingTransactionStorageKey) return false;
    const result = await clearVaultPendingTransaction(
      pendingTransactionStorageKey,
      target,
    );
    setReceiptPersistenceWarning(
      result.success ? undefined : result.message,
    );
    if (result.success) setReceiptStorageError(undefined);
    return result.success;
  }

  function clearPreview() {
    if (unconfirmedHash) return;
    preflightEpoch.current.invalidate();
    setPendingTransfer(undefined);
    setTransaction({ kind: "idle" });
  }

  async function readFreshTransfer(
    freshTokenAddress: Address,
    freshRecipientAddress: Address,
    humanAmount: string,
    expectedIdentity: VaultAgentWalletIdentity,
  ): Promise<PendingTransfer> {
    assertCurrentWalletIdentity(expectedIdentity);
    if (!expectedIdentity.vaultAddress || !expectedIdentity.accountAddress) {
      throw new Error("Vault address or connected agent wallet is unavailable.");
    }
    if (!publicClient) {
      throw new Error("The BNB Testnet RPC client is unavailable.");
    }
    if ((await publicClient.getChainId()) !== AGENT_GUARD_VAULT_CHAIN_ID) {
      throw new Error("The configured RPC is not connected to BNB Testnet chain ID 97.");
    }
    assertCurrentWalletIdentity(expectedIdentity);

    const block = await publicClient.getBlock();
    if (block.number === null) {
      throw new Error("The latest BNB Testnet block number is unavailable.");
    }
    const readAtBlock = { blockNumber: block.number };
    const [
      authorizedAgent,
      permissionActive,
      permissionExpiresAt,
      sessionId,
      tokenAllowed,
      maxSpendingLimit,
      spendingUsed,
      decimals,
    ] = await Promise.all([
      publicClient.readContract({
        address: expectedIdentity.vaultAddress,
        abi: agentGuardVaultAbi,
        functionName: "authorizedAgent",
        ...readAtBlock,
      }),
      publicClient.readContract({
        address: expectedIdentity.vaultAddress,
        abi: agentGuardVaultAbi,
        functionName: "permissionActive",
        ...readAtBlock,
      }),
      publicClient.readContract({
        address: expectedIdentity.vaultAddress,
        abi: agentGuardVaultAbi,
        functionName: "permissionExpiresAt",
        ...readAtBlock,
      }),
      publicClient.readContract({
        address: expectedIdentity.vaultAddress,
        abi: agentGuardVaultAbi,
        functionName: "sessionId",
        ...readAtBlock,
      }),
      publicClient.readContract({
        address: expectedIdentity.vaultAddress,
        abi: agentGuardVaultAbi,
        functionName: "tokenAllowed",
        args: [freshTokenAddress],
        ...readAtBlock,
      }),
      publicClient.readContract({
        address: expectedIdentity.vaultAddress,
        abi: agentGuardVaultAbi,
        functionName: "maxSpendingLimit",
        args: [freshTokenAddress],
        ...readAtBlock,
      }),
      publicClient.readContract({
        address: expectedIdentity.vaultAddress,
        abi: agentGuardVaultAbi,
        functionName: "spendingUsed",
        args: [freshTokenAddress],
        ...readAtBlock,
      }),
      publicClient.readContract({
        address: freshTokenAddress,
        abi: erc20DecimalsAbi,
        functionName: "decimals",
        ...readAtBlock,
      }),
    ]);
    if ((await publicClient.getChainId()) !== AGENT_GUARD_VAULT_CHAIN_ID) {
      throw new Error("The RPC network changed during preflight; expected chain ID 97.");
    }
    assertCurrentWalletIdentity(expectedIdentity);

    const amount = parseVaultAgentTransferAmount(humanAmount, decimals);
    const restriction = getVaultAgentExecutionRestriction({
      vaultAddress: expectedIdentity.vaultAddress,
      connectedAddress: expectedIdentity.accountAddress,
      chainId: expectedIdentity.chainId,
      authorizedAgent,
      permissionActive,
      permissionExpiresAt,
      onChainTimestamp: block.timestamp,
      tokenAddress: freshTokenAddress,
      tokenAllowed,
      maxSpendingLimit,
      spendingUsed,
      recipientAddress: freshRecipientAddress,
      amount,
    });
    if (restriction) throw new Error(restriction);

    return {
      accountAddress: expectedIdentity.accountAddress,
      chainId: AGENT_GUARD_VAULT_CHAIN_ID,
      vaultAddress: expectedIdentity.vaultAddress,
      sessionId,
      tokenAddress: freshTokenAddress,
      recipientAddress: freshRecipientAddress,
      amount,
      tokenDecimals: decimals,
      humanAmount,
    };
  }

  async function stageTransfer() {
    if (
      !vault.address ||
      !receiptStorageReady ||
      Boolean(receiptStorageErrorForVault) ||
      pendingSubmissionIntent ||
      Boolean(unconfirmedHash) ||
      !connectedAddress ||
      chainId !== AGENT_GUARD_VAULT_CHAIN_ID ||
      !tokenAddress ||
      !recipientAddress ||
      amountInput.trim().length === 0 ||
      isBusy ||
      unconfirmedHash
    ) {
      setTransaction({
        kind: "error",
        message:
          preflightRestriction ??
          amountError ??
          "Connect the authorized agent on BNB Testnet, then enter valid token, recipient, and amount values.",
      });
      return;
    }
    if (!submissionLock.current.tryAcquire()) return;
    const requestEpoch = preflightEpoch.current.invalidate();
    const expectedIdentity = walletIdentity;
    setTransaction({ kind: "preflight" });
    try {
      const freshTransfer = await readFreshTransfer(
        tokenAddress,
        recipientAddress,
        amountInput,
        expectedIdentity,
      );
      if (!preflightEpoch.current.isCurrent(requestEpoch)) return;
      assertCurrentWalletIdentity(expectedIdentity);
      setPendingTransfer(freshTransfer);
      setTransaction({ kind: "idle" });
    } catch (error) {
      if (preflightEpoch.current.isCurrent(requestEpoch)) {
        setTransaction({
          kind: "error",
          message: getVaultTransactionErrorMessage(error),
        });
      }
    } finally {
      submissionLock.current.release();
    }
  }

  async function submitPendingTransfer() {
    if (
      !pendingTransfer ||
      !receiptStorageReady ||
      receiptStorageErrorForVault ||
      pendingSubmissionIntent
    ) {
      return;
    }
    if (
      !isVaultAgentTransferSubmittable({
        hasPreview: true,
        previewIsCurrent,
        hasUnconfirmedTransaction:
          Boolean(unconfirmedHash) || pendingSubmissionIntent,
      }) ||
      !submissionLock.current.tryAcquire()
    ) {
      return;
    }
    if (!publicClient) {
      submissionLock.current.release();
      setTransaction({
        kind: "error",
        message: "The BNB Testnet RPC client is unavailable.",
      });
      return;
    }

    let submittedHash: Hash | undefined;
    let walletRequestStarted = false;
    let submissionIntentPersisted = false;
    let existingPendingReservation = false;
    const requestEpoch = preflightEpoch.current.current();
    const previewIdentity: VaultAgentWalletIdentity = {
      accountAddress: pendingTransfer.accountAddress,
      chainId: pendingTransfer.chainId,
      vaultAddress: pendingTransfer.vaultAddress,
    };
    setTransaction({ kind: "preflight" });
    try {
      const result = await executeVaultTokenTransaction({
        assertAuthorized: async () => {
          if (!preflightEpoch.current.isCurrent(requestEpoch)) {
            throw new Error("Wallet or transfer inputs changed. Review the transfer again.");
          }
          assertCurrentWalletIdentity(previewIdentity);
          if (
            !isVaultAgentTransferPreviewCurrent(pendingTransfer, {
              connectedAddress,
              chainId,
              vaultAddress: vault.address,
              sessionId: vault.sessionId,
              tokenAddress,
              recipientAddress,
              amountInput,
            })
          ) {
            throw new Error(
              "Transfer preview no longer matches the connected wallet, network, vault, or form inputs. Review again.",
            );
          }
          const currentTransfer = await readFreshTransfer(
            pendingTransfer.tokenAddress,
            pendingTransfer.recipientAddress,
            pendingTransfer.humanAmount,
            previewIdentity,
          );
          if (
            !preflightEpoch.current.isCurrent(requestEpoch) ||
            currentTransfer.accountAddress.toLowerCase() !==
              pendingTransfer.accountAddress.toLowerCase() ||
              currentTransfer.sessionId !== pendingTransfer.sessionId ||
            currentTransfer.amount !== pendingTransfer.amount ||
            currentTransfer.tokenDecimals !== pendingTransfer.tokenDecimals ||
            currentTransfer.vaultAddress.toLowerCase() !==
              pendingTransfer.vaultAddress.toLowerCase()
          ) {
            throw new Error(
              "On-chain preflight values changed after preview. Review the transfer again.",
            );
          }
        },
        write: () => {
          if (!preflightEpoch.current.isCurrent(requestEpoch)) {
            throw new Error("Wallet or transfer inputs changed. Review the transfer again.");
          }
          assertCurrentWalletIdentity(previewIdentity);
          if (
            !isVaultAgentTransferPreviewCurrent(pendingTransfer, {
              connectedAddress,
              chainId,
              vaultAddress: vault.address,
              sessionId: vault.sessionId,
              tokenAddress,
              recipientAddress,
              amountInput,
            })
          ) {
            throw new Error(
              "Transfer preview changed before wallet submission. Review the transfer again.",
            );
          }
          walletRequestStarted = true;
          return writeContractAsync({
            address: pendingTransfer.vaultAddress,
            abi: agentGuardVaultAbi,
            functionName: "transferToken",
            args: [
              pendingTransfer.tokenAddress,
              pendingTransfer.recipientAddress,
              pendingTransfer.amount,
              pendingTransfer.sessionId,
            ],
            account: pendingTransfer.accountAddress,
            chainId: AGENT_GUARD_VAULT_CHAIN_ID,
          });
        },
        waitForReceipt: (hash) =>
          publicClient.waitForTransactionReceipt({ hash }),
        refetch: async () => {
          const result = await vault.refetch();
          if (result.error) throw result.error;
          const decimalsResult = await tokenDecimals.refetch();
          if (decimalsResult.error) throw decimalsResult.error;
        },
        onSubmitted: async (hash) => {
          submittedHash = hash;
          setUnconfirmedHash(hash);
          setPendingSubmissionIntent(false);
          setTransaction({ kind: "receipt", hash });
          await persistSubmittedHash(hash, {
            chainId: pendingTransfer.chainId,
            vaultAddress: pendingTransfer.vaultAddress,
            agentAddress: pendingTransfer.accountAddress,
            sessionId: pendingTransfer.sessionId,
          });
        },
        onReceiptConfirmed: async (hash) => {
          if (!(await clearPersistedHash({ kind: "submitted", hash }))) {
            throw new Error(
              "The receipt was confirmed, but its persistent guard could not be cleared. Check the receipt again before retrying.",
            );
          }
          setUnconfirmedHash(undefined);
          setPendingSubmissionIntent(false);
          setTransaction({ kind: "refreshing", hash });
        },
        onBeforeWrite: async () => {
          if (!preflightEpoch.current.isCurrent(requestEpoch)) {
            throw new Error("Wallet or transfer inputs changed. Review the transfer again.");
          }
          assertCurrentWalletIdentity(previewIdentity);
          if (!pendingTransactionStorageKey) {
            throw new Error("The vault pending-transaction storage key is unavailable.");
          }
          const reservation = await reserveVaultPendingTransaction(
            pendingTransactionStorageKey,
            {
              chainId: pendingTransfer.chainId,
              vaultAddress: pendingTransfer.vaultAddress,
              agentAddress: pendingTransfer.accountAddress,
              sessionId: pendingTransfer.sessionId,
            },
          );
          if (reservation.kind !== "reserved") {
            existingPendingReservation =
              reservation.kind === "already-pending";
            if (reservation.kind === "already-pending") {
              applyStoredPendingTransaction(pendingTransactionStorageKey);
            } else if (reservation.kind === "error") {
              setReceiptStorageError({
                key: pendingTransactionStorageKey,
                message: reservation.message,
              });
            }
            throw new Error(
              reservation.kind === "busy"
                ? "Another tab is preparing a transfer. Retry only after it finishes."
                : reservation.kind === "already-pending"
                  ? "A pending transfer already exists for this vault. Check or reconcile it before submitting another."
                  : reservation.message,
            );
          }
          submissionIntentPersisted = true;
          setPendingSubmissionIntent(true);
          setTransaction({ kind: "wallet" });
        },
      });

      setPendingTransfer(undefined);
      setTransaction(
        result.refreshed
          ? { kind: "success", hash: result.transactionHash }
          : {
              kind: "refresh-warning",
              hash: result.transactionHash,
              message: getVaultTransactionErrorMessage(result.refreshError),
            },
      );
    } catch (error) {
      if (error instanceof VaultTransactionRevertedError) {
        setPendingTransfer(undefined);
        if (
          await clearPersistedHash({
            kind: "submitted",
            hash: error.transactionHash,
          })
        ) {
          setUnconfirmedHash(undefined);
          setPendingSubmissionIntent(false);
          setTransaction({
            kind: "reverted",
            hash: error.transactionHash,
            message: error.message,
          });
        } else {
          setTransaction({
            kind: "receipt-unknown",
            hash: error.transactionHash,
            message:
              "The receipt is reverted, but its persistent guard could not be cleared. Check the receipt again before retrying.",
          });
        }
      } else if (submittedHash) {
        setPendingSubmissionIntent(false);
        setTransaction({
          kind: "receipt-unknown",
          hash: submittedHash,
          message:
            "The transaction was submitted but its receipt could not be confirmed. Do not retry until its status is checked.",
        });
      } else if (existingPendingReservation) {
        return;
      } else if (submissionIntentPersisted && !walletRequestStarted) {
        if (
          await clearPersistedHash({
            kind: "requesting",
            session: {
              chainId: pendingTransfer.chainId,
              vaultAddress: pendingTransfer.vaultAddress,
              agentAddress: pendingTransfer.accountAddress,
              sessionId: pendingTransfer.sessionId,
            },
          })
        ) {
          setPendingSubmissionIntent(false);
          setTransaction({
            kind: "error",
            message: getVaultTransactionErrorMessage(error),
          });
        } else {
          setPendingSubmissionIntent(true);
          setTransaction({
            kind: "submission-unknown",
            message:
              "The wallet request was not made, but its durable marker could not be cleared. Transfers remain disabled.",
          });
        }
      } else if (
        submissionIntentPersisted &&
        walletRequestStarted &&
        isVaultTransactionWalletRejection(error)
      ) {
        if (
          await clearPersistedHash({
            kind: "requesting",
            session: {
              chainId: pendingTransfer.chainId,
              vaultAddress: pendingTransfer.vaultAddress,
              agentAddress: pendingTransfer.accountAddress,
              sessionId: pendingTransfer.sessionId,
            },
          })
        ) {
          setPendingSubmissionIntent(false);
          setTransaction({
            kind: "error",
            message: getVaultTransactionErrorMessage(error),
          });
        } else {
          setPendingSubmissionIntent(true);
          setTransaction({
            kind: "submission-unknown",
            message:
              "The wallet rejected the request, but its durable marker could not be cleared. Transfers remain disabled.",
          });
        }
      } else if (submissionIntentPersisted) {
        setPendingSubmissionIntent(true);
        setTransaction({
          kind: "submission-unknown",
          message:
            "The wallet request ended without a transaction hash and its submission status is uncertain. Do not retry; reconcile wallet activity first.",
        });
      } else if (
        walletRequestStarted ||
        preflightEpoch.current.isCurrent(requestEpoch)
      ) {
        setTransaction({
          kind: "error",
          message: getVaultTransactionErrorMessage(error),
        });
      }
    } finally {
      submissionLock.current.release();
    }
  }

  async function checkUnconfirmedReceipt() {
    if (!unconfirmedHash || !publicClient) return;
    setTransaction({
      kind: "receipt-unknown",
      hash: unconfirmedHash,
      message: "Checking the submitted transaction receipt…",
    });
    const receipt = await inspectVaultTransactionReceipt(() =>
      publicClient.getTransactionReceipt({
        hash: unconfirmedHash,
      }),
    );
    if (receipt.kind === "unknown") {
      setTransaction({
        kind: "receipt-unknown",
        hash: unconfirmedHash,
        message: `Receipt status is not confirmed. Writes remain disabled. ${getVaultTransactionErrorMessage(receipt.error)}`,
      });
      return;
    }

    if (
      !(await clearPersistedHash({
        kind: "submitted",
        hash: unconfirmedHash,
      }))
    ) {
      setTransaction({
        kind: "receipt-unknown",
        hash: unconfirmedHash,
        message:
          "The receipt is confirmed, but its persistent guard could not be cleared. Check again before submitting another transfer.",
      });
      return;
    }
    setUnconfirmedHash(undefined);
    setPendingSubmissionIntent(false);
    setPendingTransfer(undefined);
    if (receipt.status !== "success") {
      setTransaction({
        kind: "reverted",
        hash: unconfirmedHash,
        message: "The submitted transfer reverted. No token transfer was completed.",
      });
      return;
    }

    setTransaction({ kind: "refreshing", hash: unconfirmedHash });
    try {
      const result = await vault.refetch();
      if (result.error) throw result.error;
      const decimalsResult = await tokenDecimals.refetch();
      if (decimalsResult.error) throw decimalsResult.error;
      setTransaction({ kind: "success", hash: unconfirmedHash });
    } catch (error) {
      setTransaction({
        kind: "refresh-warning",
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
      const decimalsResult = await tokenDecimals.refetch();
      if (decimalsResult.error) throw decimalsResult.error;
      if (transaction.kind === "refresh-warning") {
        setTransaction({ kind: "success", hash: transaction.hash });
      }
    } catch (error) {
      setReadError(getVaultTransactionErrorMessage(error));
    } finally {
      setIsRetryingReads(false);
    }
  }

  const addressDisplay =
    connectedAddress ?? (isConnected ? "Address unavailable" : "Not connected");
  const accountRestriction =
    !vault.address
      ? "No Testnet vault address is configured; agent execution is unavailable."
      : !isConnected
        ? "Connect the agent's injected wallet to inspect on-chain permission state."
        : chainId !== AGENT_GUARD_VAULT_CHAIN_ID
          ? `Select ${AGENT_GUARD_VAULT_CHAIN_NAME} (chain ID ${AGENT_GUARD_VAULT_CHAIN_ID}) in your wallet. The app will not switch networks.`
          : !sessionStateReady
            ? "Reading the current authorized agent and session state from the vault."
            : !isAuthorizedWallet
              ? isOwnerWallet
                ? "Owner permissions alone do not authorize transfers. This wallet is not the currently authorized agent; select that agent wallet. One connected account is shared across dashboard panels."
                : "Connected wallet does not match the vault's on-chain authorized agent. Select the authorized agent wallet; one connected account is shared across dashboard panels."
              : undefined;
  const transferDisabled =
    !vault.address ||
    !receiptStorageReady ||
    Boolean(receiptStorageErrorForVault) ||
    !isConnected ||
    chainId !== AGENT_GUARD_VAULT_CHAIN_ID ||
    !connectedAddress ||
    !tokenAddress ||
    !recipientAddress ||
    amountInput.trim().length === 0 ||
    previewIsCurrent ||
    isBusy ||
    Boolean(unconfirmedHash) ||
    pendingSubmissionIntent;
  const remainingCapacityDisplay =
    remainingCapacity !== undefined &&
    typeof tokenDecimals.data === "number"
      ? `${formatRawUnitsAsTokenAmount(
          remainingCapacity,
          tokenDecimals.data,
        )} (${remainingCapacity.toString()} raw units)`
      : "Unavailable";

  return (
    <section
      className="dashboard-card vault-agent-panel"
      id="vault-agent-panel"
      aria-labelledby="vault-agent-panel-title"
    >
      <div className="dashboard-card-top">
        <div className="dashboard-card-heading">
          <div className="dashboard-card-heading-icon">
            <Shield size={17} strokeWidth={1.7} />
          </div>
          <div>
            <p className="dashboard-card-eyebrow">
              Authorized agent / {AGENT_GUARD_VAULT_CHAIN_NAME} only
            </p>
            <h2 id="vault-agent-panel-title">Agent execution</h2>
          </div>
        </div>
        <span className="execution-vault-tag">
          {vault.address
            ? "TESTNET / AGENT ONLY"
            : "TESTNET / ADDRESS NOT CONFIGURED"}
        </span>
      </div>

      <p className="card-description">
        This panel can request only the vault&apos;s ERC-20 transfer function.
        Owner configuration remains in the separate management panel; demo
        permission profiles are not used for on-chain execution. The owner
        authorizes an agent wallet; Agent ID verification on Mainnet does not
        grant permission or replace the Testnet vault&apos;s wallet checks.
      </p>

      <div className="vault-token-owner-status vault-agent-wallet-status" role="status">
        <Wallet size={14} />
        <span>Connected wallet: {addressDisplay}</span>
        {connectedAddress && (
          <span className="vault-token-address-value">{connectedAddress}</span>
        )}
      </div>

      {!isConnected && vault.address && (
        <button
          type="button"
          className="permission-save-button"
          disabled={!injectedConnector || isConnectPending}
          onClick={connectAgentWallet}
        >
          {isConnectPending ? "Waiting for wallet connection…" : "Connect agent wallet"}
        </button>
      )}
      {!isConnected && !vault.address && (
        <p className="permission-field-help">
          Agent wallet connection is unavailable until a Testnet vault address is configured.
        </p>
      )}
      {!injectedConnector && !isConnected && vault.address && (
        <p className="permission-field-help">
          No injected EVM wallet connector is available in this browser.
        </p>
      )}
      {connectError && (
        <p className="permission-field-error" role="alert">
          Wallet connection failed: {getVaultTransactionErrorMessage(connectError)}
        </p>
      )}
      {receiptStorageErrorForVault && (
        <p className="permission-field-error" role="alert">
          {receiptStorageErrorForVault}
        </p>
      )}
      {receiptPersistenceWarning && (
        <p className="permission-field-error" role="alert">
          {receiptPersistenceWarning}
        </p>
      )}

      {accountRestriction && (
        <div className="vault-token-notice" role="status">
          <AlertCircle size={15} />
          <span>{accountRestriction}</span>
        </div>
      )}
      {!accountRestriction && (
        <div className="vault-token-owner-status" role="status">
          Connected address matches the on-chain authorized agent.
        </div>
      )}
      {vault.address &&
        isConnected &&
        chainId === AGENT_GUARD_VAULT_CHAIN_ID &&
        tokenAddress &&
        preflightRestriction && (
          <div className="vault-token-notice" role="status">
            <AlertCircle size={15} />
            <span>Current on-chain preflight: {preflightRestriction}</span>
          </div>
        )}

      <div className="vault-token-state-grid vault-agent-session-grid" aria-live="polite">
        <div>
          <span>Authorized agent (on-chain)</span>
          <strong className="vault-token-address-value">
            {sessionStatus === "not-authorized"
              ? "No agent authorized"
              : vault.authorizedAgent ?? vaultReadUnavailableLabel}
          </strong>
        </div>
        <div>
          <span>Permission state</span>
          <strong>{sessionStatusLabel}</strong>
        </div>
        <div>
          <span>Session expiration</span>
          <strong>
            {vault.permissionExpiresAt?.toString() ??
              vaultReadUnavailableLabel}
            {vault.blockTimestamp !== undefined &&
            vault.permissionExpiresAt !== undefined
              ? vault.permissionExpiresAt <= vault.blockTimestamp
                ? " · Expired"
                : " · Not expired"
              : ""}
          </strong>
        </div>
        <div>
          <span>Current session</span>
          <strong>
            {vault.sessionId?.toString() ?? vaultReadUnavailableLabel}
          </strong>
        </div>
        <div>
          <span>Remaining selected-token capacity</span>
          <strong>{remainingCapacityDisplay}</strong>
        </div>
      </div>

      {vault.status === "read-error" && (
        <p className="permission-field-error" role="alert">
          Vault state read failed: {vault.error?.message ?? "RPC read unavailable."}
        </p>
      )}
      {tokenDecimals.error && (
        <p className="permission-field-error" role="alert">
          Token decimals read failed: {tokenDecimals.error.message}
        </p>
      )}
      {vault.address &&
        isConnected &&
        chainId === AGENT_GUARD_VAULT_CHAIN_ID &&
        tokenAddress && (
          <button
            type="button"
            className="verification-retry"
            disabled={vault.isRefetching || isRetryingReads || isBusy}
            onClick={() => void retryReads()}
          >
            Refresh on-chain preflight reads
          </button>
        )}

      <div className="vault-token-fields">
        <label className="vault-token-field">
          <span className="permission-field-label">ERC-20 token address</span>
          <input
            className="permission-text-input"
            type="text"
            autoComplete="off"
            spellCheck={false}
            placeholder="ERC-20 contract address"
            value={tokenAddressInput}
            disabled={fieldsDisabled}
            aria-invalid={Boolean(transferTokenAddressError)}
            onChange={(event) => {
              preflightEpoch.current.invalidate();
              setTokenAddressInput(event.target.value);
              setPendingTransfer(undefined);
              setTransaction({ kind: "idle" });
              setReadError(undefined);
            }}
          />
          <span className="permission-field-help">
            Enter the token&apos;s ERC-20 contract address, not a wallet or vault
            address.
          </span>
          {transferTokenAddressError && (
            <span className="permission-field-error">
              {transferTokenAddressError}
            </span>
          )}
          {tokenAddress && typeof tokenDecimals.data === "number" && (
            <span className="permission-field-help">
              On-chain decimals: {tokenDecimals.data}
            </span>
          )}
        </label>

        <label className="vault-token-field">
          <span className="permission-field-label">Recipient wallet address</span>
          <input
            className="permission-text-input"
            type="text"
            autoComplete="off"
            spellCheck={false}
            value={recipientAddressInput}
            disabled={fieldsDisabled}
            aria-invalid={Boolean(recipientAddressError)}
            onChange={(event) => {
              preflightEpoch.current.invalidate();
              setRecipientAddressInput(event.target.value);
              setPendingTransfer(undefined);
              setTransaction({ kind: "idle" });
            }}
          />
          {recipientAddressError && (
            <span className="permission-field-error">
              {recipientAddressError}
            </span>
          )}
        </label>

        <label className="vault-token-field">
          <span className="permission-field-label">Transfer amount</span>
          <input
            className="permission-text-input"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={amountInput}
            disabled={fieldsDisabled || !tokenAddress}
            aria-invalid={Boolean(amountError)}
            onChange={(event) => {
              preflightEpoch.current.invalidate();
              setAmountInput(event.target.value);
              setPendingTransfer(undefined);
              setTransaction({ kind: "idle" });
            }}
          />
          <span
            className={
              amountError
                ? "permission-field-error"
                : "permission-field-help"
            }
          >
            {amountError ??
              (typeof tokenDecimals.data === "number"
                ? `Exact decimal input; amounts use ${tokenDecimals.data} on-chain decimals.`
                : "Amount entry is enabled after token decimals are read.")}
          </span>
        </label>
      </div>

      <div className="vault-token-actions">
        <button
          type="button"
          className="permission-save-button"
          disabled={transferDisabled}
          onClick={stageTransfer}
        >
          Review transfer
        </button>
      </div>

      {pendingTransfer && previewIsCurrent && (
        <div className="vault-token-preview" aria-live="polite">
          <h3>Agent transfer preview</h3>
          <dl>
            <div>
              <dt>Action</dt>
              <dd>
                transferToken(address token, address recipient, uint256 amount,
                uint256 expectedSessionId)
              </dd>
            </div>
            <div>
              <dt>Network / chain ID</dt>
              <dd>
                {AGENT_GUARD_VAULT_CHAIN_NAME} / {AGENT_GUARD_VAULT_CHAIN_ID}
              </dd>
            </div>
            <div>
              <dt>Vault address</dt>
              <dd>{pendingTransfer.vaultAddress}</dd>
            </div>
            <div>
              <dt>Agent wallet</dt>
              <dd>{pendingTransfer.accountAddress}</dd>
            </div>
            <div>
              <dt>Expected session ID</dt>
              <dd>{pendingTransfer.sessionId.toString()}</dd>
            </div>
            <div>
              <dt>Token address</dt>
              <dd>{pendingTransfer.tokenAddress}</dd>
            </div>
            <div>
              <dt>Recipient</dt>
              <dd>{pendingTransfer.recipientAddress}</dd>
            </div>
            <div>
              <dt>Transfer amount</dt>
              <dd>{pendingTransfer.humanAmount}</dd>
            </div>
            <div>
              <dt>Token decimals</dt>
              <dd>{pendingTransfer.tokenDecimals}</dd>
            </div>
            <div>
              <dt>Raw ERC-20 units</dt>
              <dd>{pendingTransfer.amount.toString()}</dd>
            </div>
          </dl>
          <p>
            The contract enforces the currently authorized agent, matching
            session ID, active non-expired session, owner allowlist, and
            cumulative per-token session limit. This frontend preflight is not
            authorization; the contract is the final enforcement boundary.
            Continue only if these exact transaction details are correct.
          </p>
          <div className="vault-token-preview-actions">
            <button
              type="button"
              className="permission-save-button"
              disabled={isBusy || Boolean(unconfirmedHash)}
              onClick={() => void submitPendingTransfer()}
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
            <>
              <LoaderCircle size={14} className="verification-spinner" />
              Approve the exact transfer in your connected wallet.
            </>
          )}
          {transaction.kind === "preflight" && (
            <>
              <LoaderCircle size={14} className="verification-spinner" />
              Reading current Testnet permission, token policy, and spending state.
            </>
          )}
          {transaction.kind === "receipt" && (
            <>Transfer submitted; waiting for a successful Testnet receipt. Hash: {transaction.hash}</>
          )}
          {transaction.kind === "refreshing" && (
            <>
              <LoaderCircle size={14} className="verification-spinner" />
              Receipt confirmed; refreshing session spending reads.
            </>
          )}
          {transaction.kind === "success" && (
            <>
              <Check size={14} />
              Transfer confirmed and session reads refreshed. Hash: {transaction.hash}
            </>
          )}
          {transaction.kind === "refresh-warning" && (
            <>
              Transfer confirmed, but on-chain reads could not be refreshed:{" "}
              {transaction.message} Hash: {transaction.hash}
            </>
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
          {transaction.kind === "submission-unknown" && (
            <span>{transaction.message}</span>
          )}
          {transaction.kind === "error" && (
            <>
              <AlertCircle size={14} />
              {transaction.message}
            </>
          )}
        </div>
      )}

      {readError && (
        <p className="permission-field-error" role="alert">
          On-chain read refresh failed: {readError}
        </p>
      )}
      {(readError || isRetryingReads || transaction.kind === "refresh-warning") && (
        <button
          type="button"
          className="verification-retry"
          disabled={isRetryingReads || isBusy}
          onClick={() => void retryReads()}
        >
          {isRetryingReads ? "Refreshing…" : "Retry on-chain reads"}
        </button>
      )}

      <p className="vault-token-footnote">
        This is a Testnet-only agent interface. It cannot change owner settings,
        submit approvals, or call arbitrary contracts. UI preflight is advisory;
        the deployed vault remains the enforcement boundary. No Mainnet writes
        or automatic transactions are supported. The agent uses the app&apos;s
        currently connected injected-wallet account; only one account is active
        across the dashboard at a time.
      </p>
    </section>
  );
}
