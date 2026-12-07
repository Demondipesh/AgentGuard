import { getAddress, isAddress, type Address, type Hex } from "viem";
import { AGENT_ID_REGISTRY_ADDRESS } from "./agent-id";
import {
  AGENT_GUARD_V2_DEPLOYMENT_STATUS,
  AGENT_GUARD_V2_VAULT_ADDRESS,
  AGENT_GUARD_V2_VAULT_CHAIN_ID,
  type AgentGuardV2DeploymentStatus,
} from "./agentguard-v2-vault";

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

export type AgentGuardV2SessionStatus =
  | "not-authorized"
  | "active"
  | "expired"
  | "inactive"
  | "unknown";

export type AgentGuardV2AddressRead<T> =
  | { status: "not-requested"; value?: undefined }
  | { status: "invalid-address"; value?: undefined }
  | { status: "unavailable"; error: unknown; value?: undefined }
  | { status: "read"; value: T };

export type AgentGuardV2AgentIdEligibility =
  | { status: "not-applicable" }
  | { status: "unavailable"; error: unknown }
  | { status: "read"; balance: bigint; eligible: boolean };

export type AgentGuardV2ReadResult =
  | {
      status:
        | "not-configured"
        | "not-deployed"
        | "invalid-address"
        | "contract-not-found"
        | "checking";
      error?: undefined;
    }
  | {
      status: "wrong-network";
      actualChainId: number;
      error?: undefined;
    }
  | {
      status: "rpc-unavailable";
      error: unknown;
    }
  | {
      status: "ready";
      contractAddress: Address;
      chainId: typeof AGENT_GUARD_V2_VAULT_CHAIN_ID;
      contractCodePresent: true;
      ownerAddress: Address;
      registryAddress: Address;
      maxSessionDuration: bigint;
      authorizedAgent: Address;
      permissionActive: boolean;
      permissionExpiresAt: bigint;
      sessionId: bigint;
      blockTimestamp: bigint;
      sessionStatus: AgentGuardV2SessionStatus;
      agentIdEligibility: AgentGuardV2AgentIdEligibility;
      tokenAllowed: AgentGuardV2AddressRead<boolean>;
      tokenMaxSpendingLimit: AgentGuardV2AddressRead<bigint>;
      tokenSpendingUsed: AgentGuardV2AddressRead<bigint>;
      recipientAllowed: AgentGuardV2AddressRead<boolean>;
      error?: undefined;
    };

export type AgentGuardV2VaultReader = {
  getChainId: () => Promise<number>;
  getCode: (address: Address) => Promise<Hex | undefined>;
  getBlockTimestamp: () => Promise<bigint>;
  readOwner: (address: Address) => Promise<string>;
  readRegistryAddress: (address: Address) => Promise<string>;
  readMaxSessionDuration: (address: Address) => Promise<bigint>;
  readAuthorizedAgent: (address: Address) => Promise<string>;
  readPermissionActive: (address: Address) => Promise<boolean>;
  readPermissionExpiresAt: (address: Address) => Promise<bigint>;
  readSessionId: (address: Address) => Promise<bigint>;
  readAgentIdBalance: (registry: Address, agent: Address) => Promise<bigint>;
  readTokenAllowed: (address: Address, token: Address) => Promise<boolean>;
  readMaxSpendingLimit: (address: Address, token: Address) => Promise<bigint>;
  readSpendingUsed: (address: Address, token: Address) => Promise<bigint>;
  readRecipientAllowed: (
    address: Address,
    recipient: Address,
  ) => Promise<boolean>;
};

function getAddressRead<T>(
  input: string | undefined,
): { address?: Address; result: AgentGuardV2AddressRead<T> } {
  if (input === undefined || input.trim().length === 0) {
    return { result: { status: "not-requested" } };
  }
  if (!isAddress(input.trim())) {
    return { result: { status: "invalid-address" } };
  }
  return {
    address: getAddress(input.trim()),
    result: { status: "not-requested" },
  };
}

function getSessionStatus({
  authorizedAgent,
  permissionActive,
  permissionExpiresAt,
  sessionId,
  blockTimestamp,
}: {
  authorizedAgent: Address;
  permissionActive: boolean;
  permissionExpiresAt: bigint;
  sessionId: bigint;
  blockTimestamp: bigint;
}): AgentGuardV2SessionStatus {
  if (!permissionActive) {
    return sessionId === BigInt(0) &&
      authorizedAgent.toLowerCase() === ZERO_ADDRESS
      ? "not-authorized"
      : "inactive";
  }
  if (authorizedAgent.toLowerCase() === ZERO_ADDRESS) return "unknown";
  return permissionExpiresAt <= blockTimestamp ? "expired" : "active";
}

export async function readAgentGuardV2Vault({
  address = AGENT_GUARD_V2_VAULT_ADDRESS,
  deploymentStatus = AGENT_GUARD_V2_DEPLOYMENT_STATUS,
  tokenAddress,
  recipientAddress,
  reader,
}: {
  address?: string;
  deploymentStatus?: AgentGuardV2DeploymentStatus;
  tokenAddress?: string;
  recipientAddress?: string;
  reader: AgentGuardV2VaultReader;
}): Promise<AgentGuardV2ReadResult> {
  if (!address) return { status: "not-configured" };
  if (deploymentStatus !== "DEPLOYED") return { status: "not-deployed" };
  if (!isAddress(address)) return { status: "invalid-address" };

  const contractAddress = getAddress(address);
  const tokenLookup = getAddressRead<boolean>(tokenAddress);
  const recipientLookup = getAddressRead<boolean>(recipientAddress);

  try {
    const chainId = await reader.getChainId();
    if (chainId !== AGENT_GUARD_V2_VAULT_CHAIN_ID) {
      return { status: "wrong-network", actualChainId: chainId };
    }

    const code = await reader.getCode(contractAddress);
    if (!code || code === "0x") return { status: "contract-not-found" };

    const [
      ownerAddress,
      registryAddress,
      maxSessionDuration,
      authorizedAgent,
      permissionActive,
      permissionExpiresAt,
      sessionId,
      blockTimestamp,
      tokenAllowed,
      tokenMaxSpendingLimit,
      tokenSpendingUsed,
      recipientAllowed,
    ] = await Promise.all([
      reader.readOwner(contractAddress),
      reader.readRegistryAddress(contractAddress),
      reader.readMaxSessionDuration(contractAddress),
      reader.readAuthorizedAgent(contractAddress),
      reader.readPermissionActive(contractAddress),
      reader.readPermissionExpiresAt(contractAddress),
      reader.readSessionId(contractAddress),
      reader.getBlockTimestamp(),
      tokenLookup.address
        ? reader.readTokenAllowed(contractAddress, tokenLookup.address)
        : Promise.resolve(undefined),
      tokenLookup.address
        ? reader.readMaxSpendingLimit(contractAddress, tokenLookup.address)
        : Promise.resolve(undefined),
      tokenLookup.address
        ? reader.readSpendingUsed(contractAddress, tokenLookup.address)
        : Promise.resolve(undefined),
      recipientLookup.address
        ? reader.readRecipientAllowed(contractAddress, recipientLookup.address)
        : Promise.resolve(undefined),
    ]);

    if (
      !isAddress(ownerAddress) ||
      !isAddress(registryAddress) ||
      !isAddress(authorizedAgent) ||
      typeof permissionActive !== "boolean" ||
      typeof maxSessionDuration !== "bigint" ||
      maxSessionDuration < BigInt(0) ||
      typeof permissionExpiresAt !== "bigint" ||
      permissionExpiresAt < BigInt(0) ||
      typeof sessionId !== "bigint" ||
      sessionId < BigInt(0) ||
      typeof blockTimestamp !== "bigint" ||
      blockTimestamp < BigInt(0) ||
      (tokenLookup.address && typeof tokenAllowed !== "boolean") ||
      (tokenLookup.address &&
        (typeof tokenMaxSpendingLimit !== "bigint" ||
          tokenMaxSpendingLimit < BigInt(0))) ||
      (tokenLookup.address &&
        (typeof tokenSpendingUsed !== "bigint" ||
          tokenSpendingUsed < BigInt(0))) ||
      (recipientLookup.address && typeof recipientAllowed !== "boolean")
    ) {
      return {
        status: "rpc-unavailable",
        error: new Error("The V2 vault returned invalid read data."),
      };
    }

    return {
      status: "ready",
      contractAddress,
      chainId: AGENT_GUARD_V2_VAULT_CHAIN_ID,
      contractCodePresent: true,
      ownerAddress: getAddress(ownerAddress),
      registryAddress: getAddress(registryAddress),
      maxSessionDuration,
      authorizedAgent: getAddress(authorizedAgent),
      permissionActive,
      permissionExpiresAt,
      sessionId,
      blockTimestamp,
      agentIdEligibility: await getAgentIdEligibility(
        reader,
        registryAddress,
        authorizedAgent,
      ),
      sessionStatus: getSessionStatus({
        authorizedAgent: getAddress(authorizedAgent),
        permissionActive,
        permissionExpiresAt,
        sessionId,
        blockTimestamp,
      }),
      tokenAllowed:
        tokenLookup.address && typeof tokenAllowed === "boolean"
        ? { status: "read", value: tokenAllowed }
        : tokenLookup.result.status === "invalid-address"
          ? tokenLookup.result
          : { status: "not-requested" },
      tokenMaxSpendingLimit:
        tokenLookup.address && typeof tokenMaxSpendingLimit === "bigint"
          ? { status: "read", value: tokenMaxSpendingLimit }
          : tokenLookup.result.status === "invalid-address"
            ? tokenLookup.result
            : { status: "not-requested" },
      tokenSpendingUsed:
        tokenLookup.address && typeof tokenSpendingUsed === "bigint"
          ? { status: "read", value: tokenSpendingUsed }
          : tokenLookup.result.status === "invalid-address"
            ? tokenLookup.result
            : { status: "not-requested" },
      recipientAllowed:
        recipientLookup.address && typeof recipientAllowed === "boolean"
        ? { status: "read", value: recipientAllowed }
        : recipientLookup.result.status === "invalid-address"
          ? recipientLookup.result
          : { status: "not-requested" },
    };
  } catch (error) {
    return { status: "rpc-unavailable", error };
  }
}

async function getAgentIdEligibility(
  reader: AgentGuardV2VaultReader,
  registryAddress: string,
  authorizedAgent: string,
): Promise<AgentGuardV2AgentIdEligibility> {
  if (
    !isAddress(authorizedAgent) ||
    authorizedAgent.toLowerCase() === ZERO_ADDRESS
  ) {
    return { status: "not-applicable" };
  }
  if (
    !isAddress(registryAddress) ||
    getAddress(registryAddress).toLowerCase() !==
      getAddress(AGENT_ID_REGISTRY_ADDRESS).toLowerCase()
  ) {
    return {
      status: "unavailable",
      error: new Error("The V2 registry does not match the official Agent ID registry."),
    };
  }

  try {
    const balance = await reader.readAgentIdBalance(
      getAddress(AGENT_ID_REGISTRY_ADDRESS),
      getAddress(authorizedAgent),
    );
    if (typeof balance !== "bigint" || balance < BigInt(0)) {
      return {
        status: "unavailable",
        error: new Error("The Agent ID registry returned invalid balance data."),
      };
    }
    return { status: "read", balance, eligible: balance > BigInt(0) };
  } catch (error) {
    return { status: "unavailable", error };
  }
}
