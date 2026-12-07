import { parseAbi, type Address } from "viem";

export const AGENT_GUARD_V2_VAULT_CHAIN_ID = 56;
export const AGENT_GUARD_V2_VAULT_CHAIN_NAME = "BNB Smart Chain Mainnet";
export const AGENT_GUARD_V2_VAULT_ADDRESS: Address | undefined = undefined;
export type AgentGuardV2DeploymentStatus = "NOT_DEPLOYED" | "DEPLOYED";
export const AGENT_GUARD_V2_DEPLOYMENT_STATUS: AgentGuardV2DeploymentStatus =
  "NOT_DEPLOYED";

export const agentGuardV2VaultAbi = parseAbi([
  "function AGENT_ID_REGISTRY() view returns (address)",
  "function MAINNET_CHAIN_ID() view returns (uint256)",
  "function MAX_SESSION_DURATION() view returns (uint256)",
  "function owner() view returns (address)",
  "function authorizedAgent() view returns (address)",
  "function permissionActive() view returns (bool)",
  "function permissionExpiresAt() view returns (uint256)",
  "function sessionId() view returns (uint256)",
  "function tokenAllowed(address token) view returns (bool)",
  "function maxSpendingLimit(address token) view returns (uint256)",
  "function recipientAllowed(address recipient) view returns (bool)",
  "function spendingUsed(address token) view returns (uint256)",
  "function spendingUsedForSession(uint256 session, address token) view returns (uint256)",
  "function authorizeAgent(address agent, uint256 expiresAt)",
  "function revokeAgent()",
  "function emergencyRevokeAgent()",
  "function invalidateAgentSession()",
  "function setTokenAllowed(address token, bool allowed)",
  "function setTokenSpendingLimit(address token, uint256 newLimit)",
  "function setRecipientAllowed(address recipient, bool allowed)",
  "function transferToken(address token, address recipient, uint256 amount, uint256 expectedSessionId)",
  "function recoverToken(address token, address recipient, uint256 amount)",
  "error InvalidAddress()",
  "error InvalidSafeOwner()",
  "error WrongChain(uint256 actualChainId)",
  "error RegistryUnavailable()",
  "error UnauthorizedOwner(address caller)",
  "error UnauthorizedAgent(address caller)",
  "error InvalidAgentId(address agent)",
  "error AgentIdStillOwned(address agent)",
  "error SessionInactive()",
  "error SessionAlreadyActive()",
  "error SessionIdMismatch(uint256 expected, uint256 current)",
  "error SessionExpired(uint256 expiration)",
  "error InvalidSessionExpiration()",
  "error SessionDurationExceeded(uint256 maximumDuration)",
  "error InvalidAmount()",
  "error InvalidSpendingLimit()",
  "error InvalidToken(address token)",
  "error TokenNotAllowed(address token)",
  "error SpendingLimitExceeded(uint256 limit, uint256 spent, uint256 requested)",
  "error InvalidRecipient(address recipient)",
  "error RecipientNotAllowed(address recipient)",
  "event VaultInitialized(address indexed owner, address indexed registry)",
  "event AgentSessionAuthorized(address indexed agent, uint256 indexed sessionId, uint256 expiresAt)",
  "event AgentSessionRevoked(address indexed agent, uint256 indexed sessionId, bool emergency)",
  "event AgentSessionInvalidated(address indexed agent, uint256 indexed invalidatedSessionId, uint256 indexed invalidationGeneration)",
  "event TokenAllowlistUpdated(address indexed token, bool allowed)",
  "event TokenSpendingLimitUpdated(address indexed token, uint256 previousLimit, uint256 newLimit)",
  "event RecipientAllowlistUpdated(address indexed recipient, bool allowed)",
  "event AgentTransferExecuted(address indexed agent, address indexed token, address indexed recipient, uint256 amount, uint256 totalSpent, uint256 sessionId)",
  "event OwnerRecoveryExecuted(address indexed token, address indexed recipient, uint256 amount)",
]);

export class AgentGuardV2VaultNotDeployedError extends Error {
  constructor() {
    super("AgentGuard V2 is not deployed; V2 write operations are disabled.");
    this.name = "AgentGuardV2VaultNotDeployedError";
  }
}

export function getAgentGuardV2WriteConfiguration(): {
  address: Address;
  chainId: typeof AGENT_GUARD_V2_VAULT_CHAIN_ID;
  abi: typeof agentGuardV2VaultAbi;
} {
  if (
    AGENT_GUARD_V2_DEPLOYMENT_STATUS !== "DEPLOYED" ||
    !AGENT_GUARD_V2_VAULT_ADDRESS
  ) {
    throw new AgentGuardV2VaultNotDeployedError();
  }

  return {
    address: AGENT_GUARD_V2_VAULT_ADDRESS,
    chainId: AGENT_GUARD_V2_VAULT_CHAIN_ID,
    abi: agentGuardV2VaultAbi,
  };
}
