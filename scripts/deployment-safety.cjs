/* eslint-disable @typescript-eslint/no-require-imports */
const { isAddress, Wallet, ZeroAddress } = require("ethers");

const BSC_TESTNET_NETWORK_NAME = "bscTestnet";
const BSC_TESTNET_CHAIN_ID = 97;
const BSC_TESTNET_RPC_URL =
  "https://bsc-testnet-dataseed.bnbchain.org";
const BSC_TESTNET_RPC_HOST = "bsc-testnet-dataseed.bnbchain.org";

class DeploymentSafetyError extends Error {
  constructor(message) {
    super(message);
    this.name = "DeploymentSafetyError";
  }
}

function requireEnvironmentValue(env, name) {
  const value = env[name];
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new DeploymentSafetyError(`${name} is required.`);
  }
  return value.trim();
}

function validateRpcUrl(rpcUrl) {
  if (typeof rpcUrl !== "string" || rpcUrl.trim().length === 0) {
    throw new DeploymentSafetyError(
      "BSC_TESTNET_RPC_URL must be the approved BNB Testnet endpoint.",
    );
  }
  const normalizedRpcUrl = rpcUrl.trim();

  let parsedRpcUrl;
  try {
    parsedRpcUrl = new URL(normalizedRpcUrl);
  } catch {
    throw new DeploymentSafetyError(
      "BSC_TESTNET_RPC_URL must be the approved BNB Testnet endpoint.",
    );
  }
  const authorityMatch = /^https:\/\/([^/?#]*)/i.exec(normalizedRpcUrl);
  const authority = authorityMatch ? authorityMatch[1] : "";
  const suffix = authorityMatch
    ? normalizedRpcUrl.slice(authorityMatch[0].length)
    : "";

  if (
    parsedRpcUrl.protocol !== "https:" ||
    parsedRpcUrl.hostname.toLowerCase() !== BSC_TESTNET_RPC_HOST ||
    parsedRpcUrl.username.length > 0 ||
    parsedRpcUrl.password.length > 0 ||
    parsedRpcUrl.port.length > 0 ||
    authority.toLowerCase() !== BSC_TESTNET_RPC_HOST ||
    (suffix !== "" && suffix !== "/") ||
    parsedRpcUrl.href !== `${BSC_TESTNET_RPC_URL}/`
  ) {
    throw new DeploymentSafetyError(
      "BSC_TESTNET_RPC_URL must exactly match the approved BNB Testnet HTTPS endpoint.",
    );
  }
  return BSC_TESTNET_RPC_URL;
}

function deriveDeployerAddress(privateKey) {
  try {
    return new Wallet(privateKey).address;
  } catch {
    throw new DeploymentSafetyError(
      "BSC_TESTNET_DEPLOYER_PRIVATE_KEY is invalid.",
    );
  }
}

function validateOwnerAddress(ownerAddress) {
  if (typeof ownerAddress !== "string" || ownerAddress.trim().length === 0) {
    throw new DeploymentSafetyError(
      "AGENTGUARD_VAULT_OWNER_ADDRESS is required.",
    );
  }
  if (!isAddress(ownerAddress)) {
    throw new DeploymentSafetyError(
      "AGENTGUARD_VAULT_OWNER_ADDRESS must be a valid EVM address.",
    );
  }
  if (ownerAddress.toLowerCase() === ZeroAddress.toLowerCase()) {
    throw new DeploymentSafetyError(
      "AGENTGUARD_VAULT_OWNER_ADDRESS cannot be the zero address.",
    );
  }
  return ownerAddress;
}

function validateDeploymentEnvironment(env = process.env) {
  validateRpcUrl(requireEnvironmentValue(env, "BSC_TESTNET_RPC_URL"));

  const privateKey = requireEnvironmentValue(
    env,
    "BSC_TESTNET_DEPLOYER_PRIVATE_KEY",
  );
  const deployerAddress = deriveDeployerAddress(privateKey);

  const ownerAddress = validateOwnerAddress(
    env.AGENTGUARD_VAULT_OWNER_ADDRESS,
  );

  if (ownerAddress.toLowerCase() === deployerAddress.toLowerCase()) {
    throw new DeploymentSafetyError(
      "AGENTGUARD_VAULT_OWNER_ADDRESS must be different from the deployer address.",
    );
  }

  return { ownerAddress, expectedDeployerAddress: deployerAddress };
}

function assertDeploymentNetwork(networkName) {
  if (networkName !== BSC_TESTNET_NETWORK_NAME) {
    throw new DeploymentSafetyError(
      "Deployment is permitted only on the configured BNB Smart Chain Testnet network.",
    );
  }
}

function assertTestnetChainId(chainId) {
  let normalizedChainId;
  try {
    normalizedChainId = BigInt(chainId);
  } catch {
    throw new DeploymentSafetyError(
      "The connected RPC did not return a valid chain ID.",
    );
  }
  if (normalizedChainId !== BigInt(BSC_TESTNET_CHAIN_ID)) {
    throw new DeploymentSafetyError(
      "The connected RPC chain ID is not BNB Smart Chain Testnet (97).",
    );
  }
}

function validateDeployerAddress(deployerAddress, expectedAddress) {
  if (
    typeof deployerAddress !== "string" ||
    !isAddress(deployerAddress) ||
    deployerAddress.toLowerCase() === ZeroAddress.toLowerCase()
  ) {
    throw new DeploymentSafetyError(
      "The configured deployer account address is invalid.",
    );
  }
  if (deployerAddress.toLowerCase() !== expectedAddress.toLowerCase()) {
    throw new DeploymentSafetyError(
      "The connected deployer does not match BSC_TESTNET_DEPLOYER_PRIVATE_KEY.",
    );
  }
}

function createTestnetNetworks(env = process.env) {
  const configuredRpcUrl = env.BSC_TESTNET_RPC_URL;
  if (
    typeof configuredRpcUrl !== "string" ||
    configuredRpcUrl.trim().length === 0
  ) {
    return {};
  }
  const rpcUrl = validateRpcUrl(configuredRpcUrl.trim());

  const networkConfig = {
    url: rpcUrl,
    chainId: BSC_TESTNET_CHAIN_ID,
  };
  const privateKey = env.BSC_TESTNET_DEPLOYER_PRIVATE_KEY;
  if (typeof privateKey === "string" && privateKey.trim().length > 0) {
    const trimmedPrivateKey = privateKey.trim();
    deriveDeployerAddress(trimmedPrivateKey);
    networkConfig.accounts = [trimmedPrivateKey];
  }

  return { [BSC_TESTNET_NETWORK_NAME]: networkConfig };
}

module.exports = {
  BSC_TESTNET_CHAIN_ID,
  BSC_TESTNET_NETWORK_NAME,
  BSC_TESTNET_RPC_URL,
  BSC_TESTNET_RPC_HOST,
  DeploymentSafetyError,
  assertDeploymentNetwork,
  assertTestnetChainId,
  createTestnetNetworks,
  deriveDeployerAddress,
  validateRpcUrl,
  validateDeploymentEnvironment,
  validateDeployerAddress,
  validateOwnerAddress,
};
