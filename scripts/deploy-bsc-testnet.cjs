/* eslint-disable @typescript-eslint/no-require-imports */
const readline = require("node:readline");
const hre = require("hardhat");
const {
  DeploymentSafetyError,
  assertDeploymentNetwork,
  assertTestnetChainId,
  validateDeploymentEnvironment,
  validateDeployerAddress,
} = require("./deployment-safety.cjs");

const CONFIRMATION_PHRASE = "DEPLOY TO BNB SMART CHAIN TESTNET 97";

function requestDeploymentConfirmation() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new DeploymentSafetyError(
      "An interactive terminal is required to confirm deployment.",
    );
  }

  const prompt = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  return new Promise((resolve) => {
    prompt.question(
      `Type "${CONFIRMATION_PHRASE}" to broadcast the deployment: `,
      (answer) => {
        prompt.close();
        resolve(answer === CONFIRMATION_PHRASE);
      },
    );
  });
}

async function deployToBscTestnet() {
  assertDeploymentNetwork(hre.network.name);
  const { ownerAddress, expectedDeployerAddress } =
    validateDeploymentEnvironment(process.env);

  const connectedNetwork = await hre.ethers.provider.getNetwork();
  assertTestnetChainId(connectedNetwork.chainId);

  const [deployer] = await hre.ethers.getSigners();
  if (!deployer) {
    throw new DeploymentSafetyError(
      "No deployer account is configured for BNB Smart Chain Testnet.",
    );
  }
  const deployerAddress = await deployer.getAddress();
  validateDeployerAddress(deployerAddress, expectedDeployerAddress);

  console.log(`Network: ${hre.network.name}`);
  console.log(`Chain ID: ${connectedNetwork.chainId.toString()}`);
  console.log(`Deployer address: ${deployerAddress}`);
  console.log(`Vault owner address: ${ownerAddress}`);

  if (!(await requestDeploymentConfirmation())) {
    throw new DeploymentSafetyError(
      "Deployment cancelled; no transaction was broadcast.",
    );
  }

  const factory = await hre.ethers.getContractFactory(
    "AgentGuardExecutionVault",
    deployer,
  );
  const vault = await factory.deploy(ownerAddress);
  const deploymentTransaction = vault.deploymentTransaction();
  if (!deploymentTransaction) {
    throw new DeploymentSafetyError(
      "The deployment transaction could not be retrieved.",
    );
  }

  const receipt = await deploymentTransaction.wait(1);
  if (!receipt || receipt.status !== 1) {
    throw new DeploymentSafetyError(
      "The deployment transaction was not confirmed successfully.",
    );
  }
  await vault.waitForDeployment();

  console.log(`Contract address: ${await vault.getAddress()}`);
  console.log(`Deployment transaction hash: ${deploymentTransaction.hash}`);
}

if (require.main === module) {
  deployToBscTestnet().catch((error) => {
    if (error instanceof DeploymentSafetyError) {
      console.error(`Deployment stopped: ${error.message}`);
    } else {
      console.error(
        "Deployment failed; RPC, account, and provider error details were suppressed.",
      );
    }
    process.exitCode = 1;
  });
}

module.exports = { deployToBscTestnet };
