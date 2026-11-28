import assert from "node:assert/strict";
import test from "node:test";
import type { Address, Hash } from "viem";
import { executeVaultTokenTransaction } from "../lib/vault-token-management";
import {
  createVaultRequestEpoch,
  createVaultSubmissionLock,
  getRemainingSessionSpendingCapacity,
  getVaultAgentExecutionRestriction,
  getVaultAgentWalletIdentityRestriction,
  isVaultAgentTransferPreviewCurrent,
  normalizeVaultExecutionRecipientAddress,
  normalizeVaultExecutionTokenAddress,
  parseVaultAgentTransferAmount,
  type VaultAgentTransferPreview,
  type VaultAgentExecutionContext,
} from "../lib/vault-agent-execution";

const AGENT = "0x1111111111111111111111111111111111111111" as Address;
const OTHER = "0x2222222222222222222222222222222222222222" as Address;
const VAULT = "0x3333333333333333333333333333333333333333" as Address;
const TOKEN = "0x4444444444444444444444444444444444444444" as Address;
const RECIPIENT = "0x5555555555555555555555555555555555555555" as Address;
const HASH = `0x${"a".repeat(64)}` as Hash;
const NOW = BigInt(2_000_000_000);
const transferPreview: VaultAgentTransferPreview = {
  accountAddress: AGENT,
  chainId: 97,
  vaultAddress: VAULT,
  tokenAddress: TOKEN,
  recipientAddress: RECIPIENT,
  humanAmount: "1.25",
};

const readyContext: VaultAgentExecutionContext = {
  vaultAddress: VAULT,
  connectedAddress: AGENT,
  chainId: 97,
  authorizedAgent: AGENT,
  permissionActive: true,
  permissionExpiresAt: NOW + BigInt(3_600),
  onChainTimestamp: NOW,
  tokenAddress: TOKEN,
  tokenAllowed: true,
  maxSpendingLimit: BigInt(1_000),
  spendingUsed: BigInt(400),
  recipientAddress: RECIPIENT,
  amount: BigInt(600),
};

test("validates token and recipient addresses and positive decimal amounts", () => {
  assert.equal(normalizeVaultExecutionTokenAddress(TOKEN), TOKEN);
  assert.equal(normalizeVaultExecutionRecipientAddress(RECIPIENT), RECIPIENT);
  assert.throws(
    () => normalizeVaultExecutionTokenAddress("0x1234"),
    /valid ERC-20 token address/,
  );
  assert.throws(
    () => normalizeVaultExecutionRecipientAddress("0x1234"),
    /valid recipient wallet address/,
  );
  assert.throws(
    () => normalizeVaultExecutionRecipientAddress(
      "0x0000000000000000000000000000000000000000",
    ),
    /zero address/,
  );
  assert.equal(parseVaultAgentTransferAmount("1.2345", 6), BigInt(1_234_500));
  assert.throws(() => parseVaultAgentTransferAmount("0", 18), /greater than zero/);
  assert.throws(() => parseVaultAgentTransferAmount("1.0000001", 6), RangeError);
});

test("enables an authorized agent only when every on-chain preflight passes", () => {
  assert.equal(getVaultAgentExecutionRestriction(readyContext), undefined);
  assert.equal(
    getVaultAgentExecutionRestriction({
      ...readyContext,
      spendingUsed: BigInt(0),
      amount: BigInt(1_000),
    }),
    undefined,
  );
});

test("rejects unset vaults, unauthorized wallets, and unsupported networks", () => {
  assert.match(
    getVaultAgentExecutionRestriction({
      ...readyContext,
      vaultAddress: undefined,
    }) ?? "",
    /no configured deployment address/,
  );
  assert.match(
    getVaultAgentExecutionRestriction({
      ...readyContext,
      connectedAddress: OTHER,
    }) ?? "",
    /does not match the vault's authorized agent/,
  );
  assert.match(
    getVaultAgentExecutionRestriction({
      ...readyContext,
      chainId: 56,
    }) ?? "",
    /chain ID 97/,
  );
});

test("rejects inactive and expired sessions", () => {
  assert.match(
    getVaultAgentExecutionRestriction({
      ...readyContext,
      permissionActive: false,
    }) ?? "",
    /inactive or revoked/,
  );
  assert.match(
    getVaultAgentExecutionRestriction({
      ...readyContext,
      permissionExpiresAt: NOW,
    }) ?? "",
    /session has expired/,
  );
});

test("rejects non-allowlisted and unconfigured tokens", () => {
  assert.match(
    getVaultAgentExecutionRestriction({
      ...readyContext,
      tokenAllowed: false,
    }) ?? "",
    /not allowlisted/,
  );
  assert.match(
    getVaultAgentExecutionRestriction({
      ...readyContext,
      maxSpendingLimit: BigInt(0),
    }) ?? "",
    /no configured spending limit/,
  );
});

test("enforces positive amount, recipient validity, and remaining-cap boundaries", () => {
  assert.match(
    getVaultAgentExecutionRestriction({
      ...readyContext,
      amount: BigInt(0),
    }) ?? "",
    /greater than zero/,
  );
  assert.match(
    getVaultAgentExecutionRestriction({
      ...readyContext,
      amount: BigInt(-1),
    }) ?? "",
    /greater than zero/,
  );
  assert.match(
    getVaultAgentExecutionRestriction({
      ...readyContext,
      recipientAddress: undefined,
    }) ?? "",
    /valid, nonzero recipient/,
  );
  assert.match(
    getVaultAgentExecutionRestriction({
      ...readyContext,
      recipientAddress:
        "0x0000000000000000000000000000000000000000" as Address,
    }) ?? "",
    /zero address cannot receive/,
  );
  assert.match(
    getVaultAgentExecutionRestriction({
      ...readyContext,
      amount: BigInt(601),
    }) ?? "",
    /exceeds the remaining spending limit/,
  );
  assert.equal(
    getRemainingSessionSpendingCapacity(BigInt(1_000), BigInt(400)),
    BigInt(600),
  );
  assert.equal(
    getRemainingSessionSpendingCapacity(BigInt(1_000), BigInt(1_000)),
    BigInt(0),
  );
  assert.equal(getRemainingSessionSpendingCapacity(undefined, BigInt(1)), undefined);
});

test("refuses transaction submission when agent preflight fails", async () => {
  let writeCalls = 0;
  await assert.rejects(
    executeVaultTokenTransaction({
      assertAuthorized: () => {
        const restriction = getVaultAgentExecutionRestriction({
          ...readyContext,
          connectedAddress: OTHER,
        });
        if (restriction) throw new Error(restriction);
      },
      write: async () => {
        writeCalls += 1;
        return HASH;
      },
      waitForReceipt: async () => ({ status: "success" }),
      refetch: async () => {},
    }),
    /does not match the vault's authorized agent/,
  );
  assert.equal(writeCalls, 0);
});

test("reports wallet rejection and refreshes reads only after a successful receipt", async () => {
  const rejection = Object.assign(new Error("User rejected"), { code: 4001 });
  let receiptCalls = 0;
  await assert.rejects(
    executeVaultTokenTransaction({
      assertAuthorized: () => {},
      write: async () => {
        throw rejection;
      },
      waitForReceipt: async () => {
        receiptCalls += 1;
        return { status: "success" };
      },
      refetch: async () => {},
    }),
    /User rejected/,
  );
  assert.equal(receiptCalls, 0);

  const steps: string[] = [];
  await executeVaultTokenTransaction({
    assertAuthorized: () => {
      steps.push("preflight");
    },
    write: async () => {
      steps.push("wallet-approved");
      return HASH;
    },
    waitForReceipt: async () => {
      steps.push("receipt-confirmed");
      return { status: "success" };
    },
    refetch: async () => {
      steps.push("reads-refreshed");
    },
  });
  assert.deepEqual(steps, [
    "preflight",
    "wallet-approved",
    "receipt-confirmed",
    "reads-refreshed",
  ]);
});

test("submission lock prevents duplicate requests while one is pending", () => {
  const lock = createVaultSubmissionLock();
  assert.equal(lock.tryAcquire(), true);
  assert.equal(lock.tryAcquire(), false);
  lock.release();
  assert.equal(lock.tryAcquire(), true);
  lock.release();
});

test("invalidates previews when account, chain, vault, or transfer inputs change", () => {
  const currentTransfer = {
    connectedAddress: AGENT,
    chainId: 97,
    vaultAddress: VAULT,
    tokenAddress: TOKEN,
    recipientAddress: RECIPIENT,
    amountInput: "1.25",
  };
  assert.equal(isVaultAgentTransferPreviewCurrent(transferPreview, currentTransfer), true);
  assert.equal(
    isVaultAgentTransferPreviewCurrent(transferPreview, {
      ...currentTransfer,
      connectedAddress: OTHER,
    }),
    false,
  );
  assert.equal(
    isVaultAgentTransferPreviewCurrent(transferPreview, {
      ...currentTransfer,
      chainId: 56,
    }),
    false,
  );
  assert.equal(
    isVaultAgentTransferPreviewCurrent(transferPreview, {
      ...currentTransfer,
      vaultAddress: OTHER,
    }),
    false,
  );
  assert.equal(
    isVaultAgentTransferPreviewCurrent(transferPreview, {
      ...currentTransfer,
      tokenAddress: OTHER,
    }),
    false,
  );
  assert.equal(
    isVaultAgentTransferPreviewCurrent(transferPreview, {
      ...currentTransfer,
      recipientAddress: OTHER,
    }),
    false,
  );
  assert.equal(
    isVaultAgentTransferPreviewCurrent(transferPreview, {
      ...currentTransfer,
      amountInput: "1.250",
    }),
    false,
  );
});

test("rejects account and network changes in the live wallet identity", () => {
  const expected = {
    accountAddress: AGENT,
    chainId: 97,
    vaultAddress: VAULT,
  };
  assert.equal(
    getVaultAgentWalletIdentityRestriction(expected, expected),
    undefined,
  );
  assert.match(
    getVaultAgentWalletIdentityRestriction(expected, {
      ...expected,
      accountAddress: OTHER,
    }) ?? "",
    /wallet changed/,
  );
  assert.match(
    getVaultAgentWalletIdentityRestriction(expected, {
      ...expected,
      chainId: 56,
    }) ?? "",
    /chain ID 97/,
  );
  assert.match(
    getVaultAgentWalletIdentityRestriction(expected, {
      ...expected,
      vaultAddress: OTHER,
    }) ?? "",
    /vault destination changed/,
  );
});

test("does not apply an asynchronous preflight result after its request is invalidated", async () => {
  const epoch = createVaultRequestEpoch();
  const requestEpoch = epoch.current();
  let releaseRead!: () => void;
  const pendingRead = new Promise<void>((resolve) => {
    releaseRead = resolve;
  });
  const result = (async () => {
    await pendingRead;
    return epoch.isCurrent(requestEpoch);
  })();

  epoch.invalidate();
  releaseRead();
  assert.equal(await result, false);
});

test("runs the final identity check after preflight and immediately before write", async () => {
  let identity = {
    accountAddress: AGENT,
    chainId: 97,
    vaultAddress: VAULT,
  };
  let writeCalls = 0;
  await assert.rejects(
    executeVaultTokenTransaction({
      assertAuthorized: () => {},
      onBeforeWrite: () => {
        identity = { ...identity, accountAddress: OTHER };
      },
      write: async () => {
        const restriction = getVaultAgentWalletIdentityRestriction(
          transferPreview,
          identity,
        );
        if (restriction) throw new Error(restriction);
        writeCalls += 1;
        return HASH;
      },
      waitForReceipt: async () => ({ status: "success" }),
      refetch: async () => {},
    }),
    /wallet changed/,
  );
  assert.equal(writeCalls, 0);
});
