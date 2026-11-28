import { parseAbi } from "viem";

export const AGENT_ID_CHAIN_ID = 56;
export const AGENT_ID_REGISTRY_ADDRESS =
  "0x60b9262456de011f7d15a54cdd8c48baaa8b022f";

export const agentIdAbi = parseAbi([
  "function balanceOf(address owner) view returns (uint256)",
]);

export const AGENT_ID_DOCUMENTATION_URL = "https://docs.space.id/agent-id.md";
export const AGENT_ID_VERIFICATION_URL =
  "https://sourcify.dev/server/v2/contract/56/0x60b9262456de011f7d15a54cdd8c48baaa8b022f?fields=abi,metadata,creationMatch,runtimeMatch";
