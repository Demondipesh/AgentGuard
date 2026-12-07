import {
  decodeEventLog,
  getAddress,
  isAddress,
  toEventSelector,
  type Address,
  type Hash,
  type Hex,
} from "viem";
import {
  AGENT_GUARD_V2_DEPLOYMENT_STATUS,
  AGENT_GUARD_V2_VAULT_ADDRESS,
  AGENT_GUARD_V2_VAULT_CHAIN_ID,
  agentGuardV2VaultAbi,
  type AgentGuardV2DeploymentStatus,
} from "./agentguard-v2-vault";
import type { AgentGuardV2SessionStatus } from "./agentguard-v2-read";

export const AGENT_GUARD_V2_HISTORY_BLOCK_WINDOW = BigInt(100_000);

const SESSION_EVENT_TOPICS = new Set([
  toEventSelector("AgentSessionAuthorized(address,uint256,uint256)"),
  toEventSelector("AgentSessionRevoked(address,uint256,bool)"),
  toEventSelector(
    "AgentSessionInvalidated(address,uint256,uint256)",
  ),
]);

export type AgentGuardV2SessionEvent =
  | {
      eventName: "AgentSessionAuthorized";
      sessionId: bigint;
      agentAddress: Address;
      expiresAt: bigint;
      blockNumber: bigint;
      transactionHash: Hash;
      logIndex: number;
    }
  | {
      eventName: "AgentSessionRevoked";
      sessionId: bigint;
      agentAddress: Address;
      emergency: boolean;
      blockNumber: bigint;
      transactionHash: Hash;
      logIndex: number;
    }
  | {
      eventName: "AgentSessionInvalidated";
      sessionId: bigint;
      agentAddress: Address;
      invalidationGeneration: bigint;
      blockNumber: bigint;
      transactionHash: Hash;
      logIndex: number;
    };

export type AgentGuardV2SessionHistoryStatus =
  | "active"
  | "expired"
  | "revoked"
  | "invalidated"
  | "unknown";

export type AgentGuardV2SessionHistoryLog = {
  address: string;
  blockNumber: bigint | null;
  transactionHash: string | null;
  logIndex: number | null;
  data: Hex;
  topics: readonly Hex[];
};

export type AgentGuardV2SessionHistoryReader = {
  getChainId: () => Promise<number>;
  getBlockNumber: () => Promise<bigint>;
  getLogs: (
    address: Address,
    fromBlock: bigint,
    toBlock: bigint,
  ) => Promise<readonly AgentGuardV2SessionHistoryLog[]>;
};

type SessionHistoryCommon = {
  limitation: string;
  events: readonly AgentGuardV2SessionEvent[];
};

export type AgentGuardV2SessionHistoryResult =
  | (SessionHistoryCommon & {
      status: "checking";
    })
  | (SessionHistoryCommon & {
      status: "not-configured" | "not-deployed" | "invalid-address";
    })
  | (SessionHistoryCommon & {
      status: "wrong-network";
      actualChainId: number;
    })
  | (SessionHistoryCommon & {
      status: "rpc-unavailable";
      error: unknown;
      fromBlock?: bigint;
      toBlock?: bigint;
    })
  | (SessionHistoryCommon & {
      status: "ready";
      fromBlock: bigint;
      toBlock: bigint;
      malformedLogCount: number;
      currentSessionStatus: AgentGuardV2SessionHistoryStatus;
    });

type DecodedLogResult =
  | { status: "event"; event: AgentGuardV2SessionEvent }
  | { status: "unrelated" }
  | { status: "malformed" };

function isTransactionHash(value: string): value is Hash {
  return /^0x[0-9a-fA-F]{64}$/.test(value);
}

function decodeSessionLog(
  log: AgentGuardV2SessionHistoryLog,
  contractAddress: Address,
): DecodedLogResult {
  if (
    !isAddress(log.address) ||
    getAddress(log.address).toLowerCase() !== contractAddress.toLowerCase() ||
    !log.topics[0]
  ) {
    return { status: "malformed" };
  }
  if (!SESSION_EVENT_TOPICS.has(log.topics[0])) {
    return { status: "unrelated" };
  }
  if (
    log.blockNumber === null ||
    log.blockNumber < BigInt(0) ||
    log.logIndex === null ||
    !Number.isInteger(log.logIndex) ||
    log.logIndex < 0 ||
    !log.transactionHash ||
    !isTransactionHash(log.transactionHash)
  ) {
    return { status: "malformed" };
  }
  const topics = [log.topics[0], ...log.topics.slice(1)] as [Hex, ...Hex[]];

  try {
    const decoded = decodeEventLog({
      abi: agentGuardV2VaultAbi,
      data: log.data,
      topics,
      strict: true,
    });

    switch (decoded.eventName) {
      case "AgentSessionAuthorized": {
        const { agent, sessionId, expiresAt } = decoded.args;
        if (!isAddress(agent)) return { status: "malformed" };
        return {
          status: "event",
          event: {
            eventName: decoded.eventName,
            agentAddress: getAddress(agent),
            sessionId,
            expiresAt,
            blockNumber: log.blockNumber,
            transactionHash: log.transactionHash,
            logIndex: log.logIndex,
          },
        };
      }
      case "AgentSessionRevoked": {
        const { agent, sessionId, emergency } = decoded.args;
        if (!isAddress(agent) || typeof emergency !== "boolean") {
          return { status: "malformed" };
        }
        return {
          status: "event",
          event: {
            eventName: decoded.eventName,
            agentAddress: getAddress(agent),
            sessionId,
            emergency,
            blockNumber: log.blockNumber,
            transactionHash: log.transactionHash,
            logIndex: log.logIndex,
          },
        };
      }
      case "AgentSessionInvalidated": {
        const { agent, invalidatedSessionId, invalidationGeneration } =
          decoded.args;
        if (!isAddress(agent)) return { status: "malformed" };
        return {
          status: "event",
          event: {
            eventName: decoded.eventName,
            agentAddress: getAddress(agent),
            sessionId: invalidatedSessionId,
            invalidationGeneration,
            blockNumber: log.blockNumber,
            transactionHash: log.transactionHash,
            logIndex: log.logIndex,
          },
        };
      }
      default:
        return { status: "unrelated" };
    }
  } catch {
    return { status: "malformed" };
  }
}

export function deriveAgentGuardV2SessionHistoryStatus(
  events: readonly AgentGuardV2SessionEvent[],
  sessionId: bigint | undefined,
  currentStatus: AgentGuardV2SessionStatus | undefined,
): AgentGuardV2SessionHistoryStatus {
  if (sessionId === undefined || sessionId <= BigInt(0)) return "unknown";

  const relevantEvents = events.filter((event) => event.sessionId === sessionId);
  const latestEvent = relevantEvents[relevantEvents.length - 1];
  if (!latestEvent) return "unknown";

  if (latestEvent.eventName === "AgentSessionRevoked") return "revoked";
  if (latestEvent.eventName === "AgentSessionInvalidated") {
    return "invalidated";
  }
  if (currentStatus === "active") return "active";
  if (currentStatus === "expired") return "expired";
  return "unknown";
}

export async function readAgentGuardV2SessionHistory({
  address = AGENT_GUARD_V2_VAULT_ADDRESS,
  deploymentStatus = AGENT_GUARD_V2_DEPLOYMENT_STATUS,
  currentSessionId,
  currentStatus,
  reader,
}: {
  address?: string;
  deploymentStatus?: AgentGuardV2DeploymentStatus;
  currentSessionId?: bigint;
  currentStatus?: AgentGuardV2SessionStatus;
  reader: AgentGuardV2SessionHistoryReader;
}): Promise<AgentGuardV2SessionHistoryResult> {
  const noEvents: readonly AgentGuardV2SessionEvent[] = [];
  const limitedNotice =
    `History is limited to the most recent ${AGENT_GUARD_V2_HISTORY_BLOCK_WINDOW.toString()} blocks; older events are not queried.`;

  if (!address) {
    return {
      status: "not-configured",
      events: noEvents,
      limitation: "V2 contract address is not configured; no logs were queried.",
    };
  }
  if (deploymentStatus !== "DEPLOYED") {
    return {
      status: "not-deployed",
      events: noEvents,
      limitation: "V2 is not marked deployed; no logs were queried.",
    };
  }
  if (!isAddress(address)) {
    return {
      status: "invalid-address",
      events: noEvents,
      limitation: "Configured V2 address is invalid; no logs were queried.",
    };
  }

  const contractAddress = getAddress(address);
  let fromBlock: bigint | undefined;
  let toBlock: bigint | undefined;
  try {
    const chainId = await reader.getChainId();
    if (chainId !== AGENT_GUARD_V2_VAULT_CHAIN_ID) {
      return {
        status: "wrong-network",
        actualChainId: chainId,
        events: noEvents,
        limitation: `Wrong chain ${chainId}; V2 history is only read on chain ${AGENT_GUARD_V2_VAULT_CHAIN_ID}.`,
      };
    }

    toBlock = await reader.getBlockNumber();
    if (toBlock < BigInt(0)) {
      throw new Error("The RPC returned an invalid latest block number.");
    }
    fromBlock =
      toBlock + BigInt(1) > AGENT_GUARD_V2_HISTORY_BLOCK_WINDOW
        ? toBlock - AGENT_GUARD_V2_HISTORY_BLOCK_WINDOW + BigInt(1)
        : BigInt(0);

    const logs = await reader.getLogs(contractAddress, fromBlock, toBlock);
    if (!Array.isArray(logs)) {
      throw new Error("The RPC returned an invalid event log response.");
    }

    const events: AgentGuardV2SessionEvent[] = [];
    let malformedLogCount = 0;
    for (const log of logs) {
      const decoded = decodeSessionLog(log, contractAddress);
      if (decoded.status === "event") events.push(decoded.event);
      if (decoded.status === "malformed") malformedLogCount += 1;
    }
    events.sort(
      (left, right) =>
        left.blockNumber < right.blockNumber
          ? -1
          : left.blockNumber > right.blockNumber
            ? 1
            : left.logIndex - right.logIndex,
    );

    return {
      status: "ready",
      events,
      fromBlock,
      toBlock,
      malformedLogCount,
      currentSessionStatus: deriveAgentGuardV2SessionHistoryStatus(
        events,
        currentSessionId,
        currentStatus,
      ),
      limitation: `${limitedNotice} This is not a complete contract history.`,
    };
  } catch (error) {
    return {
      status: "rpc-unavailable",
      error,
      events: noEvents,
      fromBlock,
      toBlock,
      limitation:
        "The recent-range log query failed or was restricted by the provider; history is unavailable and completeness cannot be claimed.",
    };
  }
}
