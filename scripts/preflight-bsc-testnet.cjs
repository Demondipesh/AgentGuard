/* eslint-disable @typescript-eslint/no-require-imports */
const path = require("node:path");
const { Wallet } = require("ethers");
require("dotenv").config({
  path: path.resolve(__dirname, "..", ".env"),
  quiet: true,
});

const {
  BSC_TESTNET_CHAIN_ID,
  BSC_TESTNET_NETWORK_NAME,
  DeploymentSafetyError,
  assertDeploymentNetwork,
  assertTestnetChainId,
  createTestnetNetworks,
  validateDeploymentEnvironment,
  validateRpcUrl,
} = require("./deployment-safety.cjs");

let failed = false;

function check(label, validate) {
  try {
    const result = validate();
    console.log(`PASS ${label}`);
    return result;
  } catch {
    failed = true;
    console.log(`FAIL ${label}`);
    return undefined;
  }
}

const requiredEnvironmentIsPresent = check("required environment variables", () => {
  const requiredNames = [
    "BSC_TESTNET_RPC_URL",
    "BSC_TESTNET_DEPLOYER_PRIVATE_KEY",
    "AGENTGUARD_VAULT_OWNER_ADDRESS",
  ];
  if (
    requiredNames.some(
      (name) =>
        typeof process.env[name] !== "string" ||
        process.env[name].trim().length === 0,
    )
  ) {
    throw new DeploymentSafetyError("Required configuration is missing.");
  }
  return true;
});

const networkIsValid = check("BNB Smart Chain Testnet network and chain ID", () => {
  assertDeploymentNetwork(BSC_TESTNET_NETWORK_NAME);
  const networkConfig = createTestnetNetworks(process.env)[
    BSC_TESTNET_NETWORK_NAME
  ];
  if (!networkConfig) {
    throw new DeploymentSafetyError("Testnet network configuration is missing.");
  }
  assertTestnetChainId(networkConfig.chainId);
  return true;
});

const rpcIsValid = check("approved Testnet RPC configuration", () =>
  validateRpcUrl(process.env.BSC_TESTNET_RPC_URL),
);

const deploymentEnvironment = check(
  "distinct deployer and vault owner addresses",
  () => validateDeploymentEnvironment(process.env),
);

const configuredWalletMatches = check(
  "deployer matches the configured deployment wallet",
  () => {
    const networks = createTestnetNetworks(process.env);
    const configuredPrivateKey =
      networks[BSC_TESTNET_NETWORK_NAME]?.accounts?.[0];
    if (!configuredPrivateKey || !deploymentEnvironment) {
      throw new DeploymentSafetyError(
        "The configured deployment wallet is unavailable.",
      );
    }
    const configuredWalletAddress = new Wallet(configuredPrivateKey).address;
    if (
      configuredWalletAddress.toLowerCase() !==
      deploymentEnvironment.expectedDeployerAddress.toLowerCase()
    ) {
      throw new DeploymentSafetyError(
        "The configured deployment wallet does not match the deployment key.",
      );
    }
    return configuredWalletAddress;
  },
);

if (networkIsValid && rpcIsValid && requiredEnvironmentIsPresent) {
  console.log(`Network: ${BSC_TESTNET_NETWORK_NAME}`);
  console.log(`Chain ID: ${BSC_TESTNET_CHAIN_ID}`);
}
if (deploymentEnvironment) {
  console.log(
    `Deployer address: ${deploymentEnvironment.expectedDeployerAddress}`,
  );
  console.log(`Vault owner address: ${deploymentEnvironment.ownerAddress}`);
}
if (configuredWalletMatches) {
  console.log(`Configured wallet address: ${configuredWalletMatches}`);
}

process.exitCode = failed ? 1 : 0;
