
"use client";

import { useAccount, useReadContract } from "wagmi";
import {
  AGENT_ID_CHAIN_ID,
  AGENT_ID_REGISTRY_ADDRESS,
  agentIdAbi,
} from "@/lib/agent-id";

export type AgentIdStatus =
  | "not-connected"
  | "unsupported-network"
  | "checking"
  | "detected"
  | "not-detected"
  | "unavailable";

export function useAgentIdVerification() {
  const { address, chainId, isConnected } = useAccount();
  const isSupportedNetwork = chainId === AGENT_ID_CHAIN_ID;

  const query = useReadContract({
    address: AGENT_ID_REGISTRY_ADDRESS,
    abi: agentIdAbi,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    chainId: AGENT_ID_CHAIN_ID,
    query: {
      enabled: isConnected && Boolean(address) && isSupportedNetwork,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  });

  let status: AgentIdStatus;

  if (!isConnected || !address) {
    status = "not-connected";
  } else if (!isSupportedNetwork) {
    status = "unsupported-network";
  } else if (query.error) {
    status = "unavailable";
  } else if (query.data !== undefined) {
    status = query.data > BigInt(0) ? "detected" : "not-detected";
  } else {
    status = "checking";
  }

  return {
    address,
    chainId,
    status,
    error: query.error,
    isRefetching: query.isRefetching,
    retry: query.refetch,
  };
}
