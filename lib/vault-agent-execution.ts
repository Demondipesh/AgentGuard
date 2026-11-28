import { getAddress, isAddress, type Address } from "viem";
import { AGENT_GUARD_VAULT_CHAIN_ID } from "./agentguard-vault";
import { parseTokenAmountToRawUnits } from "./vault-token-config";

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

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
  tokenAddress: Address;
  recipientAddress: Address;
  humanAmount: string;
};

export type CurrentVaultAgentTransfer = {
  connectedAddress: Address | undefined;
  chainId: number | undefined;
  vaultAddress: Address | undefined;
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
    preview.humanAmount === current.amountInput
  );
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
