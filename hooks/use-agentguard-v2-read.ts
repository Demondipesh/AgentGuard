"use client";

import { useQuery } from "@tanstack/react-query";
import { usePublicClient } from "wagmi";
import type { Address } from "viem";
import { agentIdAbi } from "@/lib/agent-id";
import {
  AGENT_GUARD_V2_DEPLOYMENT_STATUS,
  AGENT_GUARD_V2_VAULT_ADDRESS,
  AGENT_GUARD_V2_VAULT_CHAIN_ID,
  agentGuardV2VaultAbi,
} from "@/lib/agentguard-v2-vault";
import {
  readAgentGuardV2Vault,
  type AgentGuardV2ReadResult,
  type AgentGuardV2VaultReader,
} from "@/lib/agentguard-v2-read";

function createReader(
  client: NonNullable<ReturnType<typeof usePublicClient>>,
): AgentGuardV2VaultReader {
  return {
    getChainId: () => client.getChainId(),
    getCode: (address) => client.getCode({ address }),
    getBlockTimestamp: async () =>
      (await client.getBlock({ blockTag: "latest" })).timestamp,
    readOwner: (address) =>
      client.readContract({
        address,
        abi: agentGuardV2VaultAbi,
        functionName: "owner",
      }),
    readRegistryAddress: (address) =>
      client.readContract({
        address,
        abi: agentGuardV2VaultAbi,
        functionName: "AGENT_ID_REGISTRY",
      }),
    readMaxSessionDuration: (address) =>
      client.readContract({
        address,
        abi: agentGuardV2VaultAbi,
        functionName: "MAX_SESSION_DURATION",
      }),
    readAuthorizedAgent: (address) =>
      client.readContract({
        address,
        abi: agentGuardV2VaultAbi,
        functionName: "authorizedAgent",
      }),
    readPermissionActive: (address) =>
      client.readContract({
        address,
        abi: agentGuardV2VaultAbi,
        functionName: "permissionActive",
      }),
    readPermissionExpiresAt: (address) =>
      client.readContract({
        address,
        abi: agentGuardV2VaultAbi,
        functionName: "permissionExpiresAt",
      }),
    readSessionId: (address) =>
      client.readContract({
        address,
        abi: agentGuardV2VaultAbi,
        functionName: "sessionId",
      }),
    readAgentIdBalance: (registry, agent) =>
      client.readContract({
        address: registry,
        abi: agentIdAbi,
        functionName: "balanceOf",
        args: [agent],
      }),
    readTokenAllowed: (address, token) =>
      client.readContract({
        address,
        abi: agentGuardV2VaultAbi,
        functionName: "tokenAllowed",
        args: [token],
      }),
    readMaxSpendingLimit: (address, token) =>
      client.readContract({
        address,
        abi: agentGuardV2VaultAbi,
        functionName: "maxSpendingLimit",
        args: [token],
      }),
    readSpendingUsed: (address, token) =>
      client.readContract({
        address,
        abi: agentGuardV2VaultAbi,
        functionName: "spendingUsed",
        args: [token],
      }),
    readRecipientAllowed: (address, recipient) =>
      client.readContract({
        address,
        abi: agentGuardV2VaultAbi,
        functionName: "recipientAllowed",
        args: [recipient],
      }),
  };
}

export function useAgentGuardV2Read({
  tokenAddress,
  recipientAddress,
}: {
  tokenAddress?: Address;
  recipientAddress?: Address;
} = {}): {
  result: AgentGuardV2ReadResult;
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
      "agentguard-v2-vault-read",
      AGENT_GUARD_V2_VAULT_ADDRESS?.toLowerCase(),
      tokenAddress?.toLowerCase(),
      recipientAddress?.toLowerCase(),
    ],
    enabled: canRead,
    retry: 1,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      if (!client) {
        return {
          status: "rpc-unavailable" as const,
          error: new Error("BNB Smart Chain Mainnet RPC client is unavailable."),
        };
      }

      return readAgentGuardV2Vault({
        tokenAddress,
        recipientAddress,
        reader: createReader(client),
      });
    },
  });

  const result: AgentGuardV2ReadResult =
    query.data ??
    (!AGENT_GUARD_V2_VAULT_ADDRESS
      ? { status: "not-configured" }
      : AGENT_GUARD_V2_DEPLOYMENT_STATUS !== "DEPLOYED"
        ? { status: "not-deployed" }
        : { status: "checking" });

  return {
    result,
    isLoading: query.isPending && canRead,
    isRefetching: query.isRefetching,
    refetch: query.refetch,
  };
}
