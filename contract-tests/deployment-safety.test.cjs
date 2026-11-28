/* eslint-disable @typescript-eslint/no-require-imports */
const { expect } = require("chai");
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
});
