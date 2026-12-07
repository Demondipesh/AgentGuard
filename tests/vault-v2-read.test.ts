import assert from "node:assert/strict";
import test from "node:test";
import {
  decodeFunctionResult,
  encodeFunctionResult,
  type Address,
  type Hex,
} from "viem";
import {
  AGENT_GUARD_V2_VAULT_ADDRESS,
  AGENT_GUARD_V2_VAULT_CHAIN_ID,
  agentGuardV2VaultAbi,
} from "../lib/agentguard-v2-vault";
import {
  readAgentGuardV2Vault,
  type AgentGuardV2VaultReader,
} from "../lib/agentguard-v2-read";

const VAULT = "0x2222222222222222222222222222222222222222" as Address;
const OWNER = "0x3333333333333333333333333333333333333333" as Address;
const REGISTRY = "0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F" as Address;
const AGENT = "0x4444444444444444444444444444444444444444" as Address;
const TOKEN = "0x5555555555555555555555555555555555555555" as Address;
const RECIPIENT = "0x6666666666666666666666666666666666666666" as Address;
const CODE = "0x60006000" as Hex;
const NOW = BigInt(2_000_000_000);

function createReader(
  overrides: Partial<AgentGuardV2VaultReader> = {},
): AgentGuardV2VaultReader {
  return {
    getChainId: async () => AGENT_GUARD_V2_VAULT_CHAIN_ID,
    getCode: async () => CODE,
    getBlockTimestamp: async () => NOW,
    readOwner: async () => OWNER,
    readRegistryAddress: async () => REGISTRY,
    readMaxSessionDuration: async () => BigInt(90 * 24 * 60 * 60),
    readAuthorizedAgent: async () => AGENT,
    readPermissionActive: async () => true,
    readPermissionExpiresAt: async () => NOW + BigInt(3600),
    readSessionId: async () => BigInt(1),
    readAgentIdBalance: async () => BigInt(1),
    readTokenAllowed: async () => true,
    readMaxSpendingLimit: async () => BigInt(250),
    readSpendingUsed: async () => BigInt(40),
    readRecipientAllowed: async () => false,
    ...overrides,
  };
}

const deployedVault = {
  address: VAULT,
  deploymentStatus: "DEPLOYED" as const,
};

test("does not read when the V2 address is missing or deployment is not confirmed", async () => {
  let rpcCalled = false;
  const reader = createReader({
    getChainId: async () => {
      rpcCalled = true;
      return AGENT_GUARD_V2_VAULT_CHAIN_ID;
    },
  });

  assert.equal(AGENT_GUARD_V2_VAULT_ADDRESS, undefined);
  assert.deepEqual(
    await readAgentGuardV2Vault({ reader }),
    { status: "not-configured" },
  );
  assert.deepEqual(
    await readAgentGuardV2Vault({
      ...deployedVault,
      deploymentStatus: "NOT_DEPLOYED",
      reader,
    }),
    { status: "not-deployed" },
  );
  assert.equal(rpcCalled, false);
});

test("rejects an invalid V2 address without making RPC calls", async () => {
  let rpcCalled = false;
  const result = await readAgentGuardV2Vault({
    address: "not-an-address",
    deploymentStatus: "DEPLOYED",
    reader: createReader({
      getChainId: async () => {
        rpcCalled = true;
        return AGENT_GUARD_V2_VAULT_CHAIN_ID;
      },
    }),
  });

  assert.deepEqual(result, { status: "invalid-address" });
  assert.equal(rpcCalled, false);
});

test("requires Mainnet chain 56 before checking bytecode", async () => {
  let codeRead = false;
  const result = await readAgentGuardV2Vault({
    ...deployedVault,
    reader: createReader({
      getChainId: async () => 97,
      getCode: async () => {
        codeRead = true;
        return CODE;
      },
    }),
  });

  assert.deepEqual(result, { status: "wrong-network", actualChainId: 97 });
  assert.equal(codeRead, false);
});

test("reports missing bytecode without attempting contract reads", async () => {
  let ownerRead = false;
  const result = await readAgentGuardV2Vault({
    ...deployedVault,
    reader: createReader({
      getCode: async () => "0x",
      readOwner: async () => {
        ownerRead = true;
        return OWNER;
      },
    }),
  });

  assert.deepEqual(result, { status: "contract-not-found" });
  assert.equal(ownerRead, false);
});

test("reads exact V2 getters and optional allowlist entries from Mainnet", async () => {
  const result = await readAgentGuardV2Vault({
    ...deployedVault,
    tokenAddress: TOKEN,
    recipientAddress: RECIPIENT,
    reader: createReader(),
  });

  assert.deepEqual(result, {
    status: "ready",
    contractAddress: VAULT,
    chainId: 56,
    contractCodePresent: true,
    ownerAddress: OWNER,
    registryAddress: REGISTRY,
    maxSessionDuration: BigInt(90 * 24 * 60 * 60),
    authorizedAgent: AGENT,
    permissionActive: true,
    permissionExpiresAt: NOW + BigInt(3600),
    sessionId: BigInt(1),
    blockTimestamp: NOW,
    agentIdEligibility: {
      status: "read",
      balance: BigInt(1),
      eligible: true,
    },
    sessionStatus: "active",
    tokenAllowed: { status: "read", value: true },
    tokenMaxSpendingLimit: { status: "read", value: BigInt(250) },
    tokenSpendingUsed: { status: "read", value: BigInt(40) },
    recipientAllowed: { status: "read", value: false },
  });
});

test("does not call allowlist getters for invalid lookup addresses", async () => {
  let tokenRead = false;
  let tokenLimitRead = false;
  let spendingRead = false;
  let recipientRead = false;
  const result = await readAgentGuardV2Vault({
    ...deployedVault,
    tokenAddress: "invalid",
    recipientAddress: "also-invalid",
    reader: createReader({
      readTokenAllowed: async () => {
        tokenRead = true;
        return true;
      },
      readMaxSpendingLimit: async () => {
        tokenLimitRead = true;
        return BigInt(100);
      },
      readSpendingUsed: async () => {
        spendingRead = true;
        return BigInt(10);
      },
      readRecipientAllowed: async () => {
        recipientRead = true;
        return true;
      },
    }),
  });

  assert.equal(result.status, "ready");
  if (result.status === "ready") {
    assert.deepEqual(result.tokenAllowed, { status: "invalid-address" });
    assert.deepEqual(result.tokenMaxSpendingLimit, {
      status: "invalid-address",
    });
    assert.deepEqual(result.tokenSpendingUsed, { status: "invalid-address" });
    assert.deepEqual(result.recipientAllowed, { status: "invalid-address" });
  }
  assert.equal(tokenRead, false);
  assert.equal(tokenLimitRead, false);
  assert.equal(spendingRead, false);
  assert.equal(recipientRead, false);
});

test("reports RPC errors without returning partial successful data", async () => {
  const result = await readAgentGuardV2Vault({
    ...deployedVault,
    reader: createReader({
      readRegistryAddress: async () => {
        throw new Error("RPC read failed");
      },
    }),
  });

  assert.equal(result.status, "rpc-unavailable");
  if (result.status === "rpc-unavailable") {
    assert.match((result.error as Error).message, /RPC read failed/);
  }
});

test("derives inactive, expired, and not-authorized states from ABI getters", async () => {
  const inactive = await readAgentGuardV2Vault({
    ...deployedVault,
    reader: createReader({ readPermissionActive: async () => false }),
  });
  const expired = await readAgentGuardV2Vault({
    ...deployedVault,
    reader: createReader({ readPermissionExpiresAt: async () => NOW }),
  });
  const notAuthorized = await readAgentGuardV2Vault({
    ...deployedVault,
    reader: createReader({
      readAuthorizedAgent: async () =>
        "0x0000000000000000000000000000000000000000",
      readPermissionActive: async () => false,
      readSessionId: async () => BigInt(0),
    }),
  });

  assert.equal(inactive.status === "ready" && inactive.sessionStatus, "inactive");
  assert.equal(expired.status === "ready" && expired.sessionStatus, "expired");
  assert.equal(
    notAuthorized.status === "ready" && notAuthorized.sessionStatus,
    "not-authorized",
  );
});

test("does not claim Agent ID eligibility when there is no authorized agent", async () => {
  let registryRead = false;
  const result = await readAgentGuardV2Vault({
    ...deployedVault,
    reader: createReader({
      readAuthorizedAgent: async () =>
        "0x0000000000000000000000000000000000000000",
      readPermissionActive: async () => false,
      readSessionId: async () => BigInt(0),
      readAgentIdBalance: async () => {
        registryRead = true;
        return BigInt(1);
      },
    }),
  });

  assert.equal(result.status, "ready");
  if (result.status === "ready") {
    assert.equal(result.sessionStatus, "not-authorized");
    assert.deepEqual(result.agentIdEligibility, { status: "not-applicable" });
  }
  assert.equal(registryRead, false);
});

test("reports Agent ID eligibility read failures separately from vault reads", async () => {
  const result = await readAgentGuardV2Vault({
    ...deployedVault,
    reader: createReader({
      readAgentIdBalance: async () => {
        throw new Error("Registry read failed");
      },
    }),
  });

  assert.equal(result.status, "ready");
  if (result.status === "ready") {
    assert.equal(result.agentIdEligibility.status, "unavailable");
    if (result.agentIdEligibility.status === "unavailable") {
      assert.match(
        (result.agentIdEligibility.error as Error).message,
        /Registry read failed/,
      );
    }
  }
});

test("does not check eligibility against a registry other than the official Agent ID registry", async () => {
  let registryRead = false;
  const result = await readAgentGuardV2Vault({
    ...deployedVault,
    reader: createReader({
      readRegistryAddress: async () => TOKEN,
      readAgentIdBalance: async () => {
        registryRead = true;
        return BigInt(1);
      },
    }),
  });

  assert.equal(result.status, "ready");
  if (result.status === "ready") {
    assert.equal(result.agentIdEligibility.status, "unavailable");
  }
  assert.equal(registryRead, false);
});

test("V2 ABI decodes the deployed getter return types", () => {
  const encodedOwner = encodeFunctionResult({
    abi: agentGuardV2VaultAbi,
    functionName: "owner",
    result: OWNER,
  });
  const encodedDuration = encodeFunctionResult({
    abi: agentGuardV2VaultAbi,
    functionName: "MAX_SESSION_DURATION",
    result: BigInt(90 * 24 * 60 * 60),
  });
  const encodedPermission = encodeFunctionResult({
    abi: agentGuardV2VaultAbi,
    functionName: "permissionActive",
    result: true,
  });
  const encodedSessionId = encodeFunctionResult({
    abi: agentGuardV2VaultAbi,
    functionName: "sessionId",
    result: BigInt(7),
  });
  const encodedSpendingLimit = encodeFunctionResult({
    abi: agentGuardV2VaultAbi,
    functionName: "maxSpendingLimit",
    result: BigInt(250),
  });

  assert.equal(
    decodeFunctionResult({
      abi: agentGuardV2VaultAbi,
      functionName: "owner",
      data: encodedOwner,
    }),
    OWNER,
  );
  assert.equal(
    decodeFunctionResult({
      abi: agentGuardV2VaultAbi,
      functionName: "MAX_SESSION_DURATION",
      data: encodedDuration,
    }),
    BigInt(90 * 24 * 60 * 60),
  );
  assert.equal(
    decodeFunctionResult({
      abi: agentGuardV2VaultAbi,
      functionName: "permissionActive",
      data: encodedPermission,
    }),
    true,
  );
  assert.equal(
    decodeFunctionResult({
      abi: agentGuardV2VaultAbi,
      functionName: "sessionId",
      data: encodedSessionId,
    }),
    BigInt(7),
  );
  assert.equal(
    decodeFunctionResult({
      abi: agentGuardV2VaultAbi,
      functionName: "maxSpendingLimit",
      data: encodedSpendingLimit,
    }),
    BigInt(250),
  );
});
