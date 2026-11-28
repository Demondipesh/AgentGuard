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

export function assertVaultOwnerCanManageTokens(
  context: VaultTokenManagementContext,
): void {
  const restriction = getVaultTokenManagementRestriction(context);
  if (restriction) throw new Error(restriction);
}

export function normalizeVaultTokenAddress(input: string): Address {
  const trimmed = input.trim();
  if (!isAddress(trimmed)) {
    throw new TypeError("Enter a valid ERC-20 token address.");
  }
  return getAddress(trimmed);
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
  onSubmitted?: (hash: Hash) => void;
  onReceiptConfirmed?: (hash: Hash) => void;
  onBeforeWrite?: () => void;
}): Promise<VaultTransactionResult> {
  await assertAuthorized();
  onBeforeWrite?.();
  const transactionHash = await write();
  onSubmitted?.(transactionHash);

  const receipt = await waitForReceipt(transactionHash);
  if (receipt.status !== "success") {
    throw new VaultTransactionRevertedError(transactionHash);
  }

  onReceiptConfirmed?.(transactionHash);
  try {
    await refetch();
    return { transactionHash, refreshed: true };
  } catch (refreshError) {
    return { transactionHash, refreshed: false, refreshError };
  }
}

export function getVaultTransactionErrorMessage(error: unknown): string {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current; depth += 1) {
    if (typeof current !== "object") break;
    const candidate = current as { code?: unknown; name?: unknown; cause?: unknown };
    if (
      candidate.code === 4001 ||
      candidate.name === "UserRejectedRequestError"
    ) {
      return "The wallet request was rejected. No transaction was submitted.";
    }
    current = candidate.cause;
  }

  return error instanceof Error
    ? error.message
    : "The transaction failed with an unknown wallet or RPC error.";
}
