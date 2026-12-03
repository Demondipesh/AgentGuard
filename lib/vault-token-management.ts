import {
  getAddress,
  isAddress,
  type Address,
  type Hash,
} from "viem";
import { AGENT_GUARD_VAULT_CHAIN_ID } from "./agentguard-vault";
import { parseTokenAmountToRawUnits } from "./vault-token-config";

export type VaultTokenManagementContext = {
  vaultAddress: Address | undefined;
  connectedAddress: Address | undefined;
  ownerAddress: Address | undefined;
  chainId: number | undefined;
};

export type VaultTokenRecoveryContext = VaultTokenManagementContext & {
  vaultStatus:
    | "not-configured"
    | "disconnected"
    | "unsupported-network"
    | "checking"
    | "read-error"
    | "ready";
};

export function getVaultTokenManagementRestriction(
  context: VaultTokenManagementContext,
): string | undefined {
  if (!context.vaultAddress) {
    return "The vault has no configured deployment address.";
  }
  if (!context.connectedAddress) {
    return "Connect the vault owner wallet to manage tokens.";
  }
  if (context.chainId !== AGENT_GUARD_VAULT_CHAIN_ID) {
    return "Connect to BNB Smart Chain Testnet (chain ID 97). The app will not switch networks.";
  }
  if (!context.ownerAddress) {
    return "Waiting to read the vault owner.";
  }
  if (
    context.connectedAddress.toLowerCase() !==
    context.ownerAddress.toLowerCase()
  ) {
    return "The connected wallet is not the vault owner.";
  }
  return undefined;
}

export function getVaultTokenRecoveryRestriction(
  context: VaultTokenRecoveryContext,
): string | undefined {
  const managementRestriction = getVaultTokenManagementRestriction(context);
  if (managementRestriction) return managementRestriction;
  if (context.vaultStatus !== "ready") {
    return "Owner recovery is unavailable until the configured vault is confirmed deployed and its state is readable.";
  }
  return undefined;
}

export function assertVaultOwnerCanManageTokens(
  context: VaultTokenManagementContext,
): void {
  const restriction = getVaultTokenManagementRestriction(context);
  if (restriction) throw new Error(restriction);
}

export function assertVaultOwnerCanRecoverTokens(
  context: VaultTokenRecoveryContext,
): void {
  const restriction = getVaultTokenRecoveryRestriction(context);
  if (restriction) throw new Error(restriction);
}

export function normalizeVaultTokenAddress(input: string): Address {
  const trimmed = input.trim();
  if (!isAddress(trimmed)) {
    throw new TypeError("Enter a valid ERC-20 token address.");
  }
  return getAddress(trimmed);
}

export function normalizeVaultTokenRecoveryAddress(input: string): Address {
  const address = normalizeVaultTokenAddress(input);
  if (address.toLowerCase() === "0x0000000000000000000000000000000000000000") {
    throw new TypeError("Enter a non-zero ERC-20 token address.");
  }
  return address;
}

export function normalizeVaultTokenRecipientAddress(input: string): Address {
  const trimmed = input.trim();
  if (!isAddress(trimmed)) {
    throw new TypeError("Enter a valid recipient address.");
  }
  const address = getAddress(trimmed);
  if (address.toLowerCase() === "0x0000000000000000000000000000000000000000") {
    throw new TypeError("Enter a non-zero recipient address.");
  }
  return address;
}

export function parseVaultTokenSpendingLimit(
  amount: string,
  tokenDecimals: number,
): bigint {
  const rawUnits = parseTokenAmountToRawUnits(amount, tokenDecimals);
  if (rawUnits === BigInt(0)) {
    throw new RangeError("The token spending limit must be greater than zero.");
  }
  return rawUnits;
}

export function parseVaultTokenRecoveryAmount(
  amount: string,
  tokenDecimals: number,
): bigint {
  const rawUnits = parseTokenAmountToRawUnits(amount, tokenDecimals);
  if (rawUnits === BigInt(0)) {
    throw new RangeError("The recovery amount must be greater than zero.");
  }
  return rawUnits;
}

export function assertVaultTokenRecoveryBalance(
  tokenBalance: bigint | undefined,
  amount: bigint,
): void {
  if (tokenBalance === undefined) {
    throw new Error("The vault token balance could not be verified.");
  }
  if (amount <= BigInt(0)) {
    throw new RangeError("The recovery amount must be greater than zero.");
  }
  if (amount > tokenBalance) {
    throw new RangeError("The recovery amount exceeds the vault token balance.");
  }
}

export function prepareVaultTokenRecovery({
  context,
  tokenAddress,
  recipientAddress,
  amount,
  tokenDecimals,
  tokenBalance,
}: {
  context: VaultTokenRecoveryContext;
  tokenAddress: string;
  recipientAddress: string;
  amount: string;
  tokenDecimals: number;
  tokenBalance: bigint | undefined;
}): {
  tokenAddress: Address;
  recipientAddress: Address;
  rawAmount: bigint;
} {
  assertVaultOwnerCanRecoverTokens(context);
  const normalizedTokenAddress =
    normalizeVaultTokenRecoveryAddress(tokenAddress);
  const normalizedRecipientAddress =
    normalizeVaultTokenRecipientAddress(recipientAddress);
  const rawAmount = parseVaultTokenRecoveryAmount(amount, tokenDecimals);
  assertVaultTokenRecoveryBalance(tokenBalance, rawAmount);

  return {
    tokenAddress: normalizedTokenAddress,
    recipientAddress: normalizedRecipientAddress,
    rawAmount,
  };
}

export class VaultTokenTransactionSubmissionGuard {
  private isLocked = false;

  acquire(): boolean {
    if (this.isLocked) return false;
    this.isLocked = true;
    return true;
  }

  release(): void {
    this.isLocked = false;
  }
}

export class VaultTransactionRevertedError extends Error {
  readonly transactionHash: Hash;

  constructor(transactionHash: Hash) {
    super("The transaction was mined but reverted. No vault changes were applied.");
    this.name = "VaultTransactionRevertedError";
    this.transactionHash = transactionHash;
  }
}

export type VaultTransactionResult = {
  transactionHash: Hash;
  refreshed: boolean;
  refreshError?: unknown;
};

export type VaultTransactionReceiptOutcome =
  | { kind: "confirmed"; status: "success" | "reverted" }
  | { kind: "unknown"; error: unknown };

export async function inspectVaultTransactionReceipt(
  readReceipt: () => Promise<{ status: "success" | "reverted" }>,
): Promise<VaultTransactionReceiptOutcome> {
  try {
    const receipt = await readReceipt();
    return { kind: "confirmed", status: receipt.status };
  } catch (error) {
    return { kind: "unknown", error };
  }
}

export async function executeVaultTokenTransaction({
  assertAuthorized,
  write,
  waitForReceipt,
  refetch,
  onSubmitted,
  onReceiptConfirmed,
  onBeforeWrite,
}: {
  assertAuthorized: () => void | Promise<void>;
  write: () => Promise<Hash>;
  waitForReceipt: (hash: Hash) => Promise<{ status: "success" | "reverted" }>;
  refetch: () => Promise<void>;
  onSubmitted?: (hash: Hash) => unknown | Promise<unknown>;
  onReceiptConfirmed?: (hash: Hash) => unknown | Promise<unknown>;
  onBeforeWrite?: () => void | Promise<void>;
}): Promise<VaultTransactionResult> {
  await assertAuthorized();
  await onBeforeWrite?.();
  const transactionHash = await write();
  await onSubmitted?.(transactionHash);

  const receipt = await inspectVaultTransactionReceipt(() =>
    waitForReceipt(transactionHash),
  );
  if (receipt.kind === "unknown") throw receipt.error;
  if (receipt.status !== "success") {
    throw new VaultTransactionRevertedError(transactionHash);
  }

  await onReceiptConfirmed?.(transactionHash);
  try {
    await refetch();
    return { transactionHash, refreshed: true };
  } catch (refreshError) {
    return { transactionHash, refreshed: false, refreshError };
  }
}

export function isVaultTransactionWalletRejection(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current; depth += 1) {
    if (typeof current !== "object") break;
    const candidate = current as { code?: unknown; name?: unknown; cause?: unknown };
    if (
      candidate.code === 4001 ||
      candidate.name === "UserRejectedRequestError"
    ) {
      return true;
    }
    current = candidate.cause;
  }
  return false;
}

export function getVaultTransactionErrorMessage(error: unknown): string {
  if (isVaultTransactionWalletRejection(error)) {
    return "The wallet request was rejected. No transaction was submitted.";
  }

  return error instanceof Error
    ? error.message
    : "The transaction failed with an unknown wallet or RPC error.";
}
