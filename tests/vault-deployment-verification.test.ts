import assert from "node:assert/strict";
import test from "node:test";
import type { Address, Hex } from "viem";
import {
  verifyVaultDeployment,
  type VaultDeploymentReader,
} from "../lib/vault-deployment-verification";

const VAULT = "0x9c683ffE210A302fd5c095a52a82Bb9d1532d420";
const OWNER = "0xe9C6d5B94A03a3569CD48c30DF0E33a017eC1AA5";
const OTHER = "0x1111111111111111111111111111111111111111";
const CODE = "0x60006000";

function createReader(
  overrides: Partial<VaultDeploymentReader> = {},
): VaultDeploymentReader {
  return {
    getChainId: async () => 97,
    getCode: async () => CODE as Hex,
    readOwner: async () => OWNER,
    ...overrides,
  };
}

test("rejects an invalid configured address before making RPC calls", async () => {
  let rpcCalled = false;
  const reader = createReader({
    getChainId: async () => {
      rpcCalled = true;
      return 97;
    },
  });

  const result = await verifyVaultDeployment({
    address: "not-an-address",
    walletAddress: OWNER,
    reader,
  });

  assert.equal(result.status, "invalid-address");
  assert.equal(rpcCalled, false);
});

test("requires the Testnet RPC chain ID before checking contract code", async () => {
  let codeRead = false;
  const result = await verifyVaultDeployment({
    address: VAULT,
    walletAddress: OWNER,
    reader: createReader({
      getChainId: async () => 56,
      getCode: async () => {
        codeRead = true;
        return CODE as Hex;
      },
    }),
  });

  assert.equal(result.status, "wrong-network");
  assert.equal(codeRead, false);
});

test("reports a missing contract when Testnet returns empty bytecode", async () => {
  const result = await verifyVaultDeployment({
    address: VAULT,
    walletAddress: OWNER,
    reader: createReader({ getCode: async () => "0x" }),
  });

  assert.equal(result.status, "contract-not-found");
});

test("verifies deployed bytecode and identifies the connected owner", async () => {
  const result = await verifyVaultDeployment({
    address: VAULT,
    walletAddress: OWNER.toLowerCase() as Address,
    reader: createReader(),
  });

  assert.deepEqual(result, {
    status: "vault-deployed",
    ownerAddress: OWNER,
    walletStatus: "owner-wallet-connected",
  });
});

test("distinguishes a connected wallet that is not the vault owner", async () => {
  const result = await verifyVaultDeployment({
    address: VAULT,
    walletAddress: OTHER,
    reader: createReader(),
  });

  assert.equal(result.status, "vault-deployed");
  if (result.status === "vault-deployed") {
    assert.equal(result.walletStatus, "different-wallet-connected");
  }
});

test("reports RPC failures without claiming the deployment was verified", async () => {
  const result = await verifyVaultDeployment({
    address: VAULT,
    walletAddress: OWNER,
    reader: createReader({
      getCode: async () => {
        throw new Error("RPC failure");
      },
    }),
  });

  assert.equal(result.status, "rpc-unavailable");
});
