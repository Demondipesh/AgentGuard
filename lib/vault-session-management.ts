import { isAddress, getAddress, type Address } from "viem";

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";
const MAX_UINT256 = (BigInt(1) << BigInt(256)) - BigInt(1);
export const MAX_SESSION_DURATION_SECONDS = BigInt(365 * 24 * 60 * 60);
export const MAX_SESSION_DURATION_DAYS = 365;

export type VaultSessionStatus =
  | "not-authorized"
  | "active"
  | "expired"
  | "revoked"
  | "unknown";

export function normalizeAgentAddress(input: string): Address {
  const trimmed = input.trim();
  if (!isAddress(trimmed)) {
    throw new TypeError("Enter a valid EVM agent wallet address.");
  }
  const agentAddress = getAddress(trimmed);
  if (agentAddress.toLowerCase() === ZERO_ADDRESS) {
    throw new TypeError("The zero address cannot be authorized as an agent.");
  }
  return agentAddress;
}

export function parseSessionExpirationTimestamp(
  input: string,
  onChainTimestamp: bigint | undefined,
): bigint {
  const value = input.trim();
  if (!/^\d+$/.test(value)) {
    throw new TypeError("Expiration must be a whole Unix timestamp in seconds.");
  }
  if (onChainTimestamp === undefined) {
    throw new Error("The current BNB Testnet block timestamp is unavailable.");
  }

  const expiration = BigInt(value);
  if (expiration === BigInt(0) || expiration > MAX_UINT256) {
    throw new RangeError("Expiration must fit a positive uint256 timestamp.");
  }
  if (expiration <= onChainTimestamp) {
    throw new RangeError("Expiration must be later than the current on-chain time.");
  }
  if (expiration - onChainTimestamp > MAX_SESSION_DURATION_SECONDS) {
    throw new RangeError(
      `Expiration must be no more than ${MAX_SESSION_DURATION_DAYS} days after the latest BNB Testnet block timestamp. Enter Unix seconds, not milliseconds.`,
    );
  }
  return expiration;
}

export function parseAuthorizationExpirationTimestamp(
  input: string,
  onChainTimestamp: bigint | undefined,
  configuredExpiration: bigint | undefined,
): bigint {
  if (onChainTimestamp === undefined) {
    throw new Error("The current BNB Testnet block timestamp is unavailable.");
  }
  if (input.trim().length === 0) {
    throw new TypeError(
      "Enter a new session expiration timestamp before authorizing an agent.",
    );
  }

  const expiration = parseSessionExpirationTimestamp(input, onChainTimestamp);
  if (configuredExpiration === undefined) {
    throw new Error("Read the configured session expiration before authorizing an agent.");
  }
  if (expiration !== configuredExpiration) {
    throw new Error(
      "Configure the entered expiration on-chain before authorizing an agent.",
    );
  }

  return expiration;
}

export function getVaultSessionStatus({
  authorizedAgent,
  permissionActive,
  permissionExpiresAt,
  onChainTimestamp,
}: {
  authorizedAgent: Address | undefined;
  permissionActive: boolean | undefined;
  permissionExpiresAt: bigint | undefined;
  onChainTimestamp: bigint | undefined;
}): VaultSessionStatus {
  if (permissionActive === undefined || authorizedAgent === undefined) {
    return "unknown";
  }
  if (authorizedAgent.toLowerCase() === ZERO_ADDRESS) {
    return permissionActive ? "unknown" : "not-authorized";
  }
  if (!permissionActive) return "revoked";
  if (
    permissionExpiresAt === undefined ||
    onChainTimestamp === undefined
  ) {
    return "unknown";
  }
  return permissionExpiresAt <= onChainTimestamp ? "expired" : "active";
}

export function getSessionTimeRemaining(
  permissionExpiresAt: bigint | undefined,
  onChainTimestamp: bigint | undefined,
): string | undefined {
  if (permissionExpiresAt === undefined || onChainTimestamp === undefined) {
    return undefined;
  }
  const remaining = permissionExpiresAt - onChainTimestamp;
  if (remaining <= BigInt(0)) return "Expired";

  const days = remaining / BigInt(86_400);
  const hours = (remaining % BigInt(86_400)) / BigInt(3_600);
  const minutes = (remaining % BigInt(3_600)) / BigInt(60);
  const seconds = remaining % BigInt(60);
  const parts: string[] = [];
  if (days > BigInt(0)) parts.push(`${days.toString()}d`);
  if (hours > BigInt(0) || days > BigInt(0)) {
    parts.push(`${hours.toString()}h`);
  }
  if (minutes > BigInt(0) || hours > BigInt(0) || days > BigInt(0)) {
    parts.push(`${minutes.toString()}m`);
  }
  parts.push(`${seconds.toString()}s`);
  return `${parts.join(" ")} remaining`;
}

export function getAuthorizationRestriction({
  permissionActive,
  permissionExpiresAt,
  onChainTimestamp,
}: {
  permissionActive: boolean | undefined;
  permissionExpiresAt: bigint | undefined;
  onChainTimestamp: bigint | undefined;
}): string | undefined {
  if (permissionActive === undefined) {
    return "Read the current permission state before authorizing an agent.";
  }
  if (permissionActive) {
    if (
      permissionExpiresAt !== undefined &&
      onChainTimestamp !== undefined &&
      permissionExpiresAt <= onChainTimestamp
    ) {
      return "The session has expired but remains active on-chain; revoke it before reauthorization.";
    }
    return "An agent is already authorized; revoke the current permission before authorizing another.";
  }
  if (permissionExpiresAt === undefined || onChainTimestamp === undefined) {
    return "Read the session expiration and current on-chain timestamp first.";
  }
  if (permissionExpiresAt <= onChainTimestamp) {
    return "Configure a future session expiration before authorizing an agent.";
  }
  return undefined;
}

export function formatSessionExpiration(timestamp: bigint): string {
  if (timestamp === BigInt(0)) return "Not configured";
  const maxDateSeconds = BigInt(8_640_000_000);
  if (timestamp > maxDateSeconds) {
    return `${timestamp.toString()} Unix seconds`;
  }
  return new Date(Number(timestamp) * 1_000).toISOString();
}

export function isValidAgentAddress(input: string): boolean {
  const trimmed = input.trim();
  if (!isAddress(trimmed)) return false;
  return getAddress(trimmed).toLowerCase() !== ZERO_ADDRESS;
}
