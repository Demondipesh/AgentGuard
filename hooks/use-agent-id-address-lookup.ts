
"use client";

import { useReadContract } from "wagmi";
import { isAddress, type Address } from "viem";
import {
  AGENT_ID_CHAIN_ID,
  AGENT_ID_REGISTRY_ADDRESS,
  agentIdAbi,
} from "@/lib/agent-id";

export type AddressLookupStatus =
  | "idle"
  | "invalid"
  | "checking"
  | "detected"
  | "not-detected"
  | "unavailable";

export function useAgentIdAddressLookup(address?: string) {
  const validAddress =
    address && isAddress(address)
      ? (address as Address)
      : undefined;

  const query = useReadContract({
    address: AGENT_ID_REGISTRY_ADDRESS,
    abi: agentIdAbi,
    functionName: "balanceOf",
    args: validAddress ? [validAddress] : undefined,
    chainId: AGENT_ID_CHAIN_ID,
    query: {
      enabled: Boolean(validAddress),
      retry: 1,
      refetchOnWindowFocus: false,
    },
  });

  let status: AddressLookupStatus;

  if (!address) {
    status = "idle";
  } else if (!validAddress) {
    status = "invalid";
  } else if (query.error) {
    status = "unavailable";
  } else if (query.data !== undefined) {
    status = query.data > BigInt(0) ? "detected" : "not-detected";
  } else {
    status = "checking";
  }

  return {
    status,
    balance: query.data,
    error: query.error,
    isRefetching: query.isRefetching,
    retry: query.refetch,
  };
}
