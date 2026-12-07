const MAX_UINT256 = (BigInt(1) << BigInt(256)) - BigInt(1);

export const MAX_V2_SESSION_DURATION_SECONDS = BigInt(90 * 24 * 60 * 60);
export const MAX_V2_SESSION_DURATION_DAYS = 90;

export function parseV2SessionExpirationTimestamp(
  input: string,
  onChainTimestamp: bigint | undefined,
): bigint {
  const value = input.trim();
  if (!/^\d+$/.test(value)) {
    throw new TypeError("Expiration must be a whole Unix timestamp in seconds.");
  }
  if (onChainTimestamp === undefined) {
    throw new Error("The current BNB Mainnet block timestamp is unavailable.");
  }

  const expiration = BigInt(value);
  if (expiration === BigInt(0) || expiration > MAX_UINT256) {
    throw new RangeError("Expiration must fit a positive uint256 timestamp.");
  }
  if (expiration <= onChainTimestamp) {
    throw new RangeError("Expiration must be later than the current on-chain time.");
  }
  if (expiration - onChainTimestamp > MAX_V2_SESSION_DURATION_SECONDS) {
    throw new RangeError(
      `Expiration must be no more than ${MAX_V2_SESSION_DURATION_DAYS} days after the latest BNB Mainnet block timestamp. Enter Unix seconds, not milliseconds.`,
    );
  }
  return expiration;
}
