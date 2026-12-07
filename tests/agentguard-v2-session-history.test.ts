import assert from "node:assert/strict";
import test from "node:test";
import {
  encodeAbiParameters,
  encodeEventTopics,
  type Address,
  type Hash,
  type Hex,
} from "viem";
import {
  AGENT_GUARD_VAULT_ADDRESS,
  AGENT_GUARD_VAULT_CHAIN_ID,
} from "../lib/agentguard-vault";
import {
  AGENT_GUARD_V2_HISTORY_BLOCK_WINDOW,
  deriveAgentGuardV2SessionHistoryStatus,
  readAgentGuardV2SessionHistory,
  type AgentGuardV2SessionEvent,
  type AgentGuardV2SessionHistoryLog,
  type AgentGuardV2SessionHistoryReader,
} from "../lib/agentguard-v2-session-history";
import { agentGuardV2VaultAbi } from "../lib/agentguard-v2-vault";

const VAULT = "0x2222222222222222222222222222222222222222" as Address;
const AGENT = "0x4444444444444444444444444444444444444444" as Address;
const OTHER = "0x7777777777777777777777777777777777777777" as Address;
const TRANSACTION = `0x${"a".repeat(64)}` as Hash;
const SECOND_TRANSACTION = `0x${"b".repeat(64)}` as Hash;

function createReader(
  overrides: Partial<AgentGuardV2SessionHistoryReader> = {},
): AgentGuardV2SessionHistoryReader {
  return {
    getChainId: async () => 56,
    getBlockNumber: async () => BigInt(500_000),
    getLogs: async () => [],
    ...overrides,
  };
}

function makeLog({
  address = VAULT,
  blockNumber = BigInt(450_000),
  transactionHash = TRANSACTION,
  logIndex = 0,
  topics,
  data = "0x",
}: {
  address?: Address;
  blockNumber?: bigint | null;
  transactionHash?: string | null;
  logIndex?: number | null;
  topics: readonly [Hex, ...Hex[]];
  data?: Hex;
}): AgentGuardV2SessionHistoryLog {
  return {
    address,
    blockNumber,
    transactionHash,
    logIndex,
    topics,
    data,
  };
}

function authorizationLog({
  sessionId = BigInt(7),
  blockNumber = BigInt(450_000),
  transactionHash = TRANSACTION,
  logIndex = 0,
}: {
  sessionId?: bigint;
  blockNumber?: bigint;
  transactionHash?: string;
  logIndex?: number;
} = {}): AgentGuardV2SessionHistoryLog {
  return makeLog({
    blockNumber,
    transactionHash,
    logIndex,
    topics: encodeEventTopics({
      abi: agentGuardV2VaultAbi,
      eventName: "AgentSessionAuthorized",
      args: { agent: AGENT, sessionId },
    }) as readonly [Hex, ...Hex[]],
    data: encodeAbiParameters([{ type: "uint256" }], [BigInt(1_800_000_000)]),
  });
}

function revokedLog({
  sessionId = BigInt(7),
  emergency = false,
  blockNumber = BigInt(450_001),
  transactionHash = SECOND_TRANSACTION,
  logIndex = 0,
}: {
  sessionId?: bigint;
  emergency?: boolean;
  blockNumber?: bigint;
  transactionHash?: string;
  logIndex?: number;
} = {}): AgentGuardV2SessionHistoryLog {
  return makeLog({
    blockNumber,
    transactionHash,
    logIndex,
    topics: encodeEventTopics({
      abi: agentGuardV2VaultAbi,
      eventName: "AgentSessionRevoked",
      args: { agent: AGENT, sessionId },
    }) as readonly [Hex, ...Hex[]],
    data: encodeAbiParameters([{ type: "bool" }], [emergency]),
  });
}

function invalidatedLog({
  invalidatedSessionId = BigInt(7),
  invalidationGeneration = BigInt(8),
  blockNumber = BigInt(450_002),
}: {
  invalidatedSessionId?: bigint;
  invalidationGeneration?: bigint;
  blockNumber?: bigint;
} = {}): AgentGuardV2SessionHistoryLog {
  return makeLog({
    blockNumber,
    logIndex: 0,
    topics: encodeEventTopics({
      abi: agentGuardV2VaultAbi,
      eventName: "AgentSessionInvalidated",
      args: {
        agent: AGENT,
        invalidatedSessionId,
        invalidationGeneration,
      },
    }) as readonly [Hex, ...Hex[]],
  });
}

const deployedVault = {
  address: VAULT,
  deploymentStatus: "DEPLOYED" as const,
};

test("decodes the exact authorization, revocation and invalidation events", async () => {
  const result = await readAgentGuardV2SessionHistory({
    ...deployedVault,
    currentSessionId: BigInt(7),
    currentStatus: "active",
    reader: createReader({
      getLogs: async () => [
        authorizationLog(),
        revokedLog({ emergency: true }),
        invalidatedLog(),
      ],
    }),
  });

  assert.equal(result.status, "ready");
  if (result.status !== "ready") return;
  assert.equal(result.events.length, 3);
  assert.deepEqual(
    result.events.map((event) => event.eventName),
    [
      "AgentSessionAuthorized",
      "AgentSessionRevoked",
      "AgentSessionInvalidated",
    ],
  );
  assert.deepEqual(
    result.events.map((event) => event.sessionId),
    [BigInt(7), BigInt(7), BigInt(7)],
  );
  assert.deepEqual(
    result.events.map((event) => event.agentAddress),
    [AGENT, AGENT, AGENT],
  );
  assert.deepEqual(
    result.events.map((event) => event.blockNumber),
    [BigInt(450_000), BigInt(450_001), BigInt(450_002)],
  );
  assert.deepEqual(
    result.events.map((event) => event.transactionHash),
    [TRANSACTION, SECOND_TRANSACTION, TRANSACTION],
  );
  assert.equal(
    result.events[0].eventName === "AgentSessionAuthorized" &&
      result.events[0].expiresAt,
    BigInt(1_800_000_000),
  );
  assert.equal(
    result.events[1].eventName === "AgentSessionRevoked" &&
      result.events[1].emergency,
    true,
  );
  assert.equal(
    result.events[2].eventName === "AgentSessionInvalidated" &&
      result.events[2].invalidationGeneration,
    BigInt(8),
  );
});

test("derives current status from matching events, not current state alone", () => {
  const decodedEvents = [
    {
      eventName: "AgentSessionAuthorized",
      sessionId: BigInt(7),
      agentAddress: AGENT,
      expiresAt: BigInt(1_800_000_000),
      blockNumber: BigInt(450_000),
      transactionHash: TRANSACTION,
      logIndex: 0,
    },
    {
      eventName: "AgentSessionRevoked",
      sessionId: BigInt(7),
      agentAddress: AGENT,
      emergency: false,
      blockNumber: BigInt(450_001),
      transactionHash: SECOND_TRANSACTION,
      logIndex: 0,
    },
    {
      eventName: "AgentSessionInvalidated",
      sessionId: BigInt(8),
      agentAddress: AGENT,
      invalidationGeneration: BigInt(9),
      blockNumber: BigInt(450_002),
      transactionHash: TRANSACTION,
      logIndex: 0,
    },
  ] satisfies AgentGuardV2SessionEvent[];

  assert.equal(
    deriveAgentGuardV2SessionHistoryStatus(
      decodedEvents.slice(0, 1),
      BigInt(7),
      "active",
    ),
    "active",
  );
  assert.equal(
    deriveAgentGuardV2SessionHistoryStatus(
      decodedEvents.slice(0, 2),
      BigInt(7),
      "inactive",
    ),
    "revoked",
  );
  assert.equal(
    deriveAgentGuardV2SessionHistoryStatus(
      decodedEvents.slice(0, 1),
      BigInt(8),
      "active",
    ),
    "unknown",
  );
  assert.equal(
    deriveAgentGuardV2SessionHistoryStatus(
      decodedEvents.slice(2),
      BigInt(8),
      "not-authorized",
    ),
    "invalidated",
  );
  assert.equal(
    deriveAgentGuardV2SessionHistoryStatus(
      decodedEvents.slice(2),
      BigInt(9),
      "active",
    ),
    "unknown",
  );
  assert.equal(
    deriveAgentGuardV2SessionHistoryStatus([], BigInt(7), "active"),
    "unknown",
  );
  assert.equal(
    deriveAgentGuardV2SessionHistoryStatus(
      decodedEvents.slice(0, 1),
      BigInt(7),
      "expired",
    ),
    "expired",
  );
});

test("invalidation matches only invalidatedSessionId and keeps generation as metadata", () => {
  const invalidation = {
    eventName: "AgentSessionInvalidated",
    sessionId: BigInt(8),
    agentAddress: AGENT,
    invalidationGeneration: BigInt(9),
    blockNumber: BigInt(450_002),
    transactionHash: TRANSACTION,
    logIndex: 0,
  } satisfies AgentGuardV2SessionEvent;

  assert.equal(
    deriveAgentGuardV2SessionHistoryStatus(
      [invalidation],
      BigInt(8),
      "inactive",
    ),
    "invalidated",
  );
  assert.equal(
    deriveAgentGuardV2SessionHistoryStatus(
      [{ ...invalidation, invalidationGeneration: BigInt(10) }],
      BigInt(8),
      "inactive",
    ),
    "invalidated",
  );
  assert.equal(
    deriveAgentGuardV2SessionHistoryStatus(
      [invalidation],
      BigInt(9),
      "active",
    ),
    "unknown",
  );
  assert.equal(
    deriveAgentGuardV2SessionHistoryStatus([], BigInt(9), "active"),
    "unknown",
  );
});

test("returns empty history with an explicit bounded block range", async () => {
  let queriedAddress: Address | undefined;
  let queriedRange: [bigint, bigint] | undefined;
  const result = await readAgentGuardV2SessionHistory({
    ...deployedVault,
    reader: createReader({
      getLogs: async (address, fromBlock, toBlock) => {
        queriedAddress = address;
        queriedRange = [fromBlock, toBlock];
        return [];
      },
    }),
  });

  assert.equal(result.status, "ready");
  assert.deepEqual(queriedRange, [
    BigInt(500_001) - AGENT_GUARD_V2_HISTORY_BLOCK_WINDOW,
    BigInt(500_000),
  ]);
  assert.equal(queriedAddress, VAULT);
  if (result.status === "ready") {
    assert.deepEqual(result.events, []);
    assert.equal(result.currentSessionStatus, "unknown");
    assert.match(result.limitation, /older events are not queried/);
    assert.match(result.limitation, /not a complete contract history/);
  }
});

test("ignores malformed and unrelated logs without fabricating events", async () => {
  const badPayload = authorizationLog();
  const malformed: AgentGuardV2SessionHistoryLog = {
    ...badPayload,
    data: "0x12",
  };
  const wrongContract: AgentGuardV2SessionHistoryLog = {
    ...authorizationLog({ sessionId: BigInt(99) }),
    address: OTHER,
  };
  const unrelated = makeLog({
    topics: encodeEventTopics({
      abi: agentGuardV2VaultAbi,
      eventName: "VaultInitialized",
      args: {
        owner: AGENT,
        registry: OTHER,
      },
    }) as readonly [Hex, ...Hex[]],
  });

  const result = await readAgentGuardV2SessionHistory({
    ...deployedVault,
    reader: createReader({
      getLogs: async () => [malformed, wrongContract, unrelated],
    }),
  });

  assert.equal(result.status, "ready");
  if (result.status === "ready") {
    assert.deepEqual(result.events, []);
    assert.equal(result.malformedLogCount, 2);
  }
});

test("fails safely for missing or unconfirmed V2 deployment without querying logs", async () => {
  let logsQueried = false;
  const reader = createReader({
    getLogs: async () => {
      logsQueried = true;
      return [];
    },
  });

  const missing = await readAgentGuardV2SessionHistory({ reader });
  const undeployed = await readAgentGuardV2SessionHistory({
    ...deployedVault,
    deploymentStatus: "NOT_DEPLOYED",
    reader,
  });

  assert.equal(missing.status, "not-configured");
  assert.equal(undeployed.status, "not-deployed");
  assert.equal(logsQueried, false);
});

test("rejects a wrong RPC chain before requesting logs", async () => {
  let logsQueried = false;
  const result = await readAgentGuardV2SessionHistory({
    ...deployedVault,
    reader: createReader({
      getChainId: async () => 97,
      getLogs: async () => {
        logsQueried = true;
        return [];
      },
    }),
  });

  assert.equal(result.status, "wrong-network");
  assert.equal(logsQueried, false);
});

test("reports provider log restrictions without claiming complete history", async () => {
  const result = await readAgentGuardV2SessionHistory({
    ...deployedVault,
    reader: createReader({
      getLogs: async () => {
        throw new Error("eth_getLogs block range too large");
      },
    }),
  });

  assert.equal(result.status, "rpc-unavailable");
  if (result.status === "rpc-unavailable") {
    assert.match(
      (result.error as Error).message,
      /eth_getLogs block range too large/,
    );
    assert.match(result.limitation, /restricted by the provider/);
    assert.equal(result.fromBlock, BigInt(400_001));
    assert.equal(result.toBlock, BigInt(500_000));
  }
});

test("keeps V2 history separate from the V1 Testnet deployment", async () => {
  let logsQueried = false;
  const result = await readAgentGuardV2SessionHistory({
    reader: createReader({
      getLogs: async () => {
        logsQueried = true;
        return [];
      },
    }),
  });

  assert.equal(AGENT_GUARD_VAULT_CHAIN_ID, 97);
  assert.ok(AGENT_GUARD_VAULT_ADDRESS);
  assert.equal(result.status, "not-configured");
  assert.equal(logsQueried, false);
});
