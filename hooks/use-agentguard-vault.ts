"use client";

import { useQuery } from "@tanstack/react-query";
import { useAccount, useBlock, usePublicClient, useReadContract } from "wagmi";
import type { Address } from "viem";
import {
  AGENT_GUARD_VAULT_ADDRESS,
  AGENT_GUARD_VAULT_CHAIN_ID,
  agentGuardVaultAbi,
} from "@/lib/agentguard-vault";
import {
  readVaultOwner,
  verifyVaultDeployment,
} from "@/lib/vault-deployment-verification";

export type AgentGuardVaultStatus =
  | "not-configured"
  | "disconnected"
  | "unsupported-network"
  | "checking"
  | "read-error"
  | "ready";

export function useAgentGuardVault(tokenAddress?: Address) {
  const { address: accountAddress, chainId, isConnected } = useAccount();
  const publicClient = usePublicClient({
    chainId: AGENT_GUARD_VAULT_CHAIN_ID,
  });
  const deploymentQuery = useQuery({
    queryKey: [
      "agentguard-vault-deployment",
      AGENT_GUARD_VAULT_ADDRESS?.toLowerCase(),
      chainId,
      accountAddress?.toLowerCase(),
    ],
    enabled:
      Boolean(AGENT_GUARD_VAULT_ADDRESS) &&
      isConnected &&
      chainId === AGENT_GUARD_VAULT_CHAIN_ID,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    retry: 1,
    queryFn: async () => {
      if (!publicClient) {
        return { status: "rpc-unavailable" as const };
      }
      return verifyVaultDeployment({
        address: AGENT_GUARD_VAULT_ADDRESS,
        walletAddress: accountAddress,
        reader: {
          getChainId: () => publicClient.getChainId(),
          getCode: (address) => publicClient.getCode({ address }),
          readOwner: (address) =>
            readVaultOwner(address, (parameters) =>
              publicClient.readContract(parameters),
            ),
        },
      });
    },
  });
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

  let deploymentVerification = deploymentQuery.data;
  if (!AGENT_GUARD_VAULT_ADDRESS) {
    deploymentVerification = { status: "not-configured" };
  } else if (!isConnected || !accountAddress) {
    deploymentVerification = { status: "disconnected" };
  } else if (chainId !== AGENT_GUARD_VAULT_CHAIN_ID) {
    deploymentVerification = { status: "wrong-network" };
  } else if (deploymentQuery.isFetching || !deploymentVerification) {
    deploymentVerification = { status: "checking" };
  }

  return {
    address: AGENT_GUARD_VAULT_ADDRESS,
    chainId,
    isConnected,
    deploymentVerification,
    retryDeploymentVerification: deploymentQuery.refetch,
    isVerifyingDeployment: deploymentQuery.isFetching,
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
