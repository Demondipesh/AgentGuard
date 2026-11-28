import type { Address } from "viem";

export type VaultTokenConfiguration = {
  tokenAddress: Address;
  tokenSymbol: string;
  tokenDisplayName: string;
  tokenDecimals: number;
  humanReadableSpendingLimit: string;
  rawUnitSpendingLimit: bigint;
  allowed: boolean;
};

const MAX_ERC20_DECIMALS = 255;

function assertTokenDecimals(decimals: number): void {
  if (
    !Number.isInteger(decimals) ||
    decimals < 0 ||
    decimals > MAX_ERC20_DECIMALS
  ) {
    throw new RangeError(
      `Token decimals must be an integer from 0 to ${MAX_ERC20_DECIMALS}.`,
    );
  }
}

export function parseTokenAmountToRawUnits(
  amount: string,
  decimals: number,
): bigint {
  assertTokenDecimals(decimals);

  if (typeof amount !== "string" || !/^\d+(?:\.\d+)?$/.test(amount)) {
    throw new TypeError(
      "Token amount must be a non-negative decimal string without separators or whitespace.",
    );
  }

  const [whole, fraction = ""] = amount.split(".");
  if (fraction.length > decimals) {
    throw new RangeError(
      `Token amount has more than ${decimals} decimal places.`,
    );
  }

  const scale = BigInt(10) ** BigInt(decimals);
  const fractionalUnits =
    fraction.length === 0
      ? BigInt(0)
      : BigInt(fraction.padEnd(decimals, "0"));

  return BigInt(whole) * scale + fractionalUnits;
}

export function formatRawUnitsAsTokenAmount(
  rawUnits: bigint,
  decimals: number,
): string {
  assertTokenDecimals(decimals);

  if (typeof rawUnits !== "bigint") {
    throw new TypeError("Raw token amount must be a bigint.");
  }
  if (rawUnits < BigInt(0)) {
    throw new RangeError("Raw token amount cannot be negative.");
  }

  const scale = BigInt(10) ** BigInt(decimals);
  const whole = rawUnits / scale;
  if (decimals === 0) return whole.toString();

  const fractional = (rawUnits % scale)
    .toString()
    .padStart(decimals, "0")
    .replace(/0+$/, "");

  return fractional.length > 0
    ? `${whole.toString()}.${fractional}`
    : whole.toString();
}
