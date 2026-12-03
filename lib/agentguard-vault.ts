import { parseAbi, type Address } from "viem";

export const AGENT_GUARD_VAULT_CHAIN_ID = 97;
export const AGENT_GUARD_VAULT_CHAIN_NAME = "BNB Smart Chain Testnet";
export const AGENT_GUARD_VAULT_RPC_URL =
  "https://bsc-testnet-dataseed.bnbchain.org";
export const AGENT_GUARD_VAULT_ADDRESS: Address | undefined =
  "0x9c683ffE210A302fd5c095a52a82Bb9d1532d420";

export const agentGuardVaultAbi = parseAbi([
  "function owner() view returns (address)",
  "function authorizedAgent() view returns (address)",
  "function permissionActive() view returns (bool)",
  "function permissionExpiresAt() view returns (uint256)",
  "function sessionId() view returns (uint256)",
  "function authorizeAgent(address agent)",
  "function configureSessionExpiration(uint256 newExpiration)",
  "function revokeAgent()",
  "function emergencyRevokeAgent()",
  "function maxSpendingLimit(address token) view returns (uint256)",
  "function spendingUsed(address token) view returns (uint256)",
  "function tokenAllowed(address token) view returns (bool)",
  "function configureTokenSpendingLimit(address token, uint256 newLimit)",
  "function setTokenAllowed(address token, bool allowed)",
  "function transferToken(address token, address recipient, uint256 amount, uint256 expectedSessionId)",
  "function withdrawToken(address token, address recipient, uint256 amount)",
  "error SessionIdMismatch(uint256 expected, uint256 current)",
  "event AgentAuthorized(address indexed agent, uint256 indexed sessionId)",
  "event AgentRevoked(address indexed agent, bool emergency, uint256 indexed sessionId)",
  "event SessionExpirationConfigured(uint256 permissionExpiresAt, uint256 indexed sessionId)",
  "event TokenAllowlistUpdated(address indexed token, bool allowed)",
  "event TokenSpendingLimitUpdated(address indexed token, uint256 maxSpendingLimit, uint256 indexed sessionId)",
  "event OwnerWithdrawal(address indexed token, address indexed recipient, uint256 amount)",
]);
