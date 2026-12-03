/* eslint-disable @typescript-eslint/no-require-imports */
const { expect } = require("chai");
const { Wallet } = require("ethers");
const {
  BSC_TESTNET_CHAIN_ID,
  BSC_TESTNET_NETWORK_NAME,
  BSC_TESTNET_RPC_URL,
  DeploymentSafetyError,
  assertDeploymentNetwork,
  assertTestnetChainId,
  createTestnetNetworks,
  validateDeploymentEnvironment,
  validateOwnerAddress,
} = require("../scripts/deployment-safety.cjs");
const {
  buildDeploymentRecord,
  persistDeploymentRecord,
} = require("../scripts/deployment-records.cjs");
const { mkdtemp, readFile, readdir, rm } = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

const TEST_DEPLOYER_KEY = `0x${"0".repeat(63)}1`;
const TEST_DEPLOYER_ADDRESS = new Wallet(TEST_DEPLOYER_KEY).address;

function validDeploymentEnvironment(ownerAddress) {
  return {
    BSC_TESTNET_RPC_URL,
    BSC_TESTNET_DEPLOYER_PRIVATE_KEY: TEST_DEPLOYER_KEY,
    AGENTGUARD_VAULT_OWNER_ADDRESS: ownerAddress,
  };
}

describe("BNB Testnet deployment safety", function () {
  it("accepts only the explicitly named BNB Testnet network", function () {
    expect(() => assertDeploymentNetwork(BSC_TESTNET_NETWORK_NAME)).not.to.throw();
    expect(() => assertDeploymentNetwork("hardhat")).to.throw(
      DeploymentSafetyError,
    );
    expect(() => assertDeploymentNetwork("bsc")).to.throw(
      DeploymentSafetyError,
    );
  });

  it("rejects a connected chain ID other than 97", function () {
    expect(BSC_TESTNET_CHAIN_ID).to.equal(97);
    expect(() => assertTestnetChainId(97n)).not.to.throw();
    expect(() => assertTestnetChainId(56n)).to.throw(
      /chain ID is not BNB Smart Chain Testnet/,
    );
  });

  it("does not expose any remote network without a Testnet RPC URL", function () {
    expect(createTestnetNetworks({})).to.deep.equal({});
  });

  it("configures only BNB Testnet when an RPC URL is provided", function () {
    const networks = createTestnetNetworks({
      BSC_TESTNET_RPC_URL,
    });

    expect(Object.keys(networks)).to.deep.equal(["bscTestnet"]);
    expect(networks.bscTestnet.chainId).to.equal(97);
    expect(networks.bscTestnet.url).to.equal(BSC_TESTNET_RPC_URL);
  });

  it("rejects unapproved HTTPS and Mainnet RPC hosts", function () {
    expect(() =>
      createTestnetNetworks({
        BSC_TESTNET_RPC_URL: "https://attacker.example",
      }),
    ).to.throw(/approved BNB Testnet HTTPS endpoint/);
    expect(() =>
      createTestnetNetworks({
        BSC_TESTNET_RPC_URL: "https://bsc-dataseed.bnbchain.org",
      }),
    ).to.throw(/approved BNB Testnet HTTPS endpoint/);
    expect(() =>
      createTestnetNetworks({
        BSC_TESTNET_RPC_URL: "http://bsc-testnet-dataseed.bnbchain.org",
      }),
    ).to.throw(/approved BNB Testnet HTTPS endpoint/);
  });

  it("rejects any explicit port, non-root path, query, or fragment", function () {
    const invalidUrls = [
      "https://bsc-testnet-dataseed.bnbchain.org:8545",
      "https://bsc-testnet-dataseed.bnbchain.org:443",
      "https://bsc-testnet-dataseed.bnbchain.org/rpc",
      "https://bsc-testnet-dataseed.bnbchain.org?key=value",
      "https://bsc-testnet-dataseed.bnbchain.org#section",
    ];

    for (const url of invalidUrls) {
      expect(() => createTestnetNetworks({ BSC_TESTNET_RPC_URL: url }))
        .to.throw(/approved BNB Testnet HTTPS endpoint/, url);
    }
  });

  it("rejects malformed RPC URLs", function () {
    for (const url of ["not-a-url", "https://[invalid"]) {
      expect(() => createTestnetNetworks({ BSC_TESTNET_RPC_URL: url }))
        .to.throw(/approved BNB Testnet endpoint/, url);
    }
  });

  it("rejects missing deployment configuration", function () {
    expect(() => validateDeploymentEnvironment({})).to.throw(
      /BSC_TESTNET_RPC_URL is required/,
    );
    expect(() =>
      validateDeploymentEnvironment({
        BSC_TESTNET_RPC_URL,
      }),
    ).to.throw(/BSC_TESTNET_DEPLOYER_PRIVATE_KEY is required/);
  });

  it("rejects a missing owner address", function () {
    expect(() => validateOwnerAddress(undefined)).to.throw(
      /AGENTGUARD_VAULT_OWNER_ADDRESS is required/,
    );
  });

  it("rejects the zero owner address", function () {
    expect(() => validateOwnerAddress("0x0000000000000000000000000000000000000000"))
      .to.throw(/cannot be the zero address/);
  });

  it("rejects a vault owner matching the deployer regardless of address casing", function () {
    expect(() =>
      validateDeploymentEnvironment(
        validDeploymentEnvironment(TEST_DEPLOYER_ADDRESS.toLowerCase()),
      ),
    ).to.throw(/must be different from the deployer address/);
  });

  it("accepts a distinct vault owner and derives the deployer from its private key", function () {
    const environment = validateDeploymentEnvironment(
      validDeploymentEnvironment("0x0000000000000000000000000000000000000002"),
    );

    expect(environment.expectedDeployerAddress).to.equal(TEST_DEPLOYER_ADDRESS);
    expect(environment.ownerAddress).to.equal(
      "0x0000000000000000000000000000000000000002",
    );
  });

  it("persists separate records with only deployment-safe fields", async function () {
    const directory = await mkdtemp(
      path.join(os.tmpdir(), "agentguard-deployment-records-"),
    );
    try {
      const record = buildDeploymentRecord({
        timestamp: "2026-12-01T10:00:00.000Z",
        network: BSC_TESTNET_NETWORK_NAME,
        chainId: 97n,
        stage: "deployment-submission",
        transactionHash: `0x${"a".repeat(64)}`,
        outcome: "UNKNOWN",
        privateKey: "not-for-recording",
        rpcUrl: "https://private.invalid",
      });

      const firstPath = await persistDeploymentRecord(
        {
          ...record,
          privateKey: "not-for-recording",
          rpcUrl: "https://private.invalid",
        },
        directory,
      );
      const secondPath = await persistDeploymentRecord(record, directory);
      const savedRecord = await readFile(firstPath, "utf8");

      expect(secondPath).not.to.equal(firstPath);
      expect(await readdir(directory)).to.have.length(2);
      expect(JSON.parse(savedRecord)).to.deep.equal({
        timestamp: "2026-12-01T10:00:00.000Z",
        network: BSC_TESTNET_NETWORK_NAME,
        chainId: "97",
        stage: "deployment-submission",
        transactionHash: `0x${"a".repeat(64)}`,
        outcome: "UNKNOWN",
      });
      expect(savedRecord).not.to.include("privateKey");
      expect(savedRecord).not.to.include("private.invalid");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
