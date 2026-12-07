/* eslint-disable @typescript-eslint/no-require-imports */
require("dotenv").config({
  path: require("node:path").resolve(__dirname, ".env"),
});

require("@nomicfoundation/hardhat-ethers");
require("@nomicfoundation/hardhat-chai-matchers");

const { createTestnetNetworks } = require("./scripts/deployment-safety.cjs");

module.exports = {
  solidity: {
    version: "0.8.24",
    settings: {
      optimizer: {
        enabled: true,
        runs: 200,
      },
    },
  },
  networks: {
    hardhat: {
      chainId: 56,
    },
    ...createTestnetNetworks(process.env),
  },
  paths: {
    sources: "./contracts",
    tests: "./contract-tests",
    cache: "./cache_hardhat",
    artifacts: "./artifacts_hardhat",
  },
};
