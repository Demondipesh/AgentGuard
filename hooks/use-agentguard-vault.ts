"use client";

import { useAccount, useBlock, useReadContract } from "wagmi";
import type { Address } from "viem";
import {
  AGENT_GUARD_VAULT_ADDRESS,
  AGENT_GUARD_VAULT_CHAIN_ID,
  agentGuardVaultAbi,
} from "@/lib/agentguard-vault";

export type AgentGuardVaultStatus =
  | "not-configured"
  | "disconnected"
  | "unsupported-network"
  | "checking"
  | "read-error"
  | "ready";

export function useAgentGuardVault(tokenAddress?: Address) {
  const { chainId, isConnected } = useAccount();
  const canRead =
    Boolean(AGENT_GUARD_VAULT_ADDRESS) &&
    isConnected &&
    chainId === AGENT_GUARD_VAULT_CHAIN_ID;
  const query = {
    enabled: canRead,
    retry: 1,
    refetchOnWindowFocus: false,
  };
  const block = useBlock({
    chainId: AGENT_GUARD_VAULT_CHAIN_ID,
    watch: canRead,
    query,
  });
  const tokenQuery = {
    ...query,
    enabled: canRead && Boolean(tokenAddress),
  };
  const owner = useReadContract({
    address: AGENT_GUARD_VAULT_ADDRESS,
    abi: agentGuardVaultAbi,
    functionName: "owner",
    chainId: AGENT_GUARD_VAULT_CHAIN_ID,
    query,
  });
  const authorizedAgent = useReadContract({
    address: AGENT_GUARD_VAULT_ADDRESS,
    abi: agentGuardVaultAbi,
    functionName: "authorizedAgent",
    chainId: AGENT_GUARD_VAULT_CHAIN_ID,
    query,
  });
  const permissionActive = useReadContract({
    address: AGENT_GUARD_VAULT_ADDRESS,
    abi: agentGuardVaultAbi,
    functionName: "permissionActive",
    chainId: AGENT_GUARD_VAULT_CHAIN_ID,
    query,
  });
  const permissionExpiresAt = useReadContract({
    address: AGENT_GUARD_VAULT_ADDRESS,
    abi: agentGuardVaultAbi,
    functionName: "permissionExpiresAt",
    chainId: AGENT_GUARD_VAULT_CHAIN_ID,
    query,
  });
  const maxSpendingLimit = useReadContract({
    address: AGENT_GUARD_VAULT_ADDRESS,
    abi: agentGuardVaultAbi,
    functionName: "maxSpendingLimit",
    args: tokenAddress ? [tokenAddress] : undefined,
    chainId: AGENT_GUARD_VAULT_CHAIN_ID,
    query: tokenQuery,
  });
  const tokenAllowed = useReadContract({
    address: AGENT_GUARD_VAULT_ADDRESS,
    abi: agentGuardVaultAbi,
    functionName: "tokenAllowed",
    args: tokenAddress ? [tokenAddress] : undefined,
    chainId: AGENT_GUARD_VAULT_CHAIN_ID,
    query: tokenQuery,
  });
  const spendingUsed = useReadContract({
    address: AGENT_GUARD_VAULT_ADDRESS,
    abi: agentGuardVaultAbi,
    functionName: "spendingUsed",
    args: tokenAddress ? [tokenAddress] : undefined,
    chainId: AGENT_GUARD_VAULT_CHAIN_ID,
    query: tokenQuery,
  });
  const sessionId = useReadContract({
    address: AGENT_GUARD_VAULT_ADDRESS,
    abi: agentGuardVaultAbi,
    functionName: "sessionId",
    chainId: AGENT_GUARD_VAULT_CHAIN_ID,
    query,
  });

  const coreReads = [
    block,
    owner,
    authorizedAgent,
    permissionActive,
    permissionExpiresAt,
    sessionId,
  ];
  const tokenReads = tokenAddress
    ? [maxSpendingLimit, tokenAllowed, spendingUsed]
    : [];
  const reads = [...coreReads, ...tokenReads];
  const error = reads.find((read) => read.error)?.error;
  const isRefetching = reads.some((read) => read.isRefetching);
  const isLoading = reads.some((read) => read.isPending);
  const hasAllData = reads.every((read) => read.data !== undefined);

  let status: AgentGuardVaultStatus;
  if (!AGENT_GUARD_VAULT_ADDRESS) {
    status = "not-configured";
  } else if (!isConnected) {
    status = "disconnected";
  } else if (chainId !== AGENT_GUARD_VAULT_CHAIN_ID) {
    status = "unsupported-network";
  } else if (error) {
    status = "read-error";
  } else if (isLoading || !hasAllData) {
    status = "checking";
  } else {
    status = "ready";
  }

  const refetch = async (): Promise<{ error?: unknown }> => {
    const results = await Promise.all(reads.map((read) => read.refetch()));
    const failedRead = results.find((result) => result.error)?.error;
    return failedRead ? { error: failedRead } : {};
  };

  const retry = () => {
    void refetch();
  };

  return {
    address: AGENT_GUARD_VAULT_ADDRESS,
    chainId,
    isConnected,
    status,
    error,
    isRefetching,
    blockTimestamp: block.data?.timestamp,
    owner: owner.data,
    authorizedAgent: authorizedAgent.data,
    permissionActive: permissionActive.data,
    permissionExpiresAt: permissionExpiresAt.data,
    maxSpendingLimit: tokenAddress ? maxSpendingLimit.data : undefined,
    tokenAllowed: tokenAddress ? tokenAllowed.data : undefined,
    spendingUsed: tokenAddress ? spendingUsed.data : undefined,
    sessionId: sessionId.data,
    refetch,
    retry,
  };
}
