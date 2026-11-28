import assert from "node:assert/strict";
import test from "node:test";
import {
  formatRawUnitsAsTokenAmount,
  parseTokenAmountToRawUnits,
} from "../lib/vault-token-config";

test("converts whole and decimal token amounts to raw units", () => {
  assert.equal(parseTokenAmountToRawUnits("10", 18), BigInt("10000000000000000000"));
  assert.equal(parseTokenAmountToRawUnits("0.5", 18), BigInt("500000000000000000"));
  assert.equal(parseTokenAmountToRawUnits("10.25", 6), BigInt("10250000"));
});

test("converts zero and the smallest valid unit", () => {
  assert.equal(parseTokenAmountToRawUnits("0", 18), BigInt(0));
  assert.equal(parseTokenAmountToRawUnits("0.000000000000000001", 18), BigInt(1));
  assert.equal(parseTokenAmountToRawUnits("0.000001", 6), BigInt(1));
});

test("rejects amounts with more fractional digits than the token supports", () => {
  assert.throws(() => parseTokenAmountToRawUnits("1.001", 2), RangeError);
});

test("rejects negative, empty, and malformed amount strings", () => {
  for (const amount of ["-1", "", " ", "+1", ".5", "1.", "1e3", "1,000"]) {
    assert.throws(() => parseTokenAmountToRawUnits(amount, 18), TypeError);
  }
});

test("preserves large values without floating-point precision loss", () => {
  const amount = "123456789012345678901234567890.123456789012345678";
  const rawUnits = BigInt("123456789012345678901234567890123456789012345678");

  assert.equal(parseTokenAmountToRawUnits(amount, 18), rawUnits);
  assert.equal(formatRawUnitsAsTokenAmount(rawUnits, 18), amount);
});

test("formats raw units and round-trips token amounts", () => {
  const cases = [
    { amount: "0", decimals: 18 },
    { amount: "10", decimals: 18 },
    { amount: "0.5", decimals: 18 },
    { amount: "10.25", decimals: 6 },
    { amount: "0.000001", decimals: 6 },
    { amount: "1.2300", decimals: 4 },
    { amount: "42", decimals: 0 },
  ];

  for (const { amount, decimals } of cases) {
    const rawUnits = parseTokenAmountToRawUnits(amount, decimals);
    const formatted = formatRawUnitsAsTokenAmount(rawUnits, decimals);

    assert.equal(
      parseTokenAmountToRawUnits(formatted, decimals),
      rawUnits,
      `${amount} with ${decimals} decimals`,
    );
  }
});

test("rejects invalid token decimal counts and negative raw values", () => {
  assert.throws(() => parseTokenAmountToRawUnits("1", -1), RangeError);
  assert.throws(() => formatRawUnitsAsTokenAmount(BigInt(1), 256), RangeError);
  assert.throws(() => formatRawUnitsAsTokenAmount(BigInt(-1), 18), RangeError);
});
