import { getAddress, isAddress, type Address, type Hex } from "viem";
import {
  AGENT_GUARD_VAULT_CHAIN_ID,
  agentGuardVaultAbi,
} from "./agentguard-vault";

export type VaultDeploymentVerification =
  | {
      status:
        | "not-configured"
        | "invalid-address"
        | "disconnected"
        | "wrong-network"
        | "checking"
        | "contract-not-found"
        | "rpc-unavailable";
      ownerAddress?: undefined;
      walletStatus?: undefined;
    }
  | {
      status: "vault-deployed";
      ownerAddress: Address;
      walletStatus:
        | "owner-wallet-connected"
        | "different-wallet-connected"
        | "wallet-disconnected";
    };

export type VaultDeploymentReader = {
  getChainId: () => Promise<number>;
  getCode: (address: Address) => Promise<Hex | undefined>;
  readOwner: (address: Address) => Promise<string>;
};

export async function verifyVaultDeployment({
  address,
  walletAddress,
  reader,
}: {
  address: string | undefined;
  walletAddress: string | undefined;
  reader: VaultDeploymentReader;
}): Promise<VaultDeploymentVerification> {
  if (!address) return { status: "not-configured" };
  if (!isAddress(address)) return { status: "invalid-address" };

  const contractAddress = getAddress(address);

  try {
    if ((await reader.getChainId()) !== AGENT_GUARD_VAULT_CHAIN_ID) {
      return { status: "wrong-network" };
    }

    const code = await reader.getCode(contractAddress);
    if (!code || code === "0x") {
      return { status: "contract-not-found" };
    }

    const ownerAddress = await reader.readOwner(contractAddress);
    if (!isAddress(ownerAddress)) {
      return { status: "rpc-unavailable" };
    }
    const normalizedOwner = getAddress(ownerAddress);
    const walletStatus = !walletAddress
      ? "wallet-disconnected"
      : walletAddress.toLowerCase() === normalizedOwner.toLowerCase()
        ? "owner-wallet-connected"
        : "different-wallet-connected";

    return {
      status: "vault-deployed",
      ownerAddress: normalizedOwner,
      walletStatus,
    };
  } catch {
    return { status: "rpc-unavailable" };
  }
}

export function readVaultOwner(
  address: Address,
  readContract: (parameters: {
    address: Address;
    abi: typeof agentGuardVaultAbi;
    functionName: "owner";
  }) => Promise<string>,
): Promise<string> {
  return readContract({
    address,
    abi: agentGuardVaultAbi,
    functionName: "owner",
  });
}
