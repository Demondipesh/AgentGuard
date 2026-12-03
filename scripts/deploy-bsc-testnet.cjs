/* eslint-disable @typescript-eslint/no-require-imports */
const path = require("node:path");
const readline = require("node:readline");
const hre = require("hardhat");
const {
  DeploymentSafetyError,
  BSC_TESTNET_CHAIN_ID,
  BSC_TESTNET_NETWORK_NAME,
  assertDeploymentNetwork,
  assertTestnetChainId,
  validateDeploymentEnvironment,
  validateDeployerAddress,
} = require("./deployment-safety.cjs");
const {
  buildDeploymentRecord,
  persistDeploymentRecord,
} = require("./deployment-records.cjs");

const CONFIRMATION_PHRASE = "DEPLOY TO BNB SMART CHAIN TESTNET 97";
const DEPLOYMENT_RECORDS_DIRECTORY = path.resolve(
  __dirname,
  "..",
  "deployment-records",
);
const SAFE_ERROR_CATEGORIES = {
  ACTION_REJECTED: "SIGNER_REJECTED",
  CALL_EXCEPTION: "CONTRACT_REVERT",
  INSUFFICIENT_FUNDS: "INSUFFICIENT_FUNDS",
  NETWORK_ERROR: "NETWORK",
  NONCE_EXPIRED: "NONCE",
  REPLACEMENT_UNDERPRICED: "FEE",
  SERVER_ERROR: "RPC_SERVER",
  TIMEOUT: "RPC_TIMEOUT",
};

class DeploymentExecutionError extends Error {
  constructor(error, diagnostics) {
    super(
      error instanceof DeploymentSafetyError
        ? error.message
        : "Deployment workflow failed.",
    );
    this.name = "DeploymentExecutionError";
    this.category =
      error instanceof DeploymentSafetyError
        ? "SAFETY_CHECK"
        : SAFE_ERROR_CATEGORIES[diagnostics.errorCode] ??
          "PROVIDER_OR_DEPLOYMENT";
    this.stage = diagnostics.stage;
    this.errorCode = diagnostics.errorCode;
    this.broadcastStatus = diagnostics.broadcastStatus;
    this.transactionHash = diagnostics.transactionHash;
    this.receiptStatus = diagnostics.receiptStatus;
    this.contractAddress = diagnostics.contractAddress;
  }
}

class DeploymentRecordError extends Error {
  constructor(deploymentError, diagnostics) {
    super("The deployment record could not be persisted.");
    this.name = "DeploymentRecordError";
    this.deploymentError = deploymentError;
    this.broadcastStatus = diagnostics.broadcastStatus;
  }
}

function getSafeErrorCode(error) {
  const code =
    error && typeof error === "object" ? error.code : undefined;
  if (typeof code === "number" && Number.isFinite(code)) {
    return String(code);
  }
  if (typeof code === "string" && /^[A-Za-z0-9_-]{1,48}$/.test(code)) {
    return code;
  }
  return undefined;
}

function getBroadcastStatus(submissionStarted, transactionHash, receiptStatus) {
  if (!submissionStarted) return "NOT_STARTED";
  if (receiptStatus === 1) return "CONFIRMED_SUCCESS";
  if (receiptStatus === 0) return "CONFIRMED_REVERTED";
  if (transactionHash) return "SUBMITTED_RECEIPT_UNKNOWN";
  return "SUBMISSION_OUTCOME_UNKNOWN";
}

function getTransactionHash(error, deploymentTransaction) {
  const hash =
    deploymentTransaction?.hash ??
    error?.transactionHash ??
    error?.transaction?.hash;
  return typeof hash === "string" && /^0x[0-9a-f]{64}$/i.test(hash)
    ? hash
    : undefined;
}

function getReceiptStatus(receipt) {
  return receipt && (receipt.status === 0 || receipt.status === 1)
    ? receipt.status
    : undefined;
}

function getContractAddress(receipt, vaultAddress) {
  const address = vaultAddress ?? receipt?.contractAddress;
  return typeof address === "string" && /^0x[0-9a-f]{40}$/i.test(address)
    ? address
    : undefined;
}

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
  const timestamp = new Date().toISOString();
  let stage = "network-validation";
  let submissionStarted = false;
  let chainId = hre.network.config.chainId ?? BSC_TESTNET_CHAIN_ID;
  let deploymentTransaction;
  let transactionHash;
  let receipt;
  let vaultAddress;
  let deploymentError;

  try {
    assertDeploymentNetwork(hre.network.name);
    const { ownerAddress, expectedDeployerAddress } =
      validateDeploymentEnvironment(process.env);

    stage = "network-verification";
    const connectedNetwork = await hre.ethers.provider.getNetwork();
    chainId = connectedNetwork.chainId;
    assertTestnetChainId(connectedNetwork.chainId);

    stage = "deployer-verification";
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

    stage = "confirmation";
    if (!(await requestDeploymentConfirmation())) {
      throw new DeploymentSafetyError(
        "Deployment cancelled; no transaction was broadcast.",
      );
    }

    stage = "contract-preparation";
    const factory = await hre.ethers.getContractFactory(
      "AgentGuardExecutionVault",
      deployer,
    );
    stage = "deployment-submission";
    submissionStarted = true;
    const vault = await factory.deploy(ownerAddress);
    deploymentTransaction = vault.deploymentTransaction();
    if (!deploymentTransaction) {
      throw new DeploymentSafetyError(
        "The deployment transaction could not be retrieved.",
      );
    }

    stage = "receipt-wait";
    receipt = await deploymentTransaction.wait(1);
    stage = "receipt-validation";
    if (!receipt || receipt.status !== 1) {
      throw new DeploymentSafetyError(
        "The deployment transaction was not confirmed successfully.",
      );
    }
    stage = "deployment-finalization";
    await vault.waitForDeployment();

    vaultAddress = await vault.getAddress();
    console.log(`Contract address: ${vaultAddress}`);
    console.log(`Deployment transaction hash: ${deploymentTransaction.hash}`);
  } catch (error) {
    const errorCode = getSafeErrorCode(error);
    transactionHash = getTransactionHash(error, deploymentTransaction);
    receipt = receipt ?? error?.receipt;
    const receiptStatus = getReceiptStatus(receipt);
    vaultAddress = getContractAddress(receipt, vaultAddress);
    deploymentError = new DeploymentExecutionError(error, {
      stage,
      errorCode,
      transactionHash,
      receiptStatus,
      contractAddress: vaultAddress,
      broadcastStatus: getBroadcastStatus(
        submissionStarted,
        transactionHash,
        receiptStatus,
      ),
    });
  }

  transactionHash =
    transactionHash ?? getTransactionHash(undefined, deploymentTransaction);
  const receiptStatus = getReceiptStatus(receipt);
  const contractAddress = getContractAddress(receipt, vaultAddress);
  const broadcastStatus = getBroadcastStatus(
    submissionStarted,
    transactionHash,
    receiptStatus,
  );
  const outcome =
    receiptStatus === 1 || !deploymentError
      ? "SUCCESS"
      : receiptStatus === 0 || !submissionStarted
        ? "FAILED"
        : "UNKNOWN";
  const record = buildDeploymentRecord({
    timestamp,
    network: hre.network.name || BSC_TESTNET_NETWORK_NAME,
    chainId,
    stage,
    transactionHash,
    receiptStatus,
    contractAddress,
    outcome,
  });

  try {
    await persistDeploymentRecord(record, DEPLOYMENT_RECORDS_DIRECTORY);
    console.log("Deployment record saved.");
  } catch {
    throw new DeploymentRecordError(deploymentError, { broadcastStatus });
  }

  if (deploymentError) throw deploymentError;
}

if (require.main === module) {
  deployToBscTestnet().catch((error) => {
    const deploymentFailure =
      error instanceof DeploymentRecordError
        ? error.deploymentError
        : error;
    if (error instanceof DeploymentRecordError) {
      console.error("Deployment record could not be persisted.");
      console.error(`Broadcast status: ${error.broadcastStatus}`);
    }
    if (deploymentFailure instanceof DeploymentExecutionError) {
      if (deploymentFailure.category === "SAFETY_CHECK") {
        console.error(`Deployment stopped: ${deploymentFailure.message}`);
      } else {
        console.error(`Deployment failed at stage: ${deploymentFailure.stage}.`);
      }
      console.error(`Error category: ${deploymentFailure.category}`);
      if (deploymentFailure.errorCode) {
        console.error(`Error code: ${deploymentFailure.errorCode}`);
      }
      if (!(error instanceof DeploymentRecordError)) {
        console.error(`Broadcast status: ${deploymentFailure.broadcastStatus}`);
      }
      if (deploymentFailure.transactionHash) {
        console.error(
          `Deployment transaction hash: ${deploymentFailure.transactionHash}`,
        );
      }
      if (deploymentFailure.receiptStatus !== undefined) {
        console.error(`Receipt status: ${deploymentFailure.receiptStatus}`);
      }
    } else if (!(error instanceof DeploymentRecordError)) {
      console.error("Deployment failed before diagnostics were available.");
    } else {
      console.error("Deployment diagnostics were unavailable.");
    }
    process.exitCode = 1;
  });
}

module.exports = {
  deployToBscTestnet,
  getBroadcastStatus,
  getTransactionHash,
};
