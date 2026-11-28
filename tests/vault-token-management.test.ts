import assert from "node:assert/strict";
import test from "node:test";
import type { Address, Hash } from "viem";
import {
  assertVaultOwnerCanManageTokens,
  executeVaultTokenTransaction,
  getVaultTokenManagementRestriction,
  getVaultTransactionErrorMessage,
  normalizeVaultTokenAddress,
  parseVaultTokenSpendingLimit,
  VaultTransactionRevertedError,
} from "../lib/vault-token-management";

const OWNER = "0x1111111111111111111111111111111111111111" as Address;
const OTHER = "0x2222222222222222222222222222222222222222" as Address;
const VAULT = "0x3333333333333333333333333333333333333333" as Address;
const TOKEN = "0x4444444444444444444444444444444444444444" as Address;
const HASH = `0x${"a".repeat(64)}` as Hash;

const ownerContext = {
  vaultAddress: VAULT,
  connectedAddress: OWNER,
  ownerAddress: OWNER,
  chainId: 97,
};

test("allows only the connected owner on BNB Smart Chain Testnet", () => {
  assert.equal(getVaultTokenManagementRestriction(ownerContext), undefined);
  assert.doesNotThrow(() => assertVaultOwnerCanManageTokens(ownerContext));
  assert.match(
    getVaultTokenManagementRestriction({
      ...ownerContext,
      connectedAddress: OTHER,
    }) ?? "",
    /not the vault owner/,
  );
  assert.match(
    getVaultTokenManagementRestriction({
      ...ownerContext,
      chainId: 56,
    }) ?? "",
    /chain ID 97/,
  );
  assert.match(
    getVaultTokenManagementRestriction({
      ...ownerContext,
      vaultAddress: undefined,
    }) ?? "",
    /no configured deployment address/,
  );
});

test("normalizes valid token addresses and rejects malformed addresses", () => {
  assert.equal(normalizeVaultTokenAddress(TOKEN), TOKEN);
  assert.throws(
    () => normalizeVaultTokenAddress("0x1234"),
    /valid ERC-20 token address/,
  );
});

test("uses token decimals and rejects invalid or excessive-precision limits", () => {
  assert.equal(parseVaultTokenSpendingLimit("10.25", 6), BigInt(10_250_000));
  assert.equal(parseVaultTokenSpendingLimit("0.000001", 6), BigInt(1));
  assert.throws(() => parseVaultTokenSpendingLimit("1.0000001", 6), RangeError);
  assert.throws(() => parseVaultTokenSpendingLimit("0", 18), RangeError);
  assert.throws(() => parseVaultTokenSpendingLimit("-1", 18), TypeError);
  assert.throws(() => parseVaultTokenSpendingLimit("1e3", 18), TypeError);
});

test("does not submit when owner or network authorization fails", async () => {
  for (const [context, expectedMessage] of [
    [
      { ...ownerContext, connectedAddress: OTHER },
      /not the vault owner/,
    ],
    [{ ...ownerContext, chainId: 56 }, /chain ID 97/],
  ] as const) {
    let writeCalls = 0;
    await assert.rejects(
      executeVaultTokenTransaction({
        assertAuthorized: () =>
          assertVaultOwnerCanManageTokens(context),
        write: async () => {
          writeCalls += 1;
          return HASH;
        },
        waitForReceipt: async () => ({ status: "success" }),
        refetch: async () => {},
      }),
      expectedMessage,
    );
    assert.equal(writeCalls, 0);
  }
});

test("surfaces wallet rejection without waiting for a receipt or refetching", async () => {
  let receiptCalls = 0;
  let refetchCalls = 0;
  const rejection = Object.assign(new Error("User rejected"), { code: 4001 });
  await assert.rejects(
    executeVaultTokenTransaction({
      assertAuthorized: () => assertVaultOwnerCanManageTokens(ownerContext),
      write: async () => {
        throw rejection;
      },
      waitForReceipt: async () => {
        receiptCalls += 1;
        return { status: "success" };
      },
      refetch: async () => {
        refetchCalls += 1;
      },
    }),
  );
  assert.equal(receiptCalls, 0);
  assert.equal(refetchCalls, 0);
  assert.match(getVaultTransactionErrorMessage(rejection), /wallet request was rejected/i);
});

test("surfaces receipt RPC errors without treating them as successful", async () => {
  let refetchCalls = 0;
  await assert.rejects(
    executeVaultTokenTransaction({
      assertAuthorized: () => assertVaultOwnerCanManageTokens(ownerContext),
      write: async () => HASH,
      waitForReceipt: async () => {
        throw new Error("RPC unavailable");
      },
      refetch: async () => {
        refetchCalls += 1;
      },
    }),
    /RPC unavailable/,
  );
  assert.equal(refetchCalls, 0);
});

test("treats a reverted receipt as failure and skips state refresh", async () => {
  let refetchCalls = 0;
  await assert.rejects(
    executeVaultTokenTransaction({
      assertAuthorized: () => assertVaultOwnerCanManageTokens(ownerContext),
      write: async () => HASH,
      waitForReceipt: async () => ({ status: "reverted" }),
      refetch: async () => {
        refetchCalls += 1;
      },
    }),
    VaultTransactionRevertedError,
  );
  assert.equal(refetchCalls, 0);
});

test("waits for a successful receipt before refreshing vault state", async () => {
  const steps: string[] = [];
  const result = await executeVaultTokenTransaction({
    assertAuthorized: () => assertVaultOwnerCanManageTokens(ownerContext),
    write: async () => {
      steps.push("wallet-approved");
      return HASH;
    },
    waitForReceipt: async () => {
      steps.push("receipt-success");
      return { status: "success" };
    },
    onSubmitted: () => steps.push("submitted"),
    onReceiptConfirmed: () => steps.push("confirmed"),
    refetch: async () => {
      steps.push("refetched");
    },
  });

  assert.deepEqual(steps, [
    "wallet-approved",
    "submitted",
    "receipt-success",
    "confirmed",
    "refetched",
  ]);
  assert.deepEqual(result, { transactionHash: HASH, refreshed: true });
});

test("reports a refresh failure separately after a successful transaction", async () => {
  const result = await executeVaultTokenTransaction({
    assertAuthorized: () => assertVaultOwnerCanManageTokens(ownerContext),
    write: async () => HASH,
    waitForReceipt: async () => ({ status: "success" }),
    refetch: async () => {
      throw new Error("RPC unavailable");
    },
  });

  assert.equal(result.transactionHash, HASH);
  assert.equal(result.refreshed, false);
  assert.match(
    result.refreshError instanceof Error ? result.refreshError.message : "",
    /RPC unavailable/,
  );
});
