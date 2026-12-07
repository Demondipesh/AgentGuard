/* eslint-disable @typescript-eslint/no-require-imports */
const { expect } = require("chai");
const { ethers, network } = require("hardhat");

const REGISTRY = "0x60b9262456de011f7d15a54cdd8c48baaa8b022f";
const DAY = 24 * 60 * 60;

async function installRegistryMock(name = "AgentIdRegistryMock") {
  const implementation = await ethers.deployContract(name);
  const runtimeCode = await ethers.provider.getCode(implementation.target);
  await network.provider.send("hardhat_setCode", [REGISTRY, runtimeCode]);
  const registry = await ethers.getContractAt(name, REGISTRY);
  if (name === "AgentIdRegistryMock") {
    await registry.setShouldRevert(false);
  }
  return registry;
}

async function executeAsSafe(safe, executor, target, method, args) {
  const data = target.interface.encodeFunctionData(method, args);
  return safe.connect(executor).execute(target.target, data);
}

async function deployFixture() {
  const [executor, agent, outsider, recipient, secondRecipient, safeOwner2, safeOwner3] =
    await ethers.getSigners();
  const registry = await installRegistryMock();
  const safe = await ethers.deployContract("SafeOwnerMock", [
    [executor.address, safeOwner2.address, safeOwner3.address],
    2,
    executor.address,
  ]);
  const vault = await ethers.deployContract("AgentGuardV2ExecutionVault", [
    safe.target,
  ]);
  const token = await ethers.deployContract("MockERC20");
  const latestBlock = await ethers.provider.getBlock("latest");
  const expiresAt = BigInt(latestBlock.timestamp + 3600);

  await registry.setBalance(agent.address, 1n);
  await executeAsSafe(safe, executor, vault, "setTokenAllowed", [
    token.target,
    true,
  ]);
  await executeAsSafe(safe, executor, vault, "setTokenSpendingLimit", [
    token.target,
    100n,
  ]);
  await executeAsSafe(safe, executor, vault, "setRecipientAllowed", [
    recipient.address,
    true,
  ]);
  await executeAsSafe(safe, executor, vault, "authorizeAgent", [
    agent.address,
    expiresAt,
  ]);
  await token.mint(vault.target, 1000n);

  return {
    executor,
    agent,
    outsider,
    recipient,
    secondRecipient,
    safeOwner2,
    safeOwner3,
    registry,
    safe,
    vault,
    token,
    expiresAt,
  };
}

describe("AgentGuardV2ExecutionVault", function () {
  it("uses a deployed Safe-compatible contract as its immutable owner", async function () {
    const { executor, safe, vault } = await deployFixture();

    expect(await vault.owner()).to.equal(safe.target);
    await expect(
      vault.connect(executor).setTokenAllowed(ethers.ZeroAddress, true),
    )
      .to.be.revertedWithCustomError(vault, "UnauthorizedOwner")
      .withArgs(executor.address);
  });

  it("rejects an EOA or invalid Safe owner", async function () {
    const [executor, owner2, owner3] = await ethers.getSigners();
    const factory = await ethers.getContractFactory(
      "AgentGuardV2ExecutionVault",
    );
    await installRegistryMock();

    await expect(factory.deploy(executor.address))
      .to.be.revertedWithCustomError(factory, "InvalidSafeOwner");

    const invalidSafe = await ethers.deployContract("SafeOwnerMock", [
      [owner2.address, owner3.address],
      0,
      executor.address,
    ]);
    await expect(factory.deploy(invalidSafe.target))
      .to.be.revertedWithCustomError(factory, "InvalidSafeOwner");
  });

  it("authorizes through Safe execution only after positive Agent ID verification", async function () {
    const [executor, agent, owner2, owner3] = await ethers.getSigners();
    const registry = await installRegistryMock();
    const safe = await ethers.deployContract("SafeOwnerMock", [
      [executor.address, owner2.address, owner3.address],
      2,
      executor.address,
    ]);
    const vault = await ethers.deployContract("AgentGuardV2ExecutionVault", [
      safe.target,
    ]);
    const latestBlock = await ethers.provider.getBlock("latest");
    const expiresAt = BigInt(latestBlock.timestamp + 3600);

    await registry.setBalance(agent.address, 0n);
    await expect(
      executeAsSafe(safe, executor, vault, "authorizeAgent", [
        agent.address,
        expiresAt,
      ]),
    )
      .to.be.revertedWithCustomError(vault, "InvalidAgentId")
      .withArgs(agent.address);

    await registry.setBalance(agent.address, 1n);
    await expect(
      executeAsSafe(safe, executor, vault, "authorizeAgent", [
        agent.address,
        expiresAt,
      ]),
    )
      .to.emit(vault, "AgentSessionAuthorized")
      .withArgs(agent.address, 1n, expiresAt);
    expect(await vault.sessionId()).to.equal(1n);
    expect(await vault.permissionActive()).to.equal(true);
  });

  it("fails closed when the registry reverts during authorization", async function () {
    const { executor, agent, safe, vault, registry, expiresAt } =
      await deployFixture();
    await executeAsSafe(safe, executor, vault, "revokeAgent", []);
    await registry.setShouldRevert(true);

    await expect(
      executeAsSafe(safe, executor, vault, "authorizeAgent", [
        agent.address,
        expiresAt + 3600n,
      ]),
    ).to.be.revertedWithCustomError(vault, "RegistryUnavailable");
    expect(await vault.permissionActive()).to.equal(false);
  });

  it("rejects malformed registry return data", async function () {
    const [executor, agent, owner2, owner3] = await ethers.getSigners();
    const malformed = await ethers.deployContract(
      "MalformedAgentIdRegistryMock",
    );
    const runtimeCode = await ethers.provider.getCode(malformed.target);
    await network.provider.send("hardhat_setCode", [REGISTRY, runtimeCode]);
    const safe = await ethers.deployContract("SafeOwnerMock", [
      [executor.address, owner2.address, owner3.address],
      2,
      executor.address,
    ]);
    const vault = await ethers.deployContract("AgentGuardV2ExecutionVault", [
      safe.target,
    ]);
    const latestBlock = await ethers.provider.getBlock("latest");

    await expect(
      executeAsSafe(safe, executor, vault, "authorizeAgent", [
        agent.address,
        BigInt(latestBlock.timestamp + 3600),
      ]),
    ).to.be.revertedWithCustomError(vault, "RegistryUnavailable");
  });

  it("validates the agent and a future expiry no more than 90 days away", async function () {
    const { executor, agent, safe, vault, registry } = await deployFixture();
    const latestBlock = await ethers.provider.getBlock("latest");
    const tooFar = BigInt(latestBlock.timestamp + 90 * DAY + 100);
    await registry.setBalance(agent.address, 1n);

    await executeAsSafe(safe, executor, vault, "revokeAgent", []);

    await expect(
      executeAsSafe(safe, executor, vault, "authorizeAgent", [
        ethers.ZeroAddress,
        tooFar,
      ]),
    ).to.be.revertedWithCustomError(vault, "InvalidAddress");
    await expect(
      executeAsSafe(safe, executor, vault, "authorizeAgent", [
        agent.address,
        BigInt(latestBlock.timestamp),
      ]),
    ).to.be.revertedWithCustomError(vault, "InvalidSessionExpiration");
    await expect(
      executeAsSafe(safe, executor, vault, "authorizeAgent", [
        agent.address,
        tooFar,
      ]),
    )
      .to.be.revertedWithCustomError(vault, "SessionDurationExceeded")
      .withArgs(90n * BigInt(DAY));
  });

  it("checks current Agent ID balance before every agent transfer", async function () {
    const { agent, recipient, registry, token, vault } = await deployFixture();
    await registry.setBalance(agent.address, 0n);

    await expect(
      vault
        .connect(agent)
        .transferToken(token.target, recipient.address, 1n, 1n),
    )
      .to.be.revertedWithCustomError(vault, "InvalidAgentId")
      .withArgs(agent.address);
    expect(await token.balanceOf(recipient.address)).to.equal(0n);
    expect(await vault.spendingUsedForSession(1n, token.target)).to.equal(0n);
  });

  it("fails closed on a registry outage during transfer", async function () {
    const { agent, recipient, registry, token, vault } = await deployFixture();
    await registry.setShouldRevert(true);

    await expect(
      vault
        .connect(agent)
        .transferToken(token.target, recipient.address, 1n, 1n),
    ).to.be.revertedWithCustomError(vault, "RegistryUnavailable");
    expect(await vault.spendingUsedForSession(1n, token.target)).to.equal(0n);
  });

  it("executes only an authorized agent transfer under the active session", async function () {
    const { agent, recipient, token, vault } = await deployFixture();

    await expect(
      vault
        .connect(agent)
        .transferToken(token.target, recipient.address, 25n, 1n),
    )
      .to.emit(vault, "AgentTransferExecuted")
      .withArgs(agent.address, token.target, recipient.address, 25n, 25n, 1n);
    expect(await token.balanceOf(recipient.address)).to.equal(25n);
    expect(await vault.spendingUsed(token.target)).to.equal(25n);
  });

  it("rejects non-agent callers, stale session IDs and repeated authorization", async function () {
    const { executor, agent, outsider, recipient, safe, token, vault, expiresAt } =
      await deployFixture();

    await expect(
      vault
        .connect(outsider)
        .transferToken(token.target, recipient.address, 1n, 1n),
    )
      .to.be.revertedWithCustomError(vault, "UnauthorizedAgent")
      .withArgs(outsider.address);
    await expect(
      vault
        .connect(agent)
        .transferToken(token.target, recipient.address, 1n, 2n),
    )
      .to.be.revertedWithCustomError(vault, "SessionIdMismatch")
      .withArgs(2n, 1n);
    await expect(
      executeAsSafe(safe, executor, vault, "authorizeAgent", [
        agent.address,
        expiresAt,
      ]),
    ).to.be.revertedWithCustomError(vault, "SessionAlreadyActive");
  });

  it("rejects expired sessions", async function () {
    const { agent, recipient, token, vault, expiresAt } = await deployFixture();
    await network.provider.send("evm_setNextBlockTimestamp", [
      Number(expiresAt),
    ]);

    await expect(
      vault
        .connect(agent)
        .transferToken(token.target, recipient.address, 1n, 1n),
    )
      .to.be.revertedWithCustomError(vault, "SessionExpired")
      .withArgs(expiresAt);
  });

  it("requires Safe revocation before authorizing after expiry", async function () {
    const { executor, agent, safe, vault, expiresAt } = await deployFixture();
    await network.provider.send("evm_setNextBlockTimestamp", [
      Number(expiresAt),
    ]);

    await expect(
      executeAsSafe(safe, executor, vault, "authorizeAgent", [
        agent.address,
        expiresAt + 3600n,
      ]),
    ).to.be.revertedWithCustomError(vault, "SessionAlreadyActive");
    await executeAsSafe(safe, executor, vault, "revokeAgent", []);
    await executeAsSafe(safe, executor, vault, "authorizeAgent", [
      agent.address,
      expiresAt + 3600n,
    ]);
    expect(await vault.sessionId()).to.equal(2n);
  });

  it("permissionlessly invalidates on zero balance and permanently consumes the session", async function () {
    const {
      agent,
      outsider,
      recipient,
      registry,
      safe,
      token,
      vault,
      expiresAt,
      executor,
    } = await deployFixture();
    await registry.setBalance(agent.address, 0n);

    await expect(vault.connect(outsider).invalidateAgentSession())
      .to.emit(vault, "AgentSessionInvalidated")
      .withArgs(agent.address, 1n, 2n);
    expect(await vault.sessionId()).to.equal(2n);
    expect(await vault.permissionActive()).to.equal(false);
    expect(await vault.authorizedAgent()).to.equal(ethers.ZeroAddress);
    expect(await vault.permissionExpiresAt()).to.equal(0n);

    await registry.setBalance(agent.address, 1n);
    await expect(
      vault
        .connect(agent)
        .transferToken(token.target, recipient.address, 1n, 1n),
    ).to.be.revertedWithCustomError(vault, "UnauthorizedAgent");
    await executeAsSafe(safe, executor, vault, "authorizeAgent", [
      agent.address,
      expiresAt + 3600n,
    ]);
    expect(await vault.sessionId()).to.equal(3n);
    await expect(
      vault
        .connect(agent)
        .transferToken(token.target, recipient.address, 1n, 1n),
    )
      .to.be.revertedWithCustomError(vault, "SessionIdMismatch")
      .withArgs(1n, 3n);
  });

  it("does not invalidate when Agent ID is present or the registry fails", async function () {
    const { outsider, agent, registry, vault } = await deployFixture();

    await expect(vault.connect(outsider).invalidateAgentSession())
      .to.be.revertedWithCustomError(vault, "AgentIdStillOwned")
      .withArgs(agent.address);
    await registry.setShouldRevert(true);
    await expect(
      vault.connect(outsider).invalidateAgentSession(),
    ).to.be.revertedWithCustomError(vault, "RegistryUnavailable");
    expect(await vault.permissionActive()).to.equal(true);
    expect(await vault.sessionId()).to.equal(1n);
  });

  it("rejects repeated invalidation after the session is consumed", async function () {
    const { outsider, agent, registry, vault } = await deployFixture();
    await registry.setBalance(agent.address, 0n);
    await vault.connect(outsider).invalidateAgentSession();

    await expect(
      vault.connect(outsider).invalidateAgentSession(),
    ).to.be.revertedWithCustomError(vault, "SessionInactive");
    expect(await vault.sessionId()).to.equal(2n);
  });

  it("supports Safe revocation and emergency revocation only", async function () {
    const { executor, agent, outsider, safe, vault } = await deployFixture();

    await expect(vault.connect(outsider).revokeAgent())
      .to.be.revertedWithCustomError(vault, "UnauthorizedOwner")
      .withArgs(outsider.address);
    await expect(vault.connect(outsider).emergencyRevokeAgent())
      .to.be.revertedWithCustomError(vault, "UnauthorizedOwner")
      .withArgs(outsider.address);

    await expect(executeAsSafe(safe, executor, vault, "revokeAgent", []))
      .to.emit(vault, "AgentSessionRevoked")
      .withArgs(agent.address, 1n, false);
    await expect(
      executeAsSafe(safe, executor, vault, "emergencyRevokeAgent", []),
    ).to.be.revertedWithCustomError(vault, "SessionInactive");
  });

  it("allows Safe execution to emergency-revoke the active session", async function () {
    const { executor, agent, recipient, safe, token, vault } =
      await deployFixture();

    await expect(
      executeAsSafe(safe, executor, vault, "emergencyRevokeAgent", []),
    )
      .to.emit(vault, "AgentSessionRevoked")
      .withArgs(agent.address, 1n, true);
    await expect(
      vault
        .connect(agent)
        .transferToken(token.target, recipient.address, 1n, 1n),
    ).to.be.revertedWithCustomError(vault, "UnauthorizedAgent");
  });

  it("rejects direct calls to every privileged operation", async function () {
    const { outsider, agent, recipient, token, vault, expiresAt } =
      await deployFixture();

    await expect(
      vault.connect(outsider).authorizeAgent(agent.address, expiresAt),
    ).to.be.revertedWithCustomError(vault, "UnauthorizedOwner");
    await expect(
      vault.connect(outsider).revokeAgent(),
    ).to.be.revertedWithCustomError(vault, "UnauthorizedOwner");
    await expect(
      vault.connect(outsider).emergencyRevokeAgent(),
    ).to.be.revertedWithCustomError(vault, "UnauthorizedOwner");
    await expect(
      vault.connect(outsider).setTokenAllowed(token.target, false),
    ).to.be.revertedWithCustomError(vault, "UnauthorizedOwner");
    await expect(
      vault.connect(outsider).setTokenSpendingLimit(token.target, 50n),
    ).to.be.revertedWithCustomError(vault, "UnauthorizedOwner");
    await expect(
      vault.connect(outsider).setRecipientAllowed(recipient.address, false),
    ).to.be.revertedWithCustomError(vault, "UnauthorizedOwner");
    await expect(
      vault.connect(outsider).recoverToken(token.target, recipient.address, 1n),
    ).to.be.revertedWithCustomError(vault, "UnauthorizedOwner");
  });

  it("does not reuse revoked session IDs and rejects stale transfers", async function () {
    const {
      executor,
      agent,
      recipient,
      registry,
      safe,
      token,
      vault,
      expiresAt,
    } = await deployFixture();

    await executeAsSafe(safe, executor, vault, "revokeAgent", []);
    await registry.setBalance(agent.address, 1n);
    await executeAsSafe(safe, executor, vault, "authorizeAgent", [
      agent.address,
      expiresAt + 3600n,
    ]);
    expect(await vault.sessionId()).to.equal(2n);
    await expect(
      vault
        .connect(agent)
        .transferToken(token.target, recipient.address, 1n, 1n),
    )
      .to.be.revertedWithCustomError(vault, "SessionIdMismatch")
      .withArgs(1n, 2n);
  });

  it("enforces cumulative per-token spending and retains usage after limit changes", async function () {
    const {
      executor,
      agent,
      recipient,
      safe,
      token,
      vault,
    } = await deployFixture();

    await vault
      .connect(agent)
      .transferToken(token.target, recipient.address, 60n, 1n);
    await expect(
      executeAsSafe(safe, executor, vault, "setTokenSpendingLimit", [
        token.target,
        40n,
      ]),
    )
      .to.emit(vault, "TokenSpendingLimitUpdated")
      .withArgs(token.target, 100n, 40n);
    expect(await vault.spendingUsed(token.target)).to.equal(60n);
    await expect(
      vault
        .connect(agent)
        .transferToken(token.target, recipient.address, 1n, 1n),
    )
      .to.be.revertedWithCustomError(vault, "SpendingLimitExceeded")
      .withArgs(40n, 60n, 1n);

    await executeAsSafe(safe, executor, vault, "setTokenSpendingLimit", [
      token.target,
      100n,
    ]);
    await vault
      .connect(agent)
      .transferToken(token.target, recipient.address, 40n, 1n);
    expect(await vault.spendingUsed(token.target)).to.equal(100n);
  });

  it("records sender fees as actual spending when they fit the session budget", async function () {
    const {
      executor,
      agent,
      recipient,
      safe,
      vault,
    } = await deployFixture();
    const feeToken = await ethers.deployContract("FeeOnTransferERC20");
    const initialVaultBalance = 1_000n;
    await feeToken.mint(vault.target, initialVaultBalance);

    await expect(
      vault
        .connect(agent)
        .transferToken(feeToken.target, recipient.address, 100n, 1n),
    )
      .to.be.revertedWithCustomError(vault, "TokenNotAllowed")
      .withArgs(feeToken.target);
    expect(await feeToken.balanceOf(vault.target)).to.equal(initialVaultBalance);

    await executeAsSafe(safe, executor, vault, "setTokenSpendingLimit", [
      feeToken.target,
      120n,
    ]);
    await executeAsSafe(safe, executor, vault, "setTokenAllowed", [
      feeToken.target,
      true,
    ]);

    await expect(
      vault
        .connect(agent)
        .transferToken(feeToken.target, recipient.address, 100n, 1n),
    )
      .to.emit(vault, "AgentTransferExecuted")
      .withArgs(agent.address, feeToken.target, recipient.address, 100n, 110n, 1n);

    const actualVaultDebit =
      initialVaultBalance - (await feeToken.balanceOf(vault.target));
    expect(actualVaultDebit).to.equal(110n);
    expect(await feeToken.balanceOf(recipient.address)).to.equal(100n);
    expect(await feeToken.balanceOf(await feeToken.FEE_RECIPIENT())).to.equal(10n);
    expect(await vault.spendingUsedForSession(1n, feeToken.target)).to.equal(110n);
    await expect(
      vault
        .connect(agent)
        .transferToken(feeToken.target, recipient.address, 10n, 1n),
    )
      .to.be.revertedWithCustomError(vault, "ActualDebitExceedsRemaining")
      .withArgs(10n, 11n);
    expect(await feeToken.balanceOf(vault.target)).to.equal(890n);
    expect(await feeToken.balanceOf(recipient.address)).to.equal(100n);
    expect(await feeToken.balanceOf(await feeToken.FEE_RECIPIENT())).to.equal(10n);
    expect(await vault.spendingUsedForSession(1n, feeToken.target)).to.equal(110n);
  });

  it("reverts atomically when sender fees exceed the remaining session budget", async function () {
    const { executor, agent, recipient, safe, vault } = await deployFixture();
    const feeToken = await ethers.deployContract("FeeOnTransferERC20");
    const initialVaultBalance = 1_000n;
    await feeToken.mint(vault.target, initialVaultBalance);
    await executeAsSafe(safe, executor, vault, "setTokenSpendingLimit", [
      feeToken.target,
      100n,
    ]);
    await executeAsSafe(safe, executor, vault, "setTokenAllowed", [
      feeToken.target,
      true,
    ]);

    await expect(
      vault
        .connect(agent)
        .transferToken(feeToken.target, recipient.address, 100n, 1n),
    )
      .to.be.revertedWithCustomError(vault, "ActualDebitExceedsRemaining")
      .withArgs(100n, 110n);

    expect(await feeToken.balanceOf(vault.target)).to.equal(initialVaultBalance);
    expect(await feeToken.balanceOf(recipient.address)).to.equal(0n);
    expect(await feeToken.balanceOf(await feeToken.FEE_RECIPIENT())).to.equal(0n);
    expect(await vault.spendingUsedForSession(1n, feeToken.target)).to.equal(0n);
  });

  it("accepts a sender-fee transfer whose actual debit exactly reaches the budget", async function () {
    const { executor, agent, recipient, safe, vault } = await deployFixture();
    const feeToken = await ethers.deployContract("FeeOnTransferERC20");
    await feeToken.mint(vault.target, 1_000n);
    await executeAsSafe(safe, executor, vault, "setTokenSpendingLimit", [
      feeToken.target,
      110n,
    ]);
    await executeAsSafe(safe, executor, vault, "setTokenAllowed", [
      feeToken.target,
      true,
    ]);

    await expect(
      vault
        .connect(agent)
        .transferToken(feeToken.target, recipient.address, 100n, 1n),
    )
      .to.emit(vault, "AgentTransferExecuted")
      .withArgs(agent.address, feeToken.target, recipient.address, 100n, 110n, 1n);
    expect(await vault.spendingUsedForSession(1n, feeToken.target)).to.equal(110n);
  });

  it("rejects recipient-fee tokens and rolls back all token state", async function () {
    const { executor, agent, recipient, safe, vault } = await deployFixture();
    const token = await ethers.deployContract("RecipientFeeERC20");
    const initialVaultBalance = 1_000n;
    await token.mint(vault.target, initialVaultBalance);
    await executeAsSafe(safe, executor, vault, "setTokenSpendingLimit", [
      token.target,
      100n,
    ]);
    await executeAsSafe(safe, executor, vault, "setTokenAllowed", [
      token.target,
      true,
    ]);

    await expect(
      vault.connect(agent).transferToken(token.target, recipient.address, 100n, 1n),
    )
      .to.be.revertedWithCustomError(vault, "RecipientAmountMismatch")
      .withArgs(100n, 90n);

    expect(await token.balanceOf(vault.target)).to.equal(initialVaultBalance);
    expect(await token.balanceOf(recipient.address)).to.equal(0n);
    expect(await token.balanceOf(await token.FEE_RECIPIENT())).to.equal(0n);
    expect(await vault.spendingUsedForSession(1n, token.target)).to.equal(0n);
  });

  it("rejects unexpected vault balance increases and rolls back token state", async function () {
    const { executor, agent, recipient, safe, vault } = await deployFixture();
    const token = await ethers.deployContract("UnexpectedBalanceERC20");
    const initialVaultBalance = 1_000n;
    await token.mint(vault.target, initialVaultBalance);
    await executeAsSafe(safe, executor, vault, "setTokenSpendingLimit", [
      token.target,
      100n,
    ]);
    await executeAsSafe(safe, executor, vault, "setTokenAllowed", [
      token.target,
      true,
    ]);

    await expect(
      vault.connect(agent).transferToken(token.target, recipient.address, 100n, 1n),
    )
      .to.be.revertedWithCustomError(vault, "UnexpectedVaultBalanceIncrease")
      .withArgs(initialVaultBalance, 1_100n);

    expect(await token.balanceOf(vault.target)).to.equal(initialVaultBalance);
    expect(await token.balanceOf(recipient.address)).to.equal(0n);
    expect(await vault.spendingUsedForSession(1n, token.target)).to.equal(0n);
  });

  for (const [mode, description] of [
    [1, "reverting"],
    [2, "malformed"],
  ]) {
    it(`fails atomically when balanceOf becomes ${description} after transfer`, async function () {
      const { executor, agent, recipient, safe, vault } = await deployFixture();
      const token = await ethers.deployContract("BalanceOfBehaviorERC20");
      const initialVaultBalance = 1_000n;
      await token.mint(vault.target, initialVaultBalance);
      await executeAsSafe(safe, executor, vault, "setTokenSpendingLimit", [
        token.target,
        100n,
      ]);
      await executeAsSafe(safe, executor, vault, "setTokenAllowed", [
        token.target,
        true,
      ]);
      await token.setFailureAfterTransfer(mode);

      await expect(
        vault
          .connect(agent)
          .transferToken(token.target, recipient.address, 100n, 1n),
      ).to.be.reverted;

      expect(await token.failureMode()).to.equal(0n);
      expect(await token.balanceOf(vault.target)).to.equal(initialVaultBalance);
      expect(await token.balanceOf(recipient.address)).to.equal(0n);
      expect(await vault.spendingUsedForSession(1n, token.target)).to.equal(0n);
    });
  }

  it("rejects a transfer after the Safe lowers the limit below actual session spending", async function () {
    const { executor, agent, recipient, safe, token, vault } =
      await deployFixture();

    await vault.connect(agent).transferToken(token.target, recipient.address, 60n, 1n);
    await executeAsSafe(safe, executor, vault, "setTokenSpendingLimit", [
      token.target,
      40n,
    ]);

    await expect(
      vault.connect(agent).transferToken(token.target, recipient.address, 1n, 1n),
    )
      .to.be.revertedWithCustomError(vault, "SpendingLimitExceeded")
      .withArgs(40n, 60n, 1n);
    expect(await vault.spendingUsedForSession(1n, token.target)).to.equal(60n);
  });

  it("starts a fresh spending scope after reauthorization", async function () {
    const {
      executor,
      agent,
      recipient,
      safe,
      token,
      vault,
      expiresAt,
    } = await deployFixture();

    await vault
      .connect(agent)
      .transferToken(token.target, recipient.address, 70n, 1n);
    await executeAsSafe(safe, executor, vault, "revokeAgent", []);
    await executeAsSafe(safe, executor, vault, "authorizeAgent", [
      agent.address,
      expiresAt + 3600n,
    ]);

    expect(await vault.sessionId()).to.equal(2n);
    expect(await vault.spendingUsed(token.target)).to.equal(0n);
    expect(await vault.spendingUsedForSession(1n, token.target)).to.equal(70n);
  });

  it("validates token, amount and spending-limit configuration", async function () {
    const { executor, agent, recipient, safe, token, vault } =
      await deployFixture();

    await expect(
      executeAsSafe(safe, executor, vault, "setTokenAllowed", [
        ethers.ZeroAddress,
        true,
      ]),
    ).to.be.revertedWithCustomError(vault, "InvalidAddress");
    await expect(
      executeAsSafe(safe, executor, vault, "setTokenAllowed", [
        recipient.address,
        true,
      ]),
    )
      .to.be.revertedWithCustomError(vault, "InvalidToken")
      .withArgs(recipient.address);
    await expect(
      executeAsSafe(safe, executor, vault, "setTokenSpendingLimit", [
        token.target,
        0n,
      ]),
    ).to.be.revertedWithCustomError(vault, "InvalidSpendingLimit");
    await expect(
      vault
        .connect(agent)
        .transferToken(token.target, recipient.address, 0n, 1n),
    ).to.be.revertedWithCustomError(vault, "InvalidAmount");
    await expect(
      vault
        .connect(agent)
        .transferToken(token.target, ethers.ZeroAddress, 1n, 1n),
    )
      .to.be.revertedWithCustomError(vault, "InvalidRecipient")
      .withArgs(ethers.ZeroAddress);
    await expect(
      vault
        .connect(agent)
        .transferToken(token.target, vault.target, 1n, 1n),
    )
      .to.be.revertedWithCustomError(vault, "InvalidRecipient")
      .withArgs(vault.target);
    await expect(
      vault
        .connect(agent)
        .transferToken(recipient.address, recipient.address, 1n, 1n),
    )
      .to.be.revertedWithCustomError(vault, "InvalidToken")
      .withArgs(recipient.address);
  });

  it("immediately blocks agent transfers when a token is disabled", async function () {
    const { executor, agent, recipient, safe, token, vault } =
      await deployFixture();
    await expect(
      executeAsSafe(safe, executor, vault, "setTokenAllowed", [
        token.target,
        false,
      ]),
    )
      .to.emit(vault, "TokenAllowlistUpdated")
      .withArgs(token.target, false);

    await expect(
      vault
        .connect(agent)
        .transferToken(token.target, recipient.address, 1n, 1n),
    )
      .to.be.revertedWithCustomError(vault, "TokenNotAllowed")
      .withArgs(token.target);
  });

  it("enforces the Safe-controlled recipient allowlist and rejects invalid recipients", async function () {
    const {
      executor,
      agent,
      recipient,
      secondRecipient,
      safe,
      token,
      vault,
    } = await deployFixture();

    await expect(
      vault
        .connect(agent)
        .transferToken(token.target, secondRecipient.address, 1n, 1n),
    )
      .to.be.revertedWithCustomError(vault, "RecipientNotAllowed")
      .withArgs(secondRecipient.address);
    await expect(
      executeAsSafe(safe, executor, vault, "setRecipientAllowed", [
        ethers.ZeroAddress,
        true,
      ]),
    )
      .to.be.revertedWithCustomError(vault, "InvalidRecipient")
      .withArgs(ethers.ZeroAddress);
    await expect(
      executeAsSafe(safe, executor, vault, "setRecipientAllowed", [
        vault.target,
        true,
      ]),
    )
      .to.be.revertedWithCustomError(vault, "InvalidRecipient")
      .withArgs(vault.target);

    await expect(
      executeAsSafe(safe, executor, vault, "setRecipientAllowed", [
        secondRecipient.address,
        true,
      ]),
    )
      .to.emit(vault, "RecipientAllowlistUpdated")
      .withArgs(secondRecipient.address, true);
    await expect(
      executeAsSafe(safe, executor, vault, "setRecipientAllowed", [
        secondRecipient.address,
        false,
      ]),
    )
      .to.emit(vault, "RecipientAllowlistUpdated")
      .withArgs(secondRecipient.address, false);
    await expect(
      vault
        .connect(agent)
        .transferToken(token.target, secondRecipient.address, 1n, 1n),
    )
      .to.be.revertedWithCustomError(vault, "RecipientNotAllowed")
      .withArgs(secondRecipient.address);
    expect(await vault.recipientAllowed(recipient.address)).to.equal(true);
  });

  it("allows Safe-controlled recovery outside agent limits and recipient policy", async function () {
    const { executor, outsider, recipient, safe, token, vault } =
      await deployFixture();

    await expect(
      vault.connect(outsider).recoverToken(token.target, recipient.address, 250n),
    )
      .to.be.revertedWithCustomError(vault, "UnauthorizedOwner")
      .withArgs(outsider.address);
    await expect(
      executeAsSafe(safe, executor, vault, "recoverToken", [
        token.target,
        recipient.address,
        250n,
      ]),
    )
      .to.emit(vault, "OwnerRecoveryExecuted")
      .withArgs(token.target, recipient.address, 250n);
    expect(await token.balanceOf(recipient.address)).to.equal(250n);
    expect(await vault.spendingUsed(token.target)).to.equal(0n);
  });

  it("uses SafeERC20 and reentrancy protection for token transfers", async function () {
    const { executor, agent, recipient, registry, safe, vault } =
      await deployFixture();
    const token = await ethers.deployContract("ReentrantERC20");
    await executeAsSafe(safe, executor, vault, "setTokenAllowed", [
      token.target,
      true,
    ]);
    await executeAsSafe(safe, executor, vault, "setTokenSpendingLimit", [
      token.target,
      100n,
    ]);
    await token.mint(vault.target, 100n);
    await token.configureReentry(vault.target, recipient.address);

    await expect(
      vault
        .connect(agent)
        .transferToken(token.target, recipient.address, 10n, 1n),
    )
      .to.emit(vault, "AgentTransferExecuted")
      .withArgs(agent.address, token.target, recipient.address, 10n, 10n, 1n);
    expect(await token.reentryAttempted()).to.equal(true);
    expect(await token.reentryError()).to.equal(
      ethers.id("ReentrancyGuardReentrantCall()").slice(0, 10),
    );
    expect(await token.balanceOf(recipient.address)).to.equal(10n);
    expect(await vault.spendingUsed(token.target)).to.equal(10n);

    await registry.setBalance(agent.address, 1n);
  });

  it("rejects false-returning ERC-20 recovery without a success event", async function () {
    const { executor, recipient, safe, vault } = await deployFixture();
    const token = await ethers.deployContract("FalseReturnERC20");
    await token.mint(vault.target, 10n);

    await expect(
      executeAsSafe(safe, executor, vault, "recoverToken", [
        token.target,
        recipient.address,
        5n,
      ]),
    )
      .to.be.revertedWithCustomError(vault, "SafeERC20FailedOperation")
      .withArgs(token.target);
    expect(await token.balanceOf(vault.target)).to.equal(10n);
    expect(await token.balanceOf(recipient.address)).to.equal(0n);
  });

  it("does not expose unrestricted native BNB transfers", async function () {
    const { executor, vault } = await deployFixture();
    await expect(
      executor.sendTransaction({
        to: vault.target,
        value: 1n,
      }),
    ).to.be.reverted;
  });
});
