/* eslint-disable @typescript-eslint/no-require-imports */
const { expect } = require("chai");
const { ethers, network } = require("hardhat");

describe("AgentGuardExecutionVault", function () {
  async function deployConfiguredVault() {
    const [owner, agent, outsider, recipient] = await ethers.getSigners();
    const token = await ethers.deployContract("MockERC20");
    const vault = await ethers.deployContract("AgentGuardExecutionVault", [
      owner.address,
    ]);

    const latestBlock = await ethers.provider.getBlock("latest");
    const expiration = BigInt(latestBlock.timestamp + 3600);

    await vault.configureTokenSpendingLimit(token.target, 100n);
    await vault.configureSessionExpiration(expiration);
    await vault.setTokenAllowed(token.target, true);
    await vault.authorizeAgent(agent.address);
    await token.mint(vault.target, 1000n);

    return { owner, agent, outsider, recipient, token, vault, expiration };
  }

  it("allows the owner to explicitly authorize an agent", async function () {
    const { owner, agent, vault } = await deployConfiguredVault();

    expect(await vault.owner()).to.equal(owner.address);
    await vault.revokeAgent();
    await expect(vault.authorizeAgent(agent.address))
      .to.emit(vault, "AgentAuthorized")
      .withArgs(agent.address, 2n);
    expect(await vault.authorizedAgent()).to.equal(agent.address);
    expect(await vault.permissionActive()).to.equal(true);
    expect(await vault.sessionId()).to.equal(2n);
    await expect(vault.authorizeAgent(agent.address))
      .to.be.revertedWithCustomError(vault, "AgentAlreadyAuthorized");
  });

  it("rejects authorization of the zero address", async function () {
    const [owner] = await ethers.getSigners();
    const vault = await ethers.deployContract("AgentGuardExecutionVault", [
      owner.address,
    ]);

    await expect(vault.authorizeAgent(ethers.ZeroAddress))
      .to.be.revertedWithCustomError(vault, "InvalidAddress");
  });

  it("rejects non-owner authorization and configuration", async function () {
    const { agent, outsider, token, vault } = await deployConfiguredVault();
    const latestBlock = await ethers.provider.getBlock("latest");
    const newExpiration = BigInt(latestBlock.timestamp + 7200);

    await expect(
      vault.connect(agent).authorizeAgent(outsider.address),
    ).to.be.revertedWithCustomError(vault, "UnauthorizedOwner");
    await expect(
      vault.connect(outsider).configureTokenSpendingLimit(token.target, 1n),
    ).to.be.revertedWithCustomError(vault, "UnauthorizedOwner");
    await expect(
      vault.connect(outsider).setTokenAllowed(ethers.ZeroAddress, true),
    ).to.be.revertedWithCustomError(vault, "UnauthorizedOwner");
    await expect(
      vault.connect(agent).revokeAgent(),
    ).to.be.revertedWithCustomError(vault, "UnauthorizedOwner");
    await expect(
      vault.connect(outsider).configureSessionExpiration(newExpiration),
    ).to.be.revertedWithCustomError(vault, "UnauthorizedOwner");
    await expect(
      vault.connect(agent).emergencyRevokeAgent(),
    ).to.be.revertedWithCustomError(vault, "UnauthorizedOwner");
  });

  it("emits token limit and session expiration configuration updates", async function () {
    const { token, vault } = await deployConfiguredVault();
    const latestBlock = await ethers.provider.getBlock("latest");
    const newExpiration = BigInt(latestBlock.timestamp + 7200);

    await expect(vault.configureTokenSpendingLimit(token.target, 200n))
      .to.emit(vault, "TokenSpendingLimitUpdated")
      .withArgs(token.target, 200n, 1n);
    await expect(vault.configureSessionExpiration(newExpiration))
      .to.emit(vault, "SessionExpirationConfigured")
      .withArgs(newExpiration, 1n);
  });

  it("rejects transfers from an unauthorized caller", async function () {
    const { outsider, token, recipient, vault } =
      await deployConfiguredVault();

    await expect(
      vault
        .connect(outsider)
        .transferToken(token.target, recipient.address, 1n, 1n),
    ).to.be.revertedWithCustomError(vault, "UnauthorizedAgent");
  });

  it("allows the authorized agent to transfer tokens", async function () {
    const { agent, recipient, token, vault } =
      await deployConfiguredVault();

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

  it("revokes an agent and prevents further transfers", async function () {
    const { owner, agent, recipient, token, vault } =
      await deployConfiguredVault();

    await expect(vault.connect(owner).revokeAgent())
      .to.emit(vault, "AgentRevoked")
      .withArgs(agent.address, false, 1n);
    expect(await vault.permissionActive()).to.equal(false);

    await expect(
      vault
        .connect(agent)
        .transferToken(token.target, recipient.address, 1n, 1n),
    ).to.be.revertedWithCustomError(vault, "PermissionInactive");
  });

  it("rejects transfers after session expiration", async function () {
    const { agent, recipient, token, vault, expiration } =
      await deployConfiguredVault();

    await network.provider.send("evm_setNextBlockTimestamp", [
      Number(expiration),
    ]);
    await network.provider.send("evm_mine");

    await expect(
      vault
        .connect(agent)
        .transferToken(token.target, recipient.address, 1n, 1n),
    )
      .to.be.revertedWithCustomError(vault, "PermissionExpired")
      .withArgs(expiration);
  });

  it("requires a fresh authorization to renew an expired session", async function () {
    const { agent, vault, expiration } = await deployConfiguredVault();
    const newExpiration = expiration + 3600n;

    await network.provider.send("evm_setNextBlockTimestamp", [
      Number(expiration),
    ]);
    await network.provider.send("evm_mine");

    await expect(vault.configureSessionExpiration(newExpiration))
      .to.be.revertedWithCustomError(
        vault,
        "ExpiredSessionRequiresReauthorization",
      );
    await vault.revokeAgent();
    await vault.configureSessionExpiration(newExpiration);
    await vault.authorizeAgent(agent.address);

    expect(await vault.sessionId()).to.equal(2n);
    expect(await vault.permissionActive()).to.equal(true);
  });

  it("enforces the spending limit independently for each token", async function () {
    const { agent, owner, recipient, token, vault } =
      await deployConfiguredVault();
    const secondToken = await ethers.deployContract("MockERC20");
    await secondToken.mint(vault.target, 1000n);
    await vault.connect(owner).setTokenAllowed(secondToken.target, true);
    await vault
      .connect(owner)
      .configureTokenSpendingLimit(secondToken.target, 200n);

    await vault
      .connect(agent)
      .transferToken(token.target, recipient.address, 60n, 1n);
    await expect(
      vault
        .connect(agent)
        .transferToken(token.target, recipient.address, 41n, 1n),
    )
      .to.be.revertedWithCustomError(vault, "SpendingLimitExceeded")
      .withArgs(100n, 60n, 41n);
    expect(await vault.spendingUsed(token.target)).to.equal(60n);
    await vault
      .connect(agent)
      .transferToken(secondToken.target, recipient.address, 200n, 1n);
    expect(await vault.spendingUsed(secondToken.target)).to.equal(200n);
    await expect(
      vault.connect(agent).transferToken(secondToken.target, recipient.address, 1n, 1n),
    )
      .to.be.revertedWithCustomError(vault, "SpendingLimitExceeded")
      .withArgs(200n, 200n, 1n);
    expect(await vault.spendingUsed(token.target)).to.equal(60n);
    expect(await vault.spendingUsed(secondToken.target)).to.equal(200n);
  });

  it("allows a transfer that reaches the exact spending limit", async function () {
    const { agent, recipient, token, vault } =
      await deployConfiguredVault();

    await vault
      .connect(agent)
      .transferToken(token.target, recipient.address, 100n, 1n);

    expect(await vault.spendingUsed(token.target)).to.equal(100n);
    expect(await token.balanceOf(recipient.address)).to.equal(100n);
  });

  it("rejects a transfer above the spending limit without changing spending", async function () {
    const { agent, recipient, token, vault } =
      await deployConfiguredVault();

    await expect(
      vault
        .connect(agent)
        .transferToken(token.target, recipient.address, 101n, 1n),
    )
      .to.be.revertedWithCustomError(vault, "SpendingLimitExceeded")
      .withArgs(100n, 0n, 101n);
    expect(await vault.spendingUsed(token.target)).to.equal(0n);
    expect(await token.balanceOf(recipient.address)).to.equal(0n);
  });

  it("rejects zero amounts and zero token or recipient addresses", async function () {
    const { agent, recipient, token, vault } =
      await deployConfiguredVault();

    await expect(
      vault.connect(agent).transferToken(token.target, recipient.address, 0n, 1n),
    ).to.be.revertedWithCustomError(vault, "InvalidAmount");
    await expect(
      vault
        .connect(agent)
        .transferToken(ethers.ZeroAddress, recipient.address, 1n, 1n),
    ).to.be.revertedWithCustomError(vault, "InvalidAmount");
    await expect(
      vault
        .connect(agent)
        .transferToken(token.target, ethers.ZeroAddress, 1n, 1n),
    ).to.be.revertedWithCustomError(vault, "InvalidAmount");
  });

  it("blocks tokens that the owner has not allowlisted", async function () {
    const { agent, owner, recipient, vault } =
      await deployConfiguredVault();
    const token = await ethers.deployContract("MockERC20");
    await token.mint(vault.target, 100n);

    await expect(
      vault.connect(agent).transferToken(token.target, recipient.address, 1n, 1n),
    )
      .to.be.revertedWithCustomError(vault, "TokenNotAllowed")
      .withArgs(token.target);
    await expect(vault.connect(owner).setTokenAllowed(token.target, true))
      .to.emit(vault, "TokenAllowlistUpdated")
      .withArgs(token.target, true);
    await vault.configureTokenSpendingLimit(token.target, 10n);
    await vault
      .connect(agent)
      .transferToken(token.target, recipient.address, 1n, 1n);
  });

  it("rejects zero and unconfigured token spending limits", async function () {
    const { agent, owner, recipient, token, vault } =
      await deployConfiguredVault();
    const unconfiguredToken = await ethers.deployContract("MockERC20");
    await unconfiguredToken.mint(vault.target, 100n);
    await vault.connect(owner).setTokenAllowed(unconfiguredToken.target, true);

    await expect(
      vault.connect(owner).configureTokenSpendingLimit(token.target, 0n),
    ).to.be.revertedWithCustomError(vault, "InvalidSpendingLimit");
    await expect(
      vault
        .connect(owner)
        .configureTokenSpendingLimit(ethers.ZeroAddress, 1n),
    ).to.be.revertedWithCustomError(vault, "InvalidAddress");
    expect(await vault.maxSpendingLimit(token.target)).to.equal(100n);

    await expect(
      vault
        .connect(agent)
        .transferToken(unconfiguredToken.target, recipient.address, 1n, 1n),
    )
      .to.be.revertedWithCustomError(vault, "TokenSpendingLimitNotConfigured")
      .withArgs(unconfiguredToken.target);
    expect(await vault.spendingUsed(unconfiguredToken.target)).to.equal(0n);
  });

  it("lets the owner withdraw tokens without agent permission", async function () {
    const { owner, agent, outsider, recipient, token, vault } =
      await deployConfiguredVault();

    await vault.connect(owner).revokeAgent();
    await expect(
      vault.connect(agent).withdrawToken(token.target, recipient.address, 5n),
    ).to.be.revertedWithCustomError(vault, "UnauthorizedOwner");
    await expect(
      vault.connect(outsider).withdrawToken(token.target, recipient.address, 5n),
    ).to.be.revertedWithCustomError(vault, "UnauthorizedOwner");
    await expect(
      vault.withdrawToken(ethers.ZeroAddress, recipient.address, 5n),
    ).to.be.revertedWithCustomError(vault, "InvalidAmount");
    await expect(
      vault.withdrawToken(token.target, ethers.ZeroAddress, 5n),
    ).to.be.revertedWithCustomError(vault, "InvalidAmount");
    await expect(
      vault.withdrawToken(token.target, recipient.address, 0n),
    ).to.be.revertedWithCustomError(vault, "InvalidAmount");
    await expect(vault.withdrawToken(token.target, recipient.address, 5n))
      .to.emit(vault, "OwnerWithdrawal")
      .withArgs(token.target, recipient.address, 5n);

    expect(await token.balanceOf(recipient.address)).to.equal(5n);
    expect(await vault.spendingUsed(token.target)).to.equal(0n);
    expect(await vault.permissionActive()).to.equal(false);
  });

  it("supports emergency owner revocation", async function () {
    const { owner, agent, recipient, token, vault } =
      await deployConfiguredVault();

    await expect(vault.connect(owner).emergencyRevokeAgent())
      .to.emit(vault, "AgentRevoked")
      .withArgs(agent.address, true, 1n);

    expect(await vault.permissionActive()).to.equal(false);
    await expect(
      vault
        .connect(agent)
        .transferToken(token.target, recipient.address, 1n, 1n),
    ).to.be.revertedWithCustomError(vault, "PermissionInactive");
  });

  it("starts a fresh spending session when the owner reauthorizes", async function () {
    const { agent, outsider, recipient, token, vault } =
      await deployConfiguredVault();

    await vault.connect(agent).transferToken(token.target, recipient.address, 70n, 1n);
    await vault.revokeAgent();
    await vault.authorizeAgent(outsider.address);

    expect(await vault.sessionId()).to.equal(2n);
    expect(await vault.spendingUsed(token.target)).to.equal(0n);
    await vault
      .connect(outsider)
      .transferToken(token.target, recipient.address, 100n, 2n);
    expect(await vault.spendingUsed(token.target)).to.equal(100n);
  });

  it("rejects a pending transfer from an earlier session after same-agent reauthorization", async function () {
    const { agent, recipient, token, vault } =
      await deployConfiguredVault();

    await vault.revokeAgent();
    await vault.authorizeAgent(agent.address);

    await expect(
      vault
        .connect(agent)
        .transferToken(token.target, recipient.address, 25n, 1n),
    )
      .to.be.revertedWithCustomError(vault, "SessionIdMismatch")
      .withArgs(1n, 2n);
    expect(await token.balanceOf(recipient.address)).to.equal(0n);
    expect(await vault.spendingUsed(token.target)).to.equal(0n);

    await vault
      .connect(agent)
      .transferToken(token.target, recipient.address, 25n, 2n);
    expect(await token.balanceOf(recipient.address)).to.equal(25n);
    expect(await vault.spendingUsed(token.target)).to.equal(25n);
  });

  it("blocks reentrant agent transfers and preserves the outer transfer accounting", async function () {
    const [owner, agent, recipient] = await ethers.getSigners();
    const token = await ethers.deployContract("ReentrantERC20");
    const vault = await ethers.deployContract("AgentGuardExecutionVault", [
      owner.address,
    ]);
    const latestBlock = await ethers.provider.getBlock("latest");
    const expiration = BigInt(latestBlock.timestamp + 3600);

    await vault.configureTokenSpendingLimit(token.target, 100n);
    await vault.configureSessionExpiration(expiration);
    await vault.setTokenAllowed(token.target, true);
    await vault.authorizeAgent(agent.address);
    await token.mint(vault.target, 100n);
    await token.configureReentry(vault.target, recipient.address);

    await vault
      .connect(agent)
      .transferToken(token.target, recipient.address, 10n, 1n);

    expect(await token.reentryAttempted()).to.equal(true);
    expect(await token.reentryError()).to.equal(
      ethers.id("ReentrancyGuardReentrantCall()").slice(0, 10),
    );
    expect(await token.balanceOf(recipient.address)).to.equal(10n);
    expect(await vault.spendingUsed(token.target)).to.equal(10n);
  });

  it("rejects false-returning ERC-20 transfers without reporting success", async function () {
    const [owner, recipient] = await ethers.getSigners();
    const token = await ethers.deployContract("FalseReturnERC20");
    const vault = await ethers.deployContract("AgentGuardExecutionVault", [
      owner.address,
    ]);
    await token.mint(vault.target, 10n);

    await expect(
      vault.withdrawToken(token.target, recipient.address, 5n),
    )
      .to.be.revertedWithCustomError(vault, "SafeERC20FailedOperation")
      .withArgs(token.target);
    expect(await token.balanceOf(vault.target)).to.equal(10n);
    expect(await token.balanceOf(recipient.address)).to.equal(0n);
  });

  it("rejects a constructor with a zero owner", async function () {
    const factory = await ethers.getContractFactory(
      "AgentGuardExecutionVault",
    );
    await expect(
      factory.deploy(ethers.ZeroAddress),
    ).to.be.revertedWithCustomError(
      factory,
      "InvalidAddress",
    );
  });
});
