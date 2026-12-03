import { getAddress, isAddress, isHash, type Address, type Hash } from "viem";
import { AGENT_GUARD_VAULT_CHAIN_ID } from "./agentguard-vault";
import { parseTokenAmountToRawUnits } from "./vault-token-config";

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";
const MAX_UINT256 = (BigInt(1) << BigInt(256)) - BigInt(1);

export type VaultAgentExecutionContext = {
  vaultAddress: Address | undefined;
  connectedAddress: Address | undefined;
  chainId: number | undefined;
  authorizedAgent: Address | undefined;
  permissionActive: boolean | undefined;
  permissionExpiresAt: bigint | undefined;
  onChainTimestamp: bigint | undefined;
  tokenAddress: Address | undefined;
  tokenAllowed: boolean | undefined;
  maxSpendingLimit: bigint | undefined;
  spendingUsed: bigint | undefined;
  recipientAddress: Address | undefined;
  amount: bigint | undefined;
};

export type VaultAgentWalletIdentity = {
  accountAddress: Address | undefined;
  chainId: number | undefined;
  vaultAddress: Address | undefined;
};

export type VaultAgentTransferPreview = VaultAgentWalletIdentity & {
  accountAddress: Address;
  chainId: number;
  vaultAddress: Address;
  sessionId: bigint;
  tokenAddress: Address;
  recipientAddress: Address;
  humanAmount: string;
};

export type CurrentVaultAgentTransfer = {
  connectedAddress: Address | undefined;
  chainId: number | undefined;
  vaultAddress: Address | undefined;
  sessionId: bigint | undefined;
  tokenAddress: Address | undefined;
  recipientAddress: Address | undefined;
  amountInput: string;
};

export function getVaultAgentWalletIdentityRestriction(
  expected: VaultAgentWalletIdentity,
  current: VaultAgentWalletIdentity,
): string | undefined {
  if (!expected.accountAddress || !current.accountAddress) {
    return "The connected wallet is no longer available.";
  }
  if (
    expected.accountAddress.toLowerCase() !==
    current.accountAddress.toLowerCase()
  ) {
    return "The connected wallet changed. Run preflight again.";
  }
  if (
    expected.chainId !== AGENT_GUARD_VAULT_CHAIN_ID ||
    current.chainId !== AGENT_GUARD_VAULT_CHAIN_ID
  ) {
    return "The wallet network changed. Reconnect to BNB Testnet (chain ID 97).";
  }
  if (
    !expected.vaultAddress ||
    !current.vaultAddress ||
    expected.vaultAddress.toLowerCase() !==
      current.vaultAddress.toLowerCase()
  ) {
    return "The configured vault destination changed. Run preflight again.";
  }
  return undefined;
}

export function isVaultAgentTransferPreviewCurrent(
  preview: VaultAgentTransferPreview,
  current: CurrentVaultAgentTransfer,
): boolean {
  if (
    getVaultAgentWalletIdentityRestriction(
      {
        accountAddress: preview.accountAddress,
        chainId: preview.chainId,
        vaultAddress: preview.vaultAddress,
      },
      {
        accountAddress: current.connectedAddress,
        chainId: current.chainId,
        vaultAddress: current.vaultAddress,
      },
    )
  ) {
    return false;
  }
  return (
    preview.tokenAddress.toLowerCase() ===
      current.tokenAddress?.toLowerCase() &&
    preview.recipientAddress.toLowerCase() ===
      current.recipientAddress?.toLowerCase() &&
    preview.humanAmount === current.amountInput &&
    preview.sessionId === current.sessionId
  );
}

export function isVaultAgentTransferSubmittable({
  hasPreview,
  previewIsCurrent,
  hasUnconfirmedTransaction,
}: {
  hasPreview: boolean;
  previewIsCurrent: boolean;
  hasUnconfirmedTransaction: boolean;
}): boolean {
  return hasPreview && previewIsCurrent && !hasUnconfirmedTransaction;
}

export type VaultPendingTransactionStorage = Pick<
  Storage,
  "getItem" | "setItem" | "removeItem"
>;

export type VaultPendingTransactionSession = {
  chainId: number;
  vaultAddress: Address;
  agentAddress: Address;
  sessionId: bigint;
};

export type VaultPendingTransactionRecord =
  | { kind: "legacy-requesting" }
  | {
      kind: "requesting" | "recovered";
      session: VaultPendingTransactionSession;
    }
  | {
      kind: "submitted";
      hash: Hash;
      session?: VaultPendingTransactionSession;
    };

export type VaultPendingTransactionReadResult =
  | { kind: "empty" }
  | { kind: "pending"; record: VaultPendingTransactionRecord }
  | { kind: "invalid"; message: string };

export type VaultPendingTransactionStorageResult =
  | { success: true }
  | { success: false; message: string };

export type VaultPendingTransactionClearTarget =
  | {
      kind: "requesting";
      session: VaultPendingTransactionSession;
    }
  | { kind: "submitted"; hash: Hash };

export type VaultPendingIntentRecoveryContext = {
  chainId: number | undefined;
  vaultAddress: Address | undefined;
  authorizedAgent: Address | undefined;
  permissionActive: boolean | undefined;
  sessionId: bigint | undefined;
};

export type VaultPendingTransactionReservation =
  | { kind: "reserved" }
  | { kind: "already-pending" }
  | { kind: "busy" }
  | { kind: "error"; message: string };

export type VaultPendingTransactionLockRunner = <T>(
  lockName: string,
  operation: () => Promise<T>,
) => Promise<T | undefined>;

export function getVaultPendingTransactionStorageKey(
  vaultAddress: Address,
): string {
  return `agentguard:pending-transfer:${AGENT_GUARD_VAULT_CHAIN_ID}:${vaultAddress.toLowerCase()}`;
}

function getVaultPendingTransactionScope(
  storageKey: string,
): { chainId: number; vaultAddress: Address } | undefined {
  const prefix = `agentguard:pending-transfer:${AGENT_GUARD_VAULT_CHAIN_ID}:`;
  const address = storageKey.startsWith(prefix)
    ? storageKey.slice(prefix.length)
    : undefined;
  if (!address || !isAddress(address)) return undefined;
  return {
    chainId: AGENT_GUARD_VAULT_CHAIN_ID,
    vaultAddress: getAddress(address),
  };
}

function isValidPendingSession(
  session: VaultPendingTransactionSession,
  storageKey: string,
): boolean {
  const scope = getVaultPendingTransactionScope(storageKey);
  return Boolean(
    scope &&
      session.chainId === scope.chainId &&
      session.vaultAddress.toLowerCase() ===
        scope.vaultAddress.toLowerCase() &&
      isAddress(session.agentAddress) &&
      session.agentAddress.toLowerCase() !== ZERO_ADDRESS &&
      session.sessionId > BigInt(0) &&
      session.sessionId <= MAX_UINT256,
  );
}

function samePendingSession(
  left: VaultPendingTransactionSession,
  right: VaultPendingTransactionSession,
): boolean {
  return (
    left.chainId === right.chainId &&
    left.vaultAddress.toLowerCase() === right.vaultAddress.toLowerCase() &&
    left.agentAddress.toLowerCase() === right.agentAddress.toLowerCase() &&
    left.sessionId === right.sessionId
  );
}

function serializeVaultPendingTransaction(
  record: VaultPendingTransactionRecord,
): string {
  if (record.kind === "legacy-requesting") {
    throw new TypeError("Legacy pending intents cannot be written.");
  }
  return JSON.stringify({
    version: 2,
    kind: record.kind,
    ...(record.kind === "submitted" ? { hash: record.hash } : {}),
    chainId: record.session?.chainId,
    vaultAddress: record.session?.vaultAddress,
    agentAddress: record.session?.agentAddress,
    sessionId: record.session?.sessionId.toString(),
  });
}

function getVaultPendingTransactionStorage(
  storage?: VaultPendingTransactionStorage,
): VaultPendingTransactionStorage {
  if (storage) return storage;
  if (typeof window === "undefined") {
    throw new Error("Browser storage is unavailable outside the browser.");
  }
  return window.localStorage;
}

function readPendingSession(
  record: {
    chainId?: unknown;
    vaultAddress?: unknown;
    agentAddress?: unknown;
    sessionId?: unknown;
  },
  storageKey: string,
): VaultPendingTransactionSession | undefined {
  const scope = getVaultPendingTransactionScope(storageKey);
  if (
    !scope ||
    record.chainId !== scope.chainId ||
    typeof record.vaultAddress !== "string" ||
    !isAddress(record.vaultAddress) ||
    record.vaultAddress.toLowerCase() !== scope.vaultAddress.toLowerCase() ||
    typeof record.agentAddress !== "string" ||
    !isAddress(record.agentAddress) ||
    record.agentAddress.toLowerCase() === ZERO_ADDRESS ||
    typeof record.sessionId !== "string" ||
    !/^[1-9]\d*$/.test(record.sessionId)
  ) {
    return undefined;
  }
  const sessionId = BigInt(record.sessionId);
  if (sessionId > MAX_UINT256) return undefined;
  return {
    chainId: scope.chainId,
    vaultAddress: scope.vaultAddress,
    agentAddress: getAddress(record.agentAddress),
    sessionId,
  };
}

export function readVaultPendingTransaction(
  storageKey: string,
  storage?: VaultPendingTransactionStorage,
): VaultPendingTransactionReadResult {
  try {
    const stored = getVaultPendingTransactionStorage(storage).getItem(
      storageKey,
    );
    if (stored === null) return { kind: "empty" };
    if (isHash(stored)) {
      return {
        kind: "pending",
        record: { kind: "submitted", hash: stored },
      };
    }
    const record = JSON.parse(stored) as {
      version?: unknown;
      kind?: unknown;
      hash?: unknown;
      chainId?: unknown;
      vaultAddress?: unknown;
      agentAddress?: unknown;
      sessionId?: unknown;
    };
    if (record.version === 1 && record.kind === "requesting") {
      return {
        kind: "pending",
        record: { kind: "legacy-requesting" },
      };
    }
    if (
      (record.version === 1 || record.version === 2) &&
      record.kind === "submitted" &&
      typeof record.hash === "string" &&
      isHash(record.hash)
    ) {
      const session =
        record.version === 2
          ? readPendingSession(record, storageKey)
          : undefined;
      if (record.version === 2 && !session) {
        return {
          kind: "invalid",
          message:
            "The saved pending-transaction record does not match this vault. Transfers are disabled.",
        };
      }
      return {
        kind: "pending",
        record: {
          kind: "submitted",
          hash: record.hash,
          ...(session ? { session } : {}),
        },
      };
    }
    if (
      record.version === 2 &&
      (record.kind === "requesting" || record.kind === "recovered")
    ) {
      const session = readPendingSession(record, storageKey);
      if (session) {
        return {
          kind: "pending",
          record: { kind: record.kind, session },
        };
      }
    }
    return {
      kind: "invalid",
      message:
        "The saved pending-transaction record is malformed. Transfers are disabled until it can be checked.",
    };
  } catch {
    return {
      kind: "invalid",
      message:
        "Browser storage is unavailable. Pending-transaction state cannot be verified, so transfers remain disabled.",
    };
  }
}

export function saveVaultPendingTransactionIntent(
  storageKey: string,
  session: VaultPendingTransactionSession,
  storage?: VaultPendingTransactionStorage,
): VaultPendingTransactionStorageResult {
  if (!isValidPendingSession(session, storageKey)) {
    return {
      success: false,
      message:
        "The pending intent does not match the BNB Testnet vault and active session.",
    };
  }
  try {
    getVaultPendingTransactionStorage(storage).setItem(
      storageKey,
      serializeVaultPendingTransaction({ kind: "requesting", session }),
    );
    return { success: true };
  } catch {
    return {
      success: false,
      message:
        "A durable pending marker could not be saved. No wallet request was made.",
    };
  }
}

export async function saveVaultPendingTransaction(
  storageKey: string,
  hash: Hash,
  session: VaultPendingTransactionSession,
  storage?: VaultPendingTransactionStorage,
  runExclusive: VaultPendingTransactionLockRunner = runWithBrowserVaultLock,
): Promise<VaultPendingTransactionStorageResult> {
  try {
    const result = await runExclusive<VaultPendingTransactionStorageResult>(
      storageKey,
      async () => {
        if (!isValidPendingSession(session, storageKey)) {
          return {
            success: false,
            message:
              "The transaction hash does not match the pending session reservation.",
          };
        }
        const current = readVaultPendingTransaction(storageKey, storage);
        if (
          current.kind !== "pending" ||
          current.record.kind !== "requesting" ||
          !samePendingSession(current.record.session, session)
        ) {
          return {
            success: false,
            message:
              "The original session reservation changed. The new pending marker was preserved.",
          };
        }
        try {
          getVaultPendingTransactionStorage(storage).setItem(
            storageKey,
            serializeVaultPendingTransaction({
              kind: "submitted",
              hash,
              session,
            }),
          );
          return { success: true };
        } catch {
          return {
            success: false,
            message:
              "The transaction hash could not replace its durable request marker. Receipt tracking remains fail-closed.",
          };
        }
      },
    );
    return (
      result ?? {
        success: false,
        message:
          "Cross-tab transaction coordination is busy. The durable intent remains unchanged.",
      }
    );
  } catch {
    return {
      success: false,
      message:
        "Cross-tab transaction coordination or browser storage failed. The durable intent remains unchanged.",
    };
  }
}

async function runWithBrowserVaultLock<T>(
  lockName: string,
  operation: () => Promise<T>,
): Promise<T | undefined> {
  if (typeof navigator === "undefined" || !navigator.locks) {
    throw new Error(
      "Cross-tab transaction coordination is unavailable in this browser.",
    );
  }
  return navigator.locks.request(
    `agentguard:submission:${lockName}`,
    { ifAvailable: true },
    (lock) => (lock ? operation() : undefined),
  );
}

export async function reserveVaultPendingTransaction(
  storageKey: string,
  session: VaultPendingTransactionSession,
  storage?: VaultPendingTransactionStorage,
  runExclusive: VaultPendingTransactionLockRunner =
    runWithBrowserVaultLock,
): Promise<VaultPendingTransactionReservation> {
  try {
    const result = await runExclusive(storageKey, async () => {
      if (!isValidPendingSession(session, storageKey)) {
        return {
          kind: "error",
          message:
            "The transfer does not match the current BNB Testnet vault session.",
        } as const;
      }
      const current = readVaultPendingTransaction(storageKey, storage);
      if (current.kind === "invalid") {
        return { kind: "error", message: current.message } as const;
      }
      if (current.kind === "pending") {
        if (current.record.kind === "submitted") {
          return { kind: "already-pending" } as const;
        }
        if (current.record.kind === "legacy-requesting") {
          return {
            kind: "error",
            message:
              "A legacy pending intent has no session identity and cannot be safely replaced.",
          } as const;
        }
        if (
          current.record.session.sessionId >= session.sessionId
        ) {
          return { kind: "already-pending" } as const;
        }
      }
      const saved = saveVaultPendingTransactionIntent(
        storageKey,
        session,
        storage,
      );
      return saved.success
        ? ({ kind: "reserved" } as const)
        : ({ kind: "error", message: saved.message } as const);
    });
    return result ?? { kind: "busy" };
  } catch {
    return {
      kind: "error",
      message:
        "Cross-tab transaction coordination is unavailable. No wallet request was made.",
    };
  }
}

export function getVaultPendingIntentRecoveryRestriction(
  record: VaultPendingTransactionRecord,
  current: VaultPendingIntentRecoveryContext,
): string | undefined {
  if (record.kind !== "requesting" && record.kind !== "recovered") {
    return "Only a session-bound pending request can be recovered.";
  }
  if (
    current.chainId !== record.session.chainId ||
    !current.vaultAddress ||
    current.vaultAddress.toLowerCase() !==
      record.session.vaultAddress.toLowerCase()
  ) {
    return "The current network or vault does not match the pending request.";
  }
  if (current.sessionId === undefined || current.permissionActive === undefined) {
    return "Read the current on-chain session state before recovering this intent.";
  }
  if (current.sessionId < record.session.sessionId) {
    return "The on-chain session ID predates the pending request; recovery is unsafe.";
  }
  if (current.sessionId > record.session.sessionId) return undefined;
  if (
    current.permissionActive ||
    !current.authorizedAgent ||
    current.authorizedAgent.toLowerCase() !==
      record.session.agentAddress.toLowerCase()
  ) {
    return "Revoke the original agent session before recovering this intent.";
  }
  return undefined;
}

export async function recoverVaultPendingTransactionIntent(
  storageKey: string,
  expectedRecord: VaultPendingTransactionRecord,
  current: VaultPendingIntentRecoveryContext,
  storage?: VaultPendingTransactionStorage,
  runExclusive: VaultPendingTransactionLockRunner =
    runWithBrowserVaultLock,
  assertAuthorized?: () => void,
): Promise<VaultPendingTransactionStorageResult> {
  try {
    const result = await runExclusive(storageKey, async () => {
      const stored = readVaultPendingTransaction(storageKey, storage);
      if (stored.kind !== "pending") {
        return {
          success: false,
          message:
            "The pending intent changed or is unavailable. No recovery was applied.",
        } as const;
      }
      if (
        stored.record.kind !== "requesting" ||
        expectedRecord.kind !== "requesting" ||
        !samePendingSession(stored.record.session, expectedRecord.session)
      ) {
        return {
          success: false,
          message:
            "Only the unchanged requesting intent can be recovered. Submitted transactions remain tracked.",
        } as const;
      }
      const restriction = getVaultPendingIntentRecoveryRestriction(
        stored.record,
        current,
      );
      if (restriction) {
        return { success: false, message: restriction } as const;
      }
      if (!isValidPendingSession(stored.record.session, storageKey)) {
        return {
          success: false,
          message:
            "The pending intent does not match this BNB Testnet vault.",
        } as const;
      }
      try {
        assertAuthorized?.();
      } catch (error) {
        return {
            success: false,
            message:
              error instanceof Error
                ? error.message
                : "The connected wallet is no longer authorized to recover this intent.",
        } as const;
      }
      try {
        getVaultPendingTransactionStorage(storage).setItem(
          storageKey,
          serializeVaultPendingTransaction({
            kind: "recovered",
            session: stored.record.session,
          }),
        );
        return { success: true } as const;
      } catch {
        return {
          success: false,
          message:
            "The recovered state could not be persisted. The original intent remains fail-closed.",
        } as const;
      }
    });
    return (
      result ?? {
        success: false,
        message:
          "Another tab is reserving a transfer. Retry recovery after it finishes.",
      }
    );
  } catch {
    return {
      success: false,
      message:
        "Cross-tab coordination or browser storage failed. The pending intent remains unchanged.",
    };
  }
}

export async function clearVaultPendingTransaction(
  storageKey: string,
  target: VaultPendingTransactionClearTarget,
  storage?: VaultPendingTransactionStorage,
  runExclusive: VaultPendingTransactionLockRunner = runWithBrowserVaultLock,
): Promise<VaultPendingTransactionStorageResult> {
  try {
    const result = await runExclusive(storageKey, async () => {
      const current = readVaultPendingTransaction(storageKey, storage);
      const matches =
        current.kind === "pending" &&
        (target.kind === "submitted"
          ? current.record.kind === "submitted" &&
            current.record.hash === target.hash
          : current.record.kind === "requesting" &&
            samePendingSession(current.record.session, target.session));
      if (!matches) {
        return {
          success: false,
          message:
            "The pending marker changed and was preserved. Refresh the vault state before continuing.",
        } as const;
      }
      try {
        getVaultPendingTransactionStorage(storage).removeItem(storageKey);
        return { success: true } as const;
      } catch {
        return {
          success: false,
          message:
            "The confirmed transaction marker could not be cleared from browser storage. It will be checked again after reload.",
        } as const;
      }
    });
    return (
      result ?? {
        success: false,
        message:
          "Cross-tab transaction coordination is busy. The pending marker was preserved.",
      }
    );
  } catch {
    return {
      success: false,
      message:
        "Cross-tab coordination or browser storage failed. The pending marker was preserved.",
    };
  }
}

export function createVaultRequestEpoch() {
  let epoch = 0;
  return {
    current(): number {
      return epoch;
    },
    invalidate(): number {
      epoch += 1;
      return epoch;
    },
    isCurrent(requestEpoch: number): boolean {
      return epoch === requestEpoch;
    },
  };
}

export function normalizeVaultExecutionTokenAddress(input: string): Address {
  const trimmed = input.trim();
  if (!isAddress(trimmed)) {
    throw new TypeError("Enter a valid ERC-20 token address.");
  }
  const address = getAddress(trimmed);
  if (address.toLowerCase() === ZERO_ADDRESS) {
    throw new TypeError("The zero address cannot be used as an ERC-20 token.");
  }
  return address;
}

export function normalizeVaultExecutionRecipientAddress(
  input: string,
): Address {
  const trimmed = input.trim();
  if (!isAddress(trimmed)) {
    throw new TypeError("Enter a valid recipient wallet address.");
  }
  const address = getAddress(trimmed);
  if (address.toLowerCase() === ZERO_ADDRESS) {
    throw new TypeError("The zero address cannot receive tokens.");
  }
  return address;
}

export function parseVaultAgentTransferAmount(
  amount: string,
  tokenDecimals: number,
): bigint {
  const rawAmount = parseTokenAmountToRawUnits(amount, tokenDecimals);
  if (rawAmount === BigInt(0)) {
    throw new RangeError("The transfer amount must be greater than zero.");
  }
  return rawAmount;
}

export function getRemainingSessionSpendingCapacity(
  maxSpendingLimit: bigint | undefined,
  spendingUsed: bigint | undefined,
): bigint | undefined {
  if (maxSpendingLimit === undefined || spendingUsed === undefined) {
    return undefined;
  }
  if (maxSpendingLimit <= BigInt(0) || spendingUsed >= maxSpendingLimit) {
    return BigInt(0);
  }
  return maxSpendingLimit - spendingUsed;
}

export function getVaultAgentExecutionRestriction(
  context: VaultAgentExecutionContext,
): string | undefined {
  if (!context.vaultAddress) {
    return "The vault has no configured deployment address.";
  }
  if (!context.connectedAddress) {
    return "Connect the authorized agent wallet to execute a transfer.";
  }
  if (context.chainId !== AGENT_GUARD_VAULT_CHAIN_ID) {
    return "Connect to BNB Smart Chain Testnet (chain ID 97). The app will not switch networks.";
  }
  if (!context.authorizedAgent) {
    return "Read the authorized agent address from the vault first.";
  }
  if (context.authorizedAgent.toLowerCase() === ZERO_ADDRESS) {
    return "No agent is authorized by the vault owner.";
  }
  if (
    context.connectedAddress.toLowerCase() !==
    context.authorizedAgent.toLowerCase()
  ) {
    return "The connected wallet does not match the vault's authorized agent.";
  }
  if (context.permissionActive === undefined) {
    return "Read the current permission state before executing.";
  }
  if (!context.permissionActive) {
    return "The agent permission is inactive or revoked.";
  }
  if (
    context.permissionExpiresAt === undefined ||
    context.onChainTimestamp === undefined
  ) {
    return "Read the session expiration and latest Testnet block timestamp first.";
  }
  if (context.permissionExpiresAt <= context.onChainTimestamp) {
    return "The agent session has expired.";
  }
  if (!context.tokenAddress) {
    return "Enter a valid ERC-20 token address.";
  }
  if (context.tokenAddress.toLowerCase() === ZERO_ADDRESS) {
    return "The zero address cannot be used as an ERC-20 token.";
  }
  if (context.tokenAllowed === undefined) {
    return "Read the token allowlist state from the vault first.";
  }
  if (!context.tokenAllowed) {
    return "This token is not allowlisted by the vault owner.";
  }
  if (context.maxSpendingLimit === undefined || context.spendingUsed === undefined) {
    return "Read the token's configured limit and current session usage first.";
  }
  if (context.maxSpendingLimit <= BigInt(0)) {
    return "This token has no configured spending limit.";
  }
  if (context.amount === undefined) {
    return "Enter a valid transfer amount using the token's decimals.";
  }
  if (context.amount <= BigInt(0)) {
    return "The transfer amount must be greater than zero.";
  }
  if (!context.recipientAddress) {
    return "Enter a valid, nonzero recipient wallet address.";
  }
  if (context.recipientAddress.toLowerCase() === ZERO_ADDRESS) {
    return "The zero address cannot receive tokens.";
  }
  if (context.spendingUsed < BigInt(0)) {
    return "The on-chain spending usage is invalid.";
  }
  if (context.spendingUsed > context.maxSpendingLimit) {
    return "The on-chain spending usage exceeds the configured token limit.";
  }
  if (
    context.amount >
    context.maxSpendingLimit - context.spendingUsed
  ) {
    return "The transfer exceeds the remaining spending limit for this token and session.";
  }
  return undefined;
}

export function createVaultSubmissionLock() {
  let locked = false;
  return {
    tryAcquire(): boolean {
      if (locked) return false;
      locked = true;
      return true;
    },
    release(): void {
      locked = false;
    },
  };
}
