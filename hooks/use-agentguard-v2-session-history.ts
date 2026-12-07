"use client";

import { useQuery } from "@tanstack/react-query";
import { usePublicClient } from "wagmi";
import {
  AGENT_GUARD_V2_DEPLOYMENT_STATUS,
  AGENT_GUARD_V2_VAULT_ADDRESS,
  AGENT_GUARD_V2_VAULT_CHAIN_ID,
} from "@/lib/agentguard-v2-vault";
import type { AgentGuardV2SessionStatus } from "@/lib/agentguard-v2-read";
import {
  readAgentGuardV2SessionHistory,
  type AgentGuardV2SessionHistoryReader,
  type AgentGuardV2SessionHistoryResult,
} from "@/lib/agentguard-v2-session-history";

function createReader(
  client: NonNullable<ReturnType<typeof usePublicClient>>,
): AgentGuardV2SessionHistoryReader {
  return {
    getChainId: () => client.getChainId(),
    getBlockNumber: () => client.getBlockNumber(),
    getLogs: (address, fromBlock, toBlock) =>
      client.getLogs({ address, fromBlock, toBlock }),
  };
}

export function useAgentGuardV2SessionHistory({
  currentSessionId,
  currentStatus,
}: {
  currentSessionId?: bigint;
  currentStatus?: AgentGuardV2SessionStatus;
} = {}): {
  result: AgentGuardV2SessionHistoryResult;
  isLoading: boolean;
  isRefetching: boolean;
  refetch: () => Promise<unknown>;
} {
  const client = usePublicClient({ chainId: AGENT_GUARD_V2_VAULT_CHAIN_ID });
  const canRead =
    Boolean(AGENT_GUARD_V2_VAULT_ADDRESS) &&
    AGENT_GUARD_V2_DEPLOYMENT_STATUS === "DEPLOYED";
  const query = useQuery({
    queryKey: [
      "agentguard-v2-session-history",
      AGENT_GUARD_V2_VAULT_ADDRESS?.toLowerCase(),
      currentSessionId?.toString(),
      currentStatus,
    ],
    enabled: canRead,
    retry: 1,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      if (!client) {
        return {
          status: "rpc-unavailable" as const,
          events: [],
          error: new Error("BNB Smart Chain Mainnet RPC client is unavailable."),
          limitation:
            "The recent-range log query could not start; history is unavailable.",
        };
      }

      return readAgentGuardV2SessionHistory({
        currentSessionId,
        currentStatus,
        reader: createReader(client),
      });
    },
  });

  const result: AgentGuardV2SessionHistoryResult =
    query.data ??
    (!AGENT_GUARD_V2_VAULT_ADDRESS
      ? {
          status: "not-configured",
          events: [],
          limitation:
            "V2 contract address is not configured; no logs were queried.",
        }
      : AGENT_GUARD_V2_DEPLOYMENT_STATUS !== "DEPLOYED"
        ? {
            status: "not-deployed",
            events: [],
            limitation: "V2 is not marked deployed; no logs were queried.",
          }
        : {
            status: "checking",
            events: [],
            limitation: "The recent-range log query has not completed.",
          });

  return {
    result,
    isLoading: query.isPending && canRead,
    isRefetching: query.isRefetching,
    refetch: query.refetch,
  };
}
