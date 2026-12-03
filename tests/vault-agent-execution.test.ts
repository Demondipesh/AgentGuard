import assert from "node:assert/strict";
import test from "node:test";
import type { Address, Hash } from "viem";
import {
  executeVaultTokenTransaction,
  inspectVaultTransactionReceipt,
} from "../lib/vault-token-management";
import {
  createVaultRequestEpoch,
  createVaultSubmissionLock,
  clearVaultPendingTransaction,
  getVaultPendingTransactionStorageKey,
  getVaultPendingIntentRecoveryRestriction,
  getRemainingSessionSpendingCapacity,
  getVaultAgentExecutionRestriction,
  getVaultAgentWalletIdentityRestriction,
  isVaultAgentTransferPreviewCurrent,
  isVaultAgentTransferSubmittable,
  normalizeVaultExecutionRecipientAddress,
  normalizeVaultExecutionTokenAddress,
  parseVaultAgentTransferAmount,
  readVaultPendingTransaction,
  recoverVaultPendingTransactionIntent,
  reserveVaultPendingTransaction,
  saveVaultPendingTransactionIntent,
  saveVaultPendingTransaction,
  type VaultAgentTransferPreview,
  type VaultAgentExecutionContext,
  type VaultPendingTransactionSession,
} from "../lib/vault-agent-execution";

const AGENT = "0x1111111111111111111111111111111111111111" as Address;
const OTHER = "0x2222222222222222222222222222222222222222" as Address;
const VAULT = "0x3333333333333333333333333333333333333333" as Address;
const TOKEN = "0x4444444444444444444444444444444444444444" as Address;
const RECIPIENT = "0x5555555555555555555555555555555555555555" as Address;
const HASH = `0x${"a".repeat(64)}` as Hash;
const NOW = BigInt(2_000_000_000);
const PENDING_SESSION: VaultPendingTransactionSession = {
  chainId: 97,
  vaultAddress: VAULT,
  agentAddress: AGENT,
  sessionId: BigInt(1),
};
const transferPreview: VaultAgentTransferPreview = {
  accountAddress: AGENT,
  chainId: 97,
  vaultAddress: VAULT,
  sessionId: BigInt(1),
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
    sessionId: BigInt(1),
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
  assert.equal(
    isVaultAgentTransferPreviewCurrent(transferPreview, {
      ...currentTransfer,
      sessionId: BigInt(2),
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

test("account or chain changes during wallet confirmation invalidate reuse but preserve submitted receipt tracking", async (t) => {
  for (const change of [
    { name: "account", identity: { accountAddress: OTHER, chainId: 97 } },
    { name: "network", identity: { accountAddress: AGENT, chainId: 56 } },
  ]) {
    await t.test(change.name, async () => {
      let identity = {
        accountAddress: AGENT,
        chainId: 97,
        vaultAddress: VAULT,
      };
      let resolveWalletRequest!: (hash: Hash) => void;
      let walletRequestOpened!: () => void;
      const walletOpened = new Promise<void>((resolve) => {
        walletRequestOpened = resolve;
      });
      const walletRequest = new Promise<Hash>((resolve) => {
        resolveWalletRequest = resolve;
      });
      const lock = createVaultSubmissionLock();
      const requestEpoch = createVaultRequestEpoch();
      const capturedEpoch = requestEpoch.current();
      let writeCalls = 0;
      let trackedHash: Hash | undefined;
      let receiptConfirmed = false;

      assert.equal(lock.tryAcquire(), true);
      const transaction = executeVaultTokenTransaction({
        assertAuthorized: () => {
          assert.equal(
            getVaultAgentWalletIdentityRestriction(
              {
                accountAddress: transferPreview.accountAddress,
                chainId: transferPreview.chainId,
                vaultAddress: transferPreview.vaultAddress,
              },
              identity,
            ),
            undefined,
          );
        },
        onBeforeWrite: () => {},
        write: () => {
          writeCalls += 1;
          walletRequestOpened();
          return walletRequest;
        },
        waitForReceipt: async () => {
          throw new Error("Receipt RPC temporarily unavailable.");
        },
        refetch: async () => {},
        onSubmitted: (hash) => {
          trackedHash = hash;
        },
        onReceiptConfirmed: () => {
          receiptConfirmed = true;
        },
      });

      await walletOpened;
      assert.equal(lock.tryAcquire(), false);
      identity = { ...identity, ...change.identity };
      requestEpoch.invalidate();
      resolveWalletRequest(HASH);

      await assert.rejects(transaction, /Receipt RPC temporarily unavailable/);
      lock.release();

      assert.equal(writeCalls, 1);
      assert.equal(trackedHash, HASH);
      assert.equal(receiptConfirmed, false);
      assert.equal(requestEpoch.isCurrent(capturedEpoch), false);
      assert.equal(
        isVaultAgentTransferPreviewCurrent(transferPreview, {
          connectedAddress: identity.accountAddress,
          chainId: identity.chainId,
          vaultAddress: identity.vaultAddress,
          sessionId: BigInt(1),
          tokenAddress: TOKEN,
          recipientAddress: RECIPIENT,
          amountInput: "1.25",
        }),
        false,
      );
      assert.equal(
        isVaultAgentTransferSubmittable({
          hasPreview: true,
          previewIsCurrent: false,
          hasUnconfirmedTransaction: true,
        }),
        false,
      );

      let staleRetryWrites = 0;
      await assert.rejects(
        executeVaultTokenTransaction({
          assertAuthorized: () => {
            const restriction = getVaultAgentWalletIdentityRestriction(
              {
                accountAddress: transferPreview.accountAddress,
                chainId: transferPreview.chainId,
                vaultAddress: transferPreview.vaultAddress,
              },
              identity,
            );
            if (restriction) throw new Error(restriction);
          },
          write: async () => {
            staleRetryWrites += 1;
            return HASH;
          },
          waitForReceipt: async () => ({ status: "success" }),
          refetch: async () => {},
        }),
        change.name === "account" ? /wallet changed/ : /network changed/,
      );
      assert.equal(staleRetryWrites, 0);
    });
  }
});

test("uncertain receipt tracking blocks duplicate writes and resolves success or revert on retry", async () => {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  };
  const storageKey = getVaultPendingTransactionStorageKey(VAULT);
  const runExclusive = async <T>(
    _lockName: string,
    operation: () => Promise<T>,
  ) => operation();
  assert.equal(
    (
      await reserveVaultPendingTransaction(
        storageKey,
        PENDING_SESSION,
        storage,
        runExclusive,
      )
    ).kind,
    "reserved",
  );
  let writeCalls = 0;
  let trackedHash: Hash | undefined;
  await assert.rejects(
    executeVaultTokenTransaction({
      assertAuthorized: () => {},
      write: async () => {
        writeCalls += 1;
        return HASH;
      },
      waitForReceipt: async () => {
        throw new Error("Receipt lookup timed out.");
      },
      refetch: async () => {},
      onSubmitted: async (hash) => {
        trackedHash = hash;
        await saveVaultPendingTransaction(
          storageKey,
          hash,
          PENDING_SESSION,
          storage,
          runExclusive,
        );
      },
    }),
    /Receipt lookup timed out/,
  );

  assert.equal(trackedHash, HASH);
  assert.deepEqual(readVaultPendingTransaction(storageKey, storage), {
    kind: "pending",
    record: {
      kind: "submitted",
      hash: HASH,
      session: PENDING_SESSION,
    },
  });
  let uncertain = await inspectVaultTransactionReceipt(async () => {
    throw new Error("Receipt is still unavailable.");
  });
  assert.equal(uncertain.kind, "unknown");
  assert.equal(
    isVaultAgentTransferSubmittable({
      hasPreview: true,
      previewIsCurrent: true,
      hasUnconfirmedTransaction: trackedHash !== undefined,
    }),
    false,
  );
  assert.equal(writeCalls, 1);
  assert.deepEqual(readVaultPendingTransaction(storageKey, storage), {
    kind: "pending",
    record: {
      kind: "submitted",
      hash: HASH,
      session: PENDING_SESSION,
    },
  });

  uncertain = await inspectVaultTransactionReceipt(async () => ({
    status: "success",
  }));
  assert.deepEqual(uncertain, { kind: "confirmed", status: "success" });
  assert.equal(
    (
      await clearVaultPendingTransaction(
        storageKey,
        { kind: "submitted", hash: HASH },
        storage,
        runExclusive,
      )
    ).success,
    true,
  );
  assert.deepEqual(readVaultPendingTransaction(storageKey, storage), {
    kind: "empty",
  });
  assert.equal(writeCalls, 1);

  assert.equal(
    (
      await reserveVaultPendingTransaction(
        storageKey,
        PENDING_SESSION,
        storage,
        runExclusive,
      )
    ).kind,
    "reserved",
  );
  await saveVaultPendingTransaction(
    storageKey,
    HASH,
    PENDING_SESSION,
    storage,
    runExclusive,
  );
  const reverted = await inspectVaultTransactionReceipt(async () => ({
    status: "reverted",
  }));
  assert.deepEqual(reverted, { kind: "confirmed", status: "reverted" });
  assert.equal(
    (
      await clearVaultPendingTransaction(
        storageKey,
        { kind: "submitted", hash: HASH },
        storage,
        runExclusive,
      )
    ).success,
    true,
  );
  assert.equal(writeCalls, 1);
});

test("persists the submission intent before writing, then tracks hashes by vault", async () => {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  };
  const storageKey = getVaultPendingTransactionStorageKey(VAULT);
  const runExclusive = async <T>(
    _lockName: string,
    operation: () => Promise<T>,
  ) => operation();

  assert.equal(
    (
      await reserveVaultPendingTransaction(
        storageKey,
        PENDING_SESSION,
        storage,
        runExclusive,
      )
    ).kind,
    "reserved",
  );
  assert.deepEqual(readVaultPendingTransaction(storageKey, storage), {
    kind: "pending",
    record: { kind: "requesting", session: PENDING_SESSION },
  });
  assert.equal(
    (
      await saveVaultPendingTransaction(
        storageKey,
        HASH,
        PENDING_SESSION,
        storage,
        runExclusive,
      )
    ).success,
    true,
  );
  assert.deepEqual(readVaultPendingTransaction(storageKey, storage), {
    kind: "pending",
    record: {
      kind: "submitted",
      hash: HASH,
      session: PENDING_SESSION,
    },
  });
  assert.notEqual(
    getVaultPendingTransactionStorageKey(OTHER),
    storageKey,
  );
  assert.equal(
    (
      await clearVaultPendingTransaction(
        storageKey,
        { kind: "submitted", hash: HASH },
        storage,
        runExclusive,
      )
    ).success,
    true,
  );
  assert.deepEqual(readVaultPendingTransaction(storageKey, storage), {
    kind: "empty",
  });
});

test("recovers an orphan only after its session is inactive or advanced", async () => {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  };
  const key = getVaultPendingTransactionStorageKey(VAULT);
  const runExclusive = async <T>(
    _lockName: string,
    operation: () => Promise<T>,
  ) => operation();
  assert.equal(
    (
      await reserveVaultPendingTransaction(
        key,
        PENDING_SESSION,
        storage,
        runExclusive,
      )
    ).kind,
    "reserved",
  );
  const requesting = readVaultPendingTransaction(key, storage);
  assert.equal(requesting.kind, "pending");
  if (requesting.kind !== "pending") throw new Error("Intent was not stored.");

  const activeSameSession = {
    chainId: 97,
    vaultAddress: VAULT,
    authorizedAgent: AGENT,
    permissionActive: true,
    sessionId: BigInt(1),
  };
  assert.match(
    getVaultPendingIntentRecoveryRestriction(
      requesting.record,
      activeSameSession,
    ) ?? "",
    /Revoke the original agent session/,
  );
  const denied = await recoverVaultPendingTransactionIntent(
    key,
    requesting.record,
    activeSameSession,
    storage,
    runExclusive,
  );
  assert.equal(denied.success, false);
  assert.deepEqual(readVaultPendingTransaction(key, storage), requesting);

  const revokedSameSession = {
    ...activeSameSession,
    permissionActive: false,
  };
  assert.equal(
    (
      await recoverVaultPendingTransactionIntent(
        key,
        requesting.record,
        revokedSameSession,
        storage,
        runExclusive,
      )
    ).success,
    true,
  );
  const recovered = readVaultPendingTransaction(key, storage);
  assert.equal(recovered.kind, "pending");
  if (recovered.kind !== "pending") throw new Error("Recovery marker missing.");
  assert.equal(recovered.record.kind, "recovered");

  const nextSession: VaultPendingTransactionSession = {
    ...PENDING_SESSION,
    sessionId: BigInt(2),
  };
  assert.equal(
    (
      await reserveVaultPendingTransaction(
        key,
        PENDING_SESSION,
        storage,
        runExclusive,
      )
    ).kind,
    "already-pending",
  );
  assert.equal(
    (
      await reserveVaultPendingTransaction(
        key,
        nextSession,
        storage,
        runExclusive,
      )
    ).kind,
    "reserved",
  );
  const staleHashWrite = await saveVaultPendingTransaction(
    key,
    HASH,
    PENDING_SESSION,
    storage,
    runExclusive,
  );
  assert.equal(staleHashWrite.success, false);
  const staleReceiptCleanup = await clearVaultPendingTransaction(
    key,
    { kind: "submitted", hash: HASH },
    storage,
    runExclusive,
  );
  assert.equal(staleReceiptCleanup.success, false);
  assert.deepEqual(readVaultPendingTransaction(key, storage), {
    kind: "pending",
    record: { kind: "requesting", session: nextSession },
  });
});

test("recovers an orphan after a new session has already been authorized", async () => {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  };
  const key = getVaultPendingTransactionStorageKey(VAULT);
  const runExclusive = async <T>(
    _lockName: string,
    operation: () => Promise<T>,
  ) => operation();
  await reserveVaultPendingTransaction(
    key,
    PENDING_SESSION,
    storage,
    runExclusive,
  );
  const requesting = readVaultPendingTransaction(key, storage);
  assert.equal(requesting.kind, "pending");
  if (requesting.kind !== "pending") throw new Error("Intent was not stored.");

  const rotatedSession = {
    chainId: 97,
    vaultAddress: VAULT,
    authorizedAgent: OTHER,
    permissionActive: true,
    sessionId: BigInt(2),
  };
  assert.equal(
    (
      await recoverVaultPendingTransactionIntent(
        key,
        requesting.record,
        rotatedSession,
        storage,
        runExclusive,
      )
    ).success,
    true,
  );
});

test("recovery and receipt cleanup failures preserve the current pending marker", async () => {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: () => {
      throw new Error("storage removal denied");
    },
  };
  const key = getVaultPendingTransactionStorageKey(VAULT);
  const runExclusive = async <T>(
    _lockName: string,
    operation: () => Promise<T>,
  ) => operation();
  await reserveVaultPendingTransaction(
    key,
    PENDING_SESSION,
    storage,
    runExclusive,
  );
  const requesting = readVaultPendingTransaction(key, storage);
  assert.equal(requesting.kind, "pending");
  if (requesting.kind !== "pending") throw new Error("Intent was not stored.");

  const brokenRecoveryStorage = {
    getItem: storage.getItem,
    setItem: () => {
      throw new Error("storage write denied");
    },
    removeItem: storage.removeItem,
  };
  const recovery = await recoverVaultPendingTransactionIntent(
    key,
    requesting.record,
    {
      chainId: 97,
      vaultAddress: VAULT,
      authorizedAgent: AGENT,
      permissionActive: false,
      sessionId: BigInt(1),
    },
    brokenRecoveryStorage,
    runExclusive,
  );
  assert.equal(recovery.success, false);
  assert.deepEqual(readVaultPendingTransaction(key, storage), requesting);

  await saveVaultPendingTransaction(
    key,
    HASH,
    PENDING_SESSION,
    storage,
    runExclusive,
  );
  const cleanup = await clearVaultPendingTransaction(
    key,
    { kind: "submitted", hash: HASH },
    storage,
    runExclusive,
  );
  assert.equal(cleanup.success, false);
  assert.deepEqual(readVaultPendingTransaction(key, storage), {
    kind: "pending",
    record: {
      kind: "submitted",
      hash: HASH,
      session: PENDING_SESSION,
    },
  });
});

test("serializes cross-tab reservations so only one tab can start a transfer", async () => {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  };
  const key = getVaultPendingTransactionStorageKey(VAULT);
  let lockHeld = false;
  const runExclusive = async <T>(
    _lockName: string,
    operation: () => Promise<T>,
  ): Promise<T | undefined> => {
    while (lockHeld) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    lockHeld = true;
    try {
      return await operation();
    } finally {
      lockHeld = false;
    }
  };

  const reservations = await Promise.all([
    reserveVaultPendingTransaction(key, PENDING_SESSION, storage, runExclusive),
    reserveVaultPendingTransaction(key, PENDING_SESSION, storage, runExclusive),
  ]);
  assert.deepEqual(
    reservations.map(({ kind }) => kind).sort(),
    ["already-pending", "reserved"],
  );
});

test("fails closed when durable reservation or cross-tab coordination is unavailable", async () => {
  const key = getVaultPendingTransactionStorageKey(VAULT);
  const malformedStorage = {
    getItem: () => "not-a-transaction-hash",
    setItem: () => {},
    removeItem: () => {},
  };
  const lockRunner = async <T>(
    _lockName: string,
    operation: () => Promise<T>,
  ) => operation();
  assert.equal(
    readVaultPendingTransaction(key, malformedStorage).kind,
    "invalid",
  );

  const unavailableStorage = {
    getItem: () => {
      throw new Error("storage denied");
    },
    setItem: () => {
      throw new Error("storage denied");
    },
    removeItem: () => {
      throw new Error("storage denied");
    },
  };
  assert.equal(
    readVaultPendingTransaction(key, unavailableStorage).kind,
    "invalid",
  );
  assert.equal(
    (
      await saveVaultPendingTransaction(
        key,
        HASH,
        PENDING_SESSION,
        unavailableStorage,
        lockRunner,
      )
    ).success,
    false,
  );
  assert.equal(
    (
      await clearVaultPendingTransaction(
        key,
        { kind: "submitted", hash: HASH },
        unavailableStorage,
        lockRunner,
      )
    ).success,
    false,
  );
  assert.deepEqual(
    await reserveVaultPendingTransaction(
      key,
      PENDING_SESSION,
      unavailableStorage,
      lockRunner,
    ),
    {
      kind: "error",
      message:
        "Browser storage is unavailable. Pending-transaction state cannot be verified, so transfers remain disabled.",
    },
  );
  let writeCalls = 0;
  await assert.rejects(
    executeVaultTokenTransaction({
      assertAuthorized: () => {},
      onBeforeWrite: async () => {
        const reservation = await reserveVaultPendingTransaction(
          key,
          PENDING_SESSION,
          unavailableStorage,
          lockRunner,
        );
        if (reservation.kind !== "reserved") {
          throw new Error(
            reservation.kind === "error"
              ? reservation.message
              : "A pending transfer already exists.",
          );
        }
      },
      write: async () => {
        writeCalls += 1;
        return HASH;
      },
      waitForReceipt: async () => ({ status: "success" }),
      refetch: async () => {},
    }),
    /Browser storage is unavailable/,
  );
  assert.equal(writeCalls, 0);
  assert.deepEqual(
    await reserveVaultPendingTransaction(
      key,
      PENDING_SESSION,
      undefined,
      async () => undefined,
    ),
    { kind: "busy" },
  );
  assert.equal(
    saveVaultPendingTransactionIntent(
      key,
      PENDING_SESSION,
      unavailableStorage,
    ).success,
    false,
  );
});
